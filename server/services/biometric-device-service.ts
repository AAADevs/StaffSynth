// Biometric Device Management Service
// Handles connection testing, synchronization, and device operations

import ZKLib from 'zklib-js';
import { fromZonedTime } from 'date-fns-tz';
import * as crypto from 'crypto';
import { storage } from '../storage';
import type { AttendanceRecord, InsertAttendanceRecord } from '@shared/schema';
import { attendanceValidationService } from './attendance-validation-service';
import { shiftWindowService } from './shift-window-service';
import { leaveService } from './leave-service';
import { policyResolverService } from './policy-resolver-service';

export interface DeviceConnectionResult {
  success: boolean;
  message: string;
  deviceInfo?: {
    firmwareVersion?: string;
    serialNumber?: string;
    deviceName?: string;
    userCount?: number;
    logCount?: number;
  };
  error?: string;
}

export interface SyncResult {
  success: boolean;
  recordsProcessed: number;
  recordsCreated: number;
  recordsUpdated: number;
  recordsFailed: number;
  errors: string[];
  duration: number;
}

export class BiometricDeviceService {
  /**
   * Check if a manual attendance record is past the cutoff (shiftEnd + gracePeriod)
   * Manual records older than cutoff can be auto-closed or overridden by biometric
   * @param record Manual attendance record
   * @param currentTime Current time (for comparison)
   * @param shiftWindow Shift window for the record's clock-in
   * @param employeeShift Employee's shift configuration
   * @returns true if record is past cutoff, false otherwise
   */
  private async isManualRecordPastCutoff(
    record: any,
    currentTime: Date,
    shiftWindow: any,
    employeeShift: { clockOutEarlyMargin: number | null } | null
  ): Promise<boolean> {
    // Get grace period (default 15 minutes if not configured)
    const gracePeriodMinutes = employeeShift?.clockOutEarlyMargin ?? 15;
    const gracePeriodMs = gracePeriodMinutes * 60 * 1000;
    
    // Calculate cutoff time: shiftEnd + gracePeriod
    const shiftEndTime = shiftWindow.shiftEndDatetime.getTime();
    const cutoffTime = shiftEndTime + gracePeriodMs;
    const currentTimeMs = currentTime.getTime();
    
    // Record is past cutoff if current time is after cutoff
    return currentTimeMs > cutoffTime;
  }

  /**
   * Auto-close a manual attendance record that is past cutoff
   * Sets flags: overriddenByBiometric=true, autoClosedReason="MANUAL_OVERRIDE_CUTOFF"
   * @param recordId Record ID to auto-close
   * @param shiftEndTime Shift end time to use as clock-out
   * @param companyId Company ID for tenant safety
   */
  private async autoCloseManualRecord(
    recordId: number,
    shiftEndTime: Date,
    companyId: string
  ): Promise<void> {
    try {
      const { attendanceValidationService } = await import('./attendance-validation-service');
      const record = await storage.getAttendanceRecord(recordId);
      if (!record) {
        console.warn(`  → Cannot auto-close: Record ${recordId} not found`);
        return;
      }
      
      // Validate attendance status for auto-closed record
      const statusValidation = await attendanceValidationService.validateAttendanceStatus({
        clockIn: record.clockIn,
        clockOut: shiftEndTime,
        biometricStatus: record.biometricStatus,
      }, { allowDefaults: true });
      
      const updateData: any = {
        clockOut: shiftEndTime,
        overriddenByBiometric: true,
        autoClosedReason: 'MANUAL_OVERRIDE_CUTOFF',
        attendanceStatus: statusValidation.validatedData?.attendanceStatus || 'present',
      };
      
      await storage.updateAttendanceRecord(recordId, updateData, {
        allowManualOverride: true, // Allow override for auto-closing old manual records
        overrideReason: 'Auto-closing manual record past cutoff to allow biometric sync',
        companyId,
      });
      
      console.log(`  → Auto-closed manual record ${recordId} (past cutoff: shiftEnd + gracePeriod)`);
    } catch (error: any) {
      console.error(`  → Failed to auto-close manual record ${recordId}: ${error.message}`);
    }
  }

  /**
   * Check if an IP address is invalid (loopback, private, or reserved)
   * These IPs should NEVER be used for device IP comparison
   */
  private static isInvalidIP(ip: string): boolean {
    if (!ip || typeof ip !== 'string') return true;
    
    const normalized = ip.trim().toLowerCase();
    
    // Explicitly reject loopback and invalid IPs
    const invalidIPs = [
      '127.0.0.1',
      '::1',
      'localhost',
      '0.0.0.0',
      '::ffff:127.0.0.1',
      '::',
      '::ffff:0.0.0.0',
    ];
    
    if (invalidIPs.includes(normalized)) {
      return true;
    }
    
    // Check for IPv4 loopback (127.x.x.x)
    if (normalized.startsWith('127.')) {
      return true;
    }
    
    // Check for IPv6 loopback variants
    if (normalized === '::1' || normalized.startsWith('::ffff:127.')) {
      return true;
    }
    
    // Check for private IPv4 ranges
    // 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16
    const ipv4Match = normalized.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
    if (ipv4Match) {
      const [, a, b, c, d] = ipv4Match.map(Number);
      if (a === 10) return true; // 10.0.0.0/8
      if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
      if (a === 192 && b === 168) return true; // 192.168.0.0/16
      if (a === 0 || a === 169) return true; // Link-local and reserved
    }
    
    // Check for IPv6 private ranges (fc00::/7, fe80::/10)
    if (normalized.startsWith('fc') || normalized.startsWith('fe8')) {
      return true;
    }
    
    // Check for Cloudflare edge IPs (162.158.0.0/16)
    // These must NEVER be used for device IP comparison
    if (normalized.startsWith('162.158.')) {
      return true;
    }
    
    return false;
  }

  /**
   * Extract real client IP from Express request (handles Cloudflare and other proxies)
   * 
   * Priority order (EXACT):
   * 1. cf-connecting-ip (if valid and not private/loopback)
   * 2. x-forwarded-for (FIRST IP only, if valid and not private/loopback)
   * 3. req.ip (ONLY if not loopback/private AND no forwarded headers exist)
   * 4. req.connection.remoteAddress (ONLY if not loopback/private AND no forwarded headers exist)
   * 
   * Returns null if all resolved IPs are private/loopback (indicates internal server request)
   * 
   * CRITICAL: Never return 127.0.0.1 if forwarded headers (cf-connecting-ip or x-forwarded-for) exist
   * 
   * This ensures we never compare against:
   * - Cloudflare edge IPs (162.158.x.x)
   * - Loopback IPs (127.0.0.1, ::1)
   * - Private IPs (10.x.x.x, 192.168.x.x, etc.)
   */
  static extractClientIP(req: any): string | null {
    // Check if forwarded headers exist (indicates proxy/Cloudflare)
    const hasForwardedHeaders = !!(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for']);
    
    // 1. Prefer Cloudflare's cf-connecting-ip header (most reliable for Cloudflare)
    const cfConnectingIP = req.headers['cf-connecting-ip'];
    if (cfConnectingIP) {
      const ip = typeof cfConnectingIP === 'string' ? cfConnectingIP.trim() : String(cfConnectingIP).trim();
      // Trim IPv6 prefix (::ffff:)
      const normalizedIP = ip.replace(/^::ffff:/, '');
      if (normalizedIP && normalizedIP.length > 0 && !this.isInvalidIP(normalizedIP)) {
        return normalizedIP;
      }
    }
    
    // 2. Try x-forwarded-for header (standard proxy header)
    // Use FIRST IP only (original client IP)
    const xForwardedFor = req.headers['x-forwarded-for'];
    if (xForwardedFor) {
      const ips = typeof xForwardedFor === 'string' 
        ? xForwardedFor.split(',').map((ip: string) => ip.trim()).filter((ip: string) => ip.length > 0)
        : [String(xForwardedFor).trim()].filter((ip: string) => ip.length > 0);
      
      // Use FIRST IP only (original client IP)
      if (ips.length > 0) {
        const firstIP = ips[0];
        // Trim IPv6 prefix (::ffff:)
        const normalizedIP = firstIP.replace(/^::ffff:/, '');
        if (normalizedIP && normalizedIP.length > 0 && !this.isInvalidIP(normalizedIP)) {
          return normalizedIP;
        }
      }
    }
    
    // 3. Try req.ip (set by Express when trust proxy is enabled)
    // ONLY if not loopback/private AND no forwarded headers exist
    // If forwarded headers exist, we should have gotten the real IP from them
    if (!hasForwardedHeaders && req.ip) {
      const ip = typeof req.ip === 'string' ? req.ip.trim() : String(req.ip).trim();
      // Trim IPv6 prefix (::ffff:)
      const normalizedIP = ip.replace(/^::ffff:/, '');
      if (normalizedIP && normalizedIP.length > 0) {
        if (!this.isInvalidIP(normalizedIP)) {
          return normalizedIP;
        }
      }
    }
    
    // 4. Fallback to connection remote address
    // ONLY if not loopback/private AND no forwarded headers exist
    // If forwarded headers exist, we should have gotten the real IP from them
    if (!hasForwardedHeaders && req.connection?.remoteAddress) {
      const ip = typeof req.connection.remoteAddress === 'string' 
        ? req.connection.remoteAddress.trim() 
        : String(req.connection.remoteAddress).trim();
      // Trim IPv6 prefix (::ffff:)
      const normalizedIP = ip.replace(/^::ffff:/, '');
      if (normalizedIP && normalizedIP.length > 0) {
        if (!this.isInvalidIP(normalizedIP)) {
          return normalizedIP;
        }
      }
    }
    
    // All IPs were invalid (loopback/private) - this is an internal server request
    // Return null to indicate this
    // CRITICAL: If forwarded headers exist but all IPs are invalid, still return null
    // This prevents returning 127.0.0.1 when forwarded headers indicate a proxy
    return null;
  }

  /**
   * Normalize IP address for comparison (remove port, handle IPv6 mapped IPv4)
   */
  private normalizeIP(ip: string): string {
    // Remove port if present (e.g., "192.168.1.1:8080" -> "192.168.1.1")
    const ipOnly = ip.split(':')[0];
    // Handle IPv6 mapped IPv4 addresses (::ffff:192.168.1.1 -> 192.168.1.1)
    return ipOnly.replace(/^::ffff:/, '');
  }

  /**
   * Validate that the request IP is in the company's allowed static IPs list
   * STRICT ENFORCEMENT: If company has allowedStaticIps configured, request IP MUST be in the list
   * Returns validation result with details
   */
  async validateCompanyStaticIP(
    companyId: string,
    requestSourceIp: string | undefined
  ): Promise<{ valid: boolean; attemptedIp?: string; allowedIps?: string[]; reason?: string }> {
    // If no request IP provided, cannot validate (for scheduler-based syncs, this will be handled separately)
    if (!requestSourceIp || typeof requestSourceIp !== 'string' || requestSourceIp.trim() === '') {
      return {
        valid: false,
        reason: 'STATIC_IP_VALIDATION: Request source IP is required but not provided',
      };
    }

    // Get company settings
    const companySettings = await storage.getCompanySettings(companyId);
    if (!companySettings) {
      return {
        valid: false,
        reason: `STATIC_IP_VALIDATION: Company settings not found for companyId: ${companyId}`,
      };
    }

    // If company has no allowedStaticIps configured, allow connection (backward compatibility)
    const allowedIps = companySettings.allowedStaticIps;
    if (!allowedIps || !Array.isArray(allowedIps) || allowedIps.length === 0) {
      return { valid: true }; // No restrictions configured
    }

    // Normalize request IP
    const normalizedRequestIp = this.normalizeIP(requestSourceIp.trim());

    // Check if request IP is in allowed list
    const isAllowed = allowedIps.some((allowedIp: string) => {
      if (!allowedIp || typeof allowedIp !== 'string') return false;
      const normalizedAllowedIp = this.normalizeIP(allowedIp.trim());
      return normalizedAllowedIp === normalizedRequestIp;
    });

    if (!isAllowed) {
      return {
        valid: false,
        attemptedIp: normalizedRequestIp,
        allowedIps: allowedIps,
        reason: `STATIC_IP_VALIDATION: Request source IP (${normalizedRequestIp}) is not in company's allowed static IPs list. Allowed IPs: ${allowedIps.join(', ')}`,
      };
    }

    return { valid: true };
  }

  /**
   * Validate that the connection IP matches the device's configured static IP
   * STRICT ENFORCEMENT: If device.ipAddress is configured, it MUST match requestSourceIp
   * Returns validation result with details
   */
  private validateStaticIP(
    device: any,
    requestSourceIp: string | undefined
  ): { valid: boolean; attemptedIp?: string; expectedIp?: string; reason?: string } {
    // If device doesn't have ipAddress configured, skip validation (allow connection)
    if (!device.ipAddress || typeof device.ipAddress !== 'string' || device.ipAddress.trim() === '') {
      return { valid: true }; // Allow connection if IP not configured
    }

    const expectedIp = this.normalizeIP(device.ipAddress.trim());
    
    // For outgoing connections (server connecting to device), requestSourceIp may not be available
    // In this case, we validate that device.ipAddress is configured (already checked above)
    // The actual connection will use device.ipAddress, so it will match by definition
    // For incoming connections (device pushing to server), requestSourceIp must match device.ipAddress
    if (!requestSourceIp || typeof requestSourceIp !== 'string') {
      // For outgoing connections, we can't validate the source IP, but we've validated device.ipAddress is set
      // This is acceptable for outgoing connections
      return { valid: true };
    }

    const attemptedIp = this.normalizeIP(requestSourceIp.trim());

    if (expectedIp !== attemptedIp) {
      return {
        valid: false,
        attemptedIp,
        expectedIp,
        reason: `STATIC_IP_MISMATCH: Request source IP (${attemptedIp}) does not match device configured IP (${expectedIp})`,
      };
    }

    return { valid: true };
  }

  /**
   * Test connection to a biometric device
   */
  async testConnection(device: any, requestSourceIp?: string): Promise<DeviceConnectionResult> {
    let zkDevice: any = null;
    
    try {
      // ========== STRICT COMPANY STATIC IP ENFORCEMENT ==========
      // Validate request IP against company's allowedStaticIps BEFORE any TCP/SDK connection
      if (device.companyId && requestSourceIp) {
        const companyIpValidation = await this.validateCompanyStaticIP(device.companyId, requestSourceIp);
        if (!companyIpValidation.valid) {
          const errorMsg = companyIpValidation.reason || `STATIC_IP_VALIDATION: IP validation failed`;
          console.warn(`[BiometricDeviceService] Security warning: ${errorMsg}`);
          return {
            success: false,
            message: errorMsg,
            error: errorMsg,
          };
        }
      }

      // ========== STRICT STATIC IP ENFORCEMENT ==========
      // Validate static IP BEFORE any TCP/SDK connection
      const ipValidation = this.validateStaticIP(device, requestSourceIp);
      
      if (!ipValidation.valid) {
        const errorMsg = ipValidation.reason || `STATIC_IP_MISMATCH: IP validation failed`;
        console.warn(`[BiometricDeviceService] Security warning: ${errorMsg}`);
        return {
          success: false,
          message: errorMsg,
          error: errorMsg,
        };
      }

      // Additional check: device.ipAddress must be configured
      if (!device.ipAddress || typeof device.ipAddress !== 'string' || device.ipAddress.trim() === '') {
        const errorMsg = 'Device IP address is not configured. Static IP enforcement requires device.ipAddress to be set.';
        return {
          success: false,
          message: errorMsg,
          error: `STATIC_IP_MISMATCH: ${errorMsg}`,
        };
      }

      // Create connection based on device type
      if (device.deviceType === 'ZKTeco' || !device.deviceType) {
        // Set a reasonable timeout (15 seconds max)
        const timeout = Math.min(device.timeout || 10000, 15000);
        
        // ZKLib constructor: new ZKLib(ip, port, timeout, inport)
        zkDevice = new ZKLib(
          device.ipAddress,
          device.port || 4370,
          timeout,
          device.port || 4370
        );

        // Connect to device with timeout protection
        await Promise.race([
          zkDevice.createSocket(),
          new Promise((_, reject) => 
            setTimeout(() => reject(new Error('Connection timeout after 15 seconds')), 15000)
          )
        ]);
        
        // Get device information
        const deviceInfo = await zkDevice.getInfo();
        const logs = await zkDevice.getAttendances();
        
        await zkDevice.disconnect();
        
        return {
          success: true,
          message: 'Connection successful',
          deviceInfo: {
            firmwareVersion: deviceInfo?.version || deviceInfo?.firmwareVersion || device.firmwareVersion,
            serialNumber: deviceInfo?.serialNumber || device.serialNumber,
            deviceName: deviceInfo?.deviceName || device.deviceName,
            userCount: 0, // getUsers() not available in ZKLib API
            logCount: logs?.data?.length || 0,
          }
        };
      } else {
        return {
          success: false,
          message: `Device type ${device.deviceType} not yet supported`,
        };
      }
    } catch (error: any) {
      if (zkDevice) {
        try {
          await zkDevice.disconnect();
        } catch (e) {
          // Ignore disconnect errors
        }
      }
      
      const errorMessage = error.message || 'Unknown error';
      let userFriendlyMessage = 'Connection failed';
      
      if (errorMessage.includes('timeout') || errorMessage.includes('ETIMEDOUT')) {
        userFriendlyMessage = 'Connection timeout. The device may be unreachable from this server, or the device is offline. For cloud deployments, consider using PUSH mode instead.';
      } else if (errorMessage.includes('ECONNREFUSED') || errorMessage.includes('ENETUNREACH')) {
        userFriendlyMessage = 'Cannot reach device. Check if the device IP address is correct and the device is powered on. For cloud servers, private IPs (192.168.x.x) are not accessible - use PUSH mode instead.';
      }
      
      return {
        success: false,
        message: userFriendlyMessage,
        error: errorMessage,
      };
    }
  }

  /**
   * Sync users from device to database
   */
  async syncUsers(deviceId: number, requestSourceIp?: string): Promise<SyncResult> {
    const startTime = Date.now();
    const errors: string[] = [];
    let recordsProcessed = 0;
    let recordsCreated = 0;
    let recordsUpdated = 0;
    let recordsFailed = 0;

    try {
      const device = await storage.getBiometricDevice(deviceId);
      if (!device) {
        throw new Error('Device not found');
      }

      // Ensure device has companyId (required for multi-tenancy)
      if (!device.companyId || typeof device.companyId !== 'string' || device.companyId.trim() === '') {
        return {
          success: false,
          recordsProcessed: 0,
          recordsCreated: 0,
          recordsUpdated: 0,
          recordsFailed: 0,
          errors: ['Device is missing companyId. Please update the device with a valid company association.'],
          duration: Date.now() - startTime,
        };
      }

      const companyId = device.companyId;

      if (!device.syncFingerprints) {
        return {
          success: true,
          recordsProcessed: 0,
          recordsCreated: 0,
          recordsUpdated: 0,
          recordsFailed: 0,
          errors: ['User sync is disabled for this device'],
          duration: Date.now() - startTime,
        };
      }

      // ========== STRICT COMPANY STATIC IP ENFORCEMENT ==========
      // Validate request IP against company's allowedStaticIps BEFORE any TCP/SDK connection
      // Skip validation if requestSourceIp is not provided (scheduler-based syncs)
      if (requestSourceIp) {
        const companyIpValidation = await this.validateCompanyStaticIP(companyId, requestSourceIp);
        if (!companyIpValidation.valid) {
          const errorMsg = companyIpValidation.reason || `STATIC_IP_VALIDATION: IP validation failed`;
          console.warn(`[BiometricDeviceService] Security warning: ${errorMsg}`);
          
          // Log security violation
          try {
            await storage.createDeviceSyncLog({
              deviceId: deviceId,
              syncType: 'users',
              success: false,
              recordsProcessed: 0,
              recordsCreated: 0,
              recordsUpdated: 0,
              recordsFailed: 0,
              errorMessage: errorMsg,
              companyId: companyId,
              completedAt: new Date(),
              duration: Date.now() - startTime,
            });
          } catch (e) {
            // Ignore log errors
          }
          
          return {
            success: false,
            recordsProcessed: 0,
            recordsCreated: 0,
            recordsUpdated: 0,
            recordsFailed: 0,
            errors: [errorMsg],
            duration: Date.now() - startTime,
          };
        }
      }

      // ========== STRICT STATIC IP ENFORCEMENT ==========
      // Validate static IP BEFORE any TCP/SDK connection
      const ipValidation = this.validateStaticIP(device, requestSourceIp);
      
      if (!ipValidation.valid) {
        const errorMsg = ipValidation.reason || `STATIC_IP_MISMATCH: IP validation failed`;
        
        // Log the rejection with required fields
        await storage.createDeviceSyncLog({
          deviceId,
          syncType: 'users',
          status: 'failed',
          recordsProcessed: 0,
          recordsCreated: 0,
          recordsUpdated: 0,
          recordsFailed: 0,
          errorMessage: errorMsg,
          companyId: companyId,
          completedAt: new Date(),
          duration: Date.now() - startTime,
        });

        // Return { success: false, skipped: true } - do NOT throw
        return {
          success: false,
          recordsProcessed: 0,
          recordsCreated: 0,
          recordsUpdated: 0,
          recordsFailed: 0,
          errors: [errorMsg],
          duration: Date.now() - startTime,
        };
      }

      // Additional check: device.ipAddress must be configured for outgoing connections
      if (!device.ipAddress || typeof device.ipAddress !== 'string' || device.ipAddress.trim() === '') {
        const errorMsg = 'Device IP address is not configured. Static IP enforcement requires device.ipAddress to be set.';
        
        await storage.createDeviceSyncLog({
          deviceId,
          syncType: 'users',
          status: 'failed',
          recordsProcessed: 0,
          recordsCreated: 0,
          recordsUpdated: 0,
          recordsFailed: 0,
          errorMessage: `STATIC_IP_MISMATCH: ${errorMsg}`,
          companyId: companyId,
          completedAt: new Date(),
          duration: Date.now() - startTime,
        });

        return {
          success: false,
          recordsProcessed: 0,
          recordsCreated: 0,
          recordsUpdated: 0,
          recordsFailed: 0,
          errors: [errorMsg],
          duration: Date.now() - startTime,
        };
      }

      // Connect to device
      const zkDevice = new ZKLib(
        device.ipAddress,
        device.port,
        device.timeout || 10000,
        device.port
      );

      await zkDevice.createSocket();
      
      // Note: getUsers() is not available in ZKLib API
      // Users are managed via setUser/deleteUser methods
      await zkDevice.disconnect();
      
      // Return empty result since we can't fetch users directly
      const deviceUsers: any[] = [];

      // Sync each user
      for (const deviceUser of deviceUsers || []) {
        try {
          recordsProcessed++;
          
          // Find employee by biometric ID (filtered by company)
          const employees = await storage.getEmployees(companyId);
          const employee = employees.find(emp => emp.biometricId === deviceUser.uid?.toString());
          
          if (employee) {
            // Update existing employee
            await storage.updateEmployee(employee.id, {
              biometricId: deviceUser.uid?.toString(),
            });
            recordsUpdated++;
          } else {
            // Could create new employee or just log
            recordsFailed++;
            errors.push(`User ${deviceUser.uid} not found in system`);
          }
        } catch (error: any) {
          recordsFailed++;
          errors.push(`Error syncing user ${deviceUser.uid}: ${error.message}`);
        }
      }

      // Update device sync status
      const syncSummary = `Processed: ${recordsProcessed}, Created: ${recordsCreated}, Updated: ${recordsUpdated}, Failed: ${recordsFailed}`;
      console.log(`Sync summary for ${device.deviceName}: ${syncSummary}`);
      if (errors.length > 0) {
        console.warn(`Sync errors (first 5): ${errors.slice(0, 5).join('; ')}`);
      }
      
      await storage.updateBiometricDevice(deviceId, {
        lastSyncAt: new Date(),
        lastSyncStatus: recordsFailed === 0 ? 'success' : 'partial',
        lastSyncError: errors.length > 0 ? errors.slice(0, 10).join('; ') : undefined,
        isOnline: true,
        lastSeenAt: new Date(),
        connectionStatus: 'connected',
      });

      // Create sync log (device is already fetched above)
      await storage.createDeviceSyncLog({
        deviceId,
        syncType: 'users',
        status: recordsFailed === 0 ? 'success' : 'partial',
        recordsProcessed,
        recordsCreated,
        recordsUpdated,
        recordsFailed,
        errorMessage: errors.length > 0 ? errors.join('; ') : undefined,
        companyId: device.companyId, // Multi-tenant: company association
        completedAt: new Date(),
        duration: Date.now() - startTime,
      });

      return {
        success: recordsFailed === 0,
        recordsProcessed,
        recordsCreated,
        recordsUpdated,
        recordsFailed,
        errors,
        duration: Date.now() - startTime,
      };
    } catch (error: any) {
      errors.push(error.message);
      
      // Update device status
      try {
        await storage.updateBiometricDevice(deviceId, {
          lastSyncStatus: 'failed',
          lastSyncError: error.message,
          connectionStatus: 'error',
        });
      } catch (e) {
        // Ignore update errors
      }

      return {
        success: false,
        recordsProcessed,
        recordsCreated,
        recordsUpdated,
        recordsFailed,
        errors,
        duration: Date.now() - startTime,
      };
    }
  }

  /**
   * Sync attendance logs from device to database
   */
  async syncAttendanceLogs(deviceId: number, requestSourceIp?: string): Promise<SyncResult> {
    const startTime = Date.now();
    const errors: string[] = [];
    let recordsProcessed = 0;
    let recordsCreated = 0;
    let recordsUpdated = 0;
    let recordsFailed = 0;

    try {
      const device = await storage.getBiometricDevice(deviceId);
      if (!device) {
        throw new Error('Device not found');
      }

      // Ensure device has companyId (required for multi-tenancy)
      // Check for null, undefined, or empty string
      if (!device.companyId || typeof device.companyId !== 'string' || device.companyId.trim() === '') {
        return {
          success: false,
          recordsProcessed: 0,
          recordsCreated: 0,
          recordsUpdated: 0,
          recordsFailed: 0,
          errors: ['Device is missing companyId. Please update the device with a valid company association.'],
          duration: Date.now() - startTime,
        };
      }

      // Use device.companyId - it's been validated above
      const companyId = device.companyId;

      if (!device.syncAttendanceLogs) {
        return {
          success: true,
          recordsProcessed: 0,
          recordsCreated: 0,
          recordsUpdated: 0,
          recordsFailed: 0,
          errors: ['Attendance sync is disabled for this device'],
          duration: Date.now() - startTime,
        };
      }

      // ========== STRICT COMPANY STATIC IP ENFORCEMENT ==========
      // Validate request IP against company's allowedStaticIps BEFORE any TCP/SDK connection
      // Skip validation if requestSourceIp is not provided (scheduler-based syncs)
      if (requestSourceIp) {
        const companyIpValidation = await this.validateCompanyStaticIP(companyId, requestSourceIp);
        if (!companyIpValidation.valid) {
          const errorMsg = companyIpValidation.reason || `STATIC_IP_VALIDATION: IP validation failed`;
          console.warn(`[BiometricDeviceService] Security warning: ${errorMsg}`);
          
          // Log security violation
          try {
            await storage.createDeviceSyncLog({
              deviceId: deviceId,
              syncType: 'attendance',
              success: false,
              recordsProcessed: 0,
              recordsCreated: 0,
              recordsUpdated: 0,
              recordsFailed: 0,
              errorMessage: errorMsg,
              companyId: companyId,
              completedAt: new Date(),
              duration: Date.now() - startTime,
            });
          } catch (e) {
            // Ignore log errors
          }
          
          return {
            success: false,
            recordsProcessed: 0,
            recordsCreated: 0,
            recordsUpdated: 0,
            recordsFailed: 0,
            errors: [errorMsg],
            duration: Date.now() - startTime,
          };
        }
      }

      // ========== STRICT STATIC IP ENFORCEMENT ==========
      // Validate static IP BEFORE any TCP/SDK connection
      // For outgoing connections (server -> device), we validate device.ipAddress is configured
      // The connection will use device.ipAddress, so validation passes if configured
      const ipValidation = this.validateStaticIP(device, requestSourceIp);
      
      if (!ipValidation.valid) {
        const errorMsg = ipValidation.reason || `STATIC_IP_MISMATCH: IP validation failed`;
        
        // Log the rejection with required fields
        await storage.createDeviceSyncLog({
          deviceId,
          syncType: 'attendance',
          status: 'failed',
          recordsProcessed: 0,
          recordsCreated: 0,
          recordsUpdated: 0,
          recordsFailed: 0,
          errorMessage: errorMsg,
          companyId: companyId,
          completedAt: new Date(),
          duration: Date.now() - startTime,
        });

        // Return { success: false, skipped: true } - do NOT throw
        return {
          success: false,
          recordsProcessed: 0,
          recordsCreated: 0,
          recordsUpdated: 0,
          recordsFailed: 0,
          errors: [errorMsg],
          duration: Date.now() - startTime,
        };
      }

      // Additional check: device.ipAddress must be configured for outgoing connections
      if (!device.ipAddress || typeof device.ipAddress !== 'string' || device.ipAddress.trim() === '') {
        const errorMsg = 'Device IP address is not configured. Static IP enforcement requires device.ipAddress to be set.';
        
        await storage.createDeviceSyncLog({
          deviceId,
          syncType: 'attendance',
          status: 'failed',
          recordsProcessed: 0,
          recordsCreated: 0,
          recordsUpdated: 0,
          recordsFailed: 0,
          errorMessage: `STATIC_IP_MISMATCH: ${errorMsg}`,
          companyId: companyId,
          completedAt: new Date(),
          duration: Date.now() - startTime,
        });

        return {
          success: false,
          recordsProcessed: 0,
          recordsCreated: 0,
          recordsUpdated: 0,
          recordsFailed: 0,
          errors: [errorMsg],
          duration: Date.now() - startTime,
        };
      }

      // Connect to device with retry logic
      console.log(`Connecting to device ${device.deviceName} at ${device.ipAddress}:${device.port}`);
      
      let zkDevice: any = null;
      const retryCount = device.retryCount || 3;
      const retryDelay = device.retryDelay || 1000;
      let lastConnectError: any = null;
      
      // Retry connection with exponential backoff
      for (let attempt = 0; attempt <= retryCount; attempt++) {
        try {
          if (attempt > 0) {
            const backoffDelay = retryDelay * Math.pow(2, attempt - 1); // Exponential backoff
            console.log(`Retry attempt ${attempt}/${retryCount} after ${backoffDelay}ms delay...`);
            await new Promise(resolve => setTimeout(resolve, backoffDelay));
          }
          
          zkDevice = new ZKLib(
            device.ipAddress,
            device.port,
            device.timeout || 10000,
            device.port
          );

          await zkDevice.createSocket();
          console.log(`Successfully connected to device ${device.deviceName}${attempt > 0 ? ` (after ${attempt} retries)` : ''}`);
          
          // Update device status immediately after successful connection
          try {
            await storage.updateBiometricDevice(deviceId, {
              isOnline: true,
              lastSeenAt: new Date(),
              connectionStatus: 'connected',
            });
          } catch (e) {
            // Ignore update errors, continue with sync
            console.warn(`Failed to update device status after connection: ${e}`);
          }
          
          // Connection successful, break out of retry loop
          break;
        } catch (connectError: any) {
          lastConnectError = connectError;
          const errorMsg = connectError?.message || connectError?.toString() || String(connectError);
          
          if (attempt < retryCount) {
            console.warn(`Connection attempt ${attempt + 1}/${retryCount + 1} failed: ${errorMsg}. Retrying...`);
          } else {
            // Final attempt failed
            console.error(`Failed to connect to device ${device.deviceName} at ${device.ipAddress}:${device.port} after ${retryCount + 1} attempts`);
            console.error(`Final connection error: ${errorMsg}`);
            
            // Update device status to reflect connection failure
            try {
              await storage.updateBiometricDevice(deviceId, {
                isOnline: false,
                connectionStatus: 'disconnected',
                lastSyncStatus: 'failed',
                lastSyncError: `Connection failed after ${retryCount + 1} attempts: ${errorMsg}`,
              });
            } catch (e) {
              // Ignore update errors
            }
            
            // Return failure result instead of throwing
            return {
              success: false,
              recordsProcessed: 0,
              recordsCreated: 0,
              recordsUpdated: 0,
              recordsFailed: 0,
              errors: [`Failed to connect to device after ${retryCount + 1} attempts: ${errorMsg}`],
              duration: Date.now() - startTime,
            };
          }
        }
      }
      
      // If we get here without a connection, something went wrong
      if (!zkDevice) {
        const errorMsg = lastConnectError?.message || 'Unknown connection error';
        return {
          success: false,
          recordsProcessed: 0,
          recordsCreated: 0,
          recordsUpdated: 0,
          recordsFailed: 0,
          errors: [`Failed to establish connection: ${errorMsg}`],
          duration: Date.now() - startTime,
        };
      }
      
      // Get attendance logs from device
      console.log(`Fetching attendance logs from device ${device.deviceName}...`);
      const logsResponse = await zkDevice.getAttendances();
      await zkDevice.disconnect();
      console.log(`Disconnected from device ${device.deviceName}`);

      // getAttendances() returns { data: any[] }
      let deviceLogs = logsResponse?.data || [];
      
      console.log(`Fetched ${deviceLogs.length} attendance logs from device ${device.deviceName}`);

      // Get company timezone BEFORE filtering (needed for timestamp conversion)
      const companySettings = await storage.getCompanySettings(companyId);
      const companyTimezone = companySettings?.timezone || device.timezone || 'UTC';
      console.log(`Using timezone: ${companyTimezone} for company ${companyId}`);

      // Get last sync time to only sync new records
      // Use a 1 minute buffer to catch any records that might have been missed
      // lastSyncAt is stored in UTC, so we compare against UTC timestamps
      const lastSyncTime = device.lastSyncAt 
        ? new Date(new Date(device.lastSyncAt).getTime() - 60000) // 1 minute before last sync
        : new Date(0);
      
      console.log(`Last sync time (UTC): ${lastSyncTime.toISOString()}, filtering logs after this time`);

      // CRITICAL: Device timestamps are in company timezone, but lastSyncTime is in UTC
      // We must convert device timestamps to UTC before comparison
      // Filter logs by sync time and sort chronologically (oldest first)
      // CRITICAL: Strict chronological ordering ensures clock-ins are processed before clock-outs
      // IDEMPOTENCY: Processing in strict chronological order prevents race conditions
      deviceLogs = deviceLogs
        .map((log: any) => {
          // Convert device timestamp from company timezone to UTC for comparison
          const deviceLogTime = log.recordTime || log.timestamp;
          if (!deviceLogTime) {
            return { ...log, _utcTime: null, _originalTime: null };
          }
          
          // Parse device time (assumed to be in company timezone)
          const deviceTime = typeof deviceLogTime === 'string' 
            ? new Date(deviceLogTime) 
            : deviceLogTime instanceof Date
            ? deviceLogTime
            : new Date(deviceLogTime);
          
          // Validate parsed date
          if (isNaN(deviceTime.getTime())) {
            console.warn(`Invalid device timestamp: ${deviceLogTime}`);
            return { ...log, _utcTime: null, _originalTime: deviceLogTime };
          }
          
          // Convert from company timezone to UTC for comparison with lastSyncTime
          const utcTime = fromZonedTime(deviceTime, companyTimezone);
          
          return { ...log, _utcTime: utcTime, _originalTime: deviceLogTime };
        })
        .filter((log: any) => {
          // Filter out logs without valid timestamps
          if (!log._utcTime) {
            console.warn(`Skipping log with invalid timestamp: ${log._originalTime}`);
            return false;
          }
          // Compare UTC timestamps
          const isNew = log._utcTime.getTime() > lastSyncTime.getTime();
          if (!isNew) {
            console.log(`Skipping log: deviceTime=${log._originalTime} (UTC: ${log._utcTime.toISOString()}) <= lastSyncTime (${lastSyncTime.toISOString()})`);
          }
          return isNew;
        })
        .sort((a: any, b: any) => {
          // Primary sort: by UTC timestamp (strict chronological order - oldest first)
          const timeA = a._utcTime.getTime();
          const timeB = b._utcTime.getTime();
          if (timeA !== timeB) {
            return timeA - timeB; // Sort ascending (oldest first)
          }
          // Secondary sort: by verifyMode (clock-in before clock-out if same timestamp)
          const verifyModeA = a.verifyMode || a.verify || 1;
          const verifyModeB = b.verifyMode || b.verify || 1;
          return verifyModeA - verifyModeB;
        })
        .map((log: any) => {
          // Remove temporary fields used for filtering/sorting
          const { _utcTime, _originalTime, ...cleanLog } = log;
          return cleanLog;
        });
      
      console.log(`Processing ${deviceLogs.length} new logs in strict chronological order (oldest first)`);

      // Get all employees for matching (filtered by company)
      // Always use the device's companyId (already validated above)
      const employees = await storage.getEmployees(companyId);
      
      // Log employee biometric IDs for debugging
      const employeesWithBiometricId = employees.filter(emp => emp.biometricId);
      console.log(`Found ${employees.length} employees for company ${companyId}, ${employeesWithBiometricId.length} have biometricId set`);
      if (employeesWithBiometricId.length > 0) {
        console.log(`Employee biometricIds: ${employeesWithBiometricId.map(e => `${e.firstName} ${e.lastName}=${e.biometricId}`).join(', ')}`);
      }

      // Process logs one by one in strict chronological order
      // This ensures clock-ins are created before clock-outs are processed
      for (const deviceLog of deviceLogs) {
        try {
          // Device reports time in its local timezone (assume company timezone)
          // Convert from company timezone to UTC for storage
          const deviceLogTime = deviceLog.recordTime || deviceLog.timestamp;
          let logTime: Date;
          
          if (deviceLogTime) {
            // Parse the device time as if it's in the company timezone
            const deviceTime = typeof deviceLogTime === 'string' 
              ? new Date(deviceLogTime) 
              : deviceLogTime instanceof Date
              ? deviceLogTime
              : new Date(deviceLogTime);
            
            // Convert from company timezone to UTC
            logTime = fromZonedTime(deviceTime, companyTimezone);
          } else {
            // Fallback if time format is unexpected
            logTime = new Date();
          }
          
          const biometricUserId = String(deviceLog.deviceUserId || deviceLog.userId || deviceLog.uid || '');
          const deviceUserName = String(deviceLog.name || deviceLog.userName || '').trim();
          
          // IDEMPOTENCY: Create unique hash for this device log to prevent duplicate processing
          // Format: deviceId_timestamp_userId_verifyMode
          // This hash is globally unique per company (enforced by unique index)
          const verifyMode = deviceLog.verifyMode || deviceLog.verify || 1;
          const deviceLogHash = `${device.deviceId}_${logTime.getTime()}_${biometricUserId}_${verifyMode}`;
          
          recordsProcessed++;
          console.log(`\n[${recordsProcessed}] Processing log: deviceTime=${deviceLogTime}, companyTZ=${companyTimezone}, UTC=${logTime.toISOString()}, biometricId=${biometricUserId}, hash=${deviceLogHash}`);
          
          // ========== HARDENED RULE #1: biometricId MUST exist ==========
          // Biometric logs MUST be processed ONLY if biometricId exists
          if (!biometricUserId || biometricUserId.trim() === '') {
            // Log as ignored (no biometricId)
            try {
              await storage.createDeviceUnmappedLog({
                deviceId: deviceId,
                companyId: companyId,
                biometricId: '', // Empty biometricId
                deviceUserName: deviceUserName || null,
                logTime: logTime,
                verifyMode: verifyMode,
                deviceLogHash: deviceLogHash,
                reason: 'NO_BIOMETRIC_ID',
              });
            } catch (e) {
              // Ignore log errors
            }
            
            console.log(`  → IGNORED: Log has no biometricId, skipping attendance creation`);
            continue; // Skip logs without biometricId
          }
          
          // ========== IDEMPOTENCY CHECK #1: deviceLogHash (globally unique per company) ==========
          // CRITICAL: Check if this exact log has already been processed BEFORE any database operations
          // TENANT-SAFE: Use direct MongoDB query with companyId + deviceLogHash for idempotency
          // This uses the unique index { deviceLogHash: 1, companyId: 1 } for fast, tenant-safe lookup
          // If hash exists, skip silently (idempotent behavior)
          const existingRecordByHash = await storage.findAttendanceByDeviceLogHash(deviceLogHash, companyId);
          
          if (existingRecordByHash) {
            console.log(`  → SKIP (idempotent): deviceLogHash ${deviceLogHash} already processed in record ${existingRecordByHash.id}`);
            continue; // Skip silently - already processed (idempotent)
          }
          
          // ========== HARDENED RULE #2: Employee matching with company validation ==========
          // Find employee using ONLY biometricId matching (strict matching)
          // Filter employees by company FIRST to ensure company isolation
          const companyEmployees = employees.filter(emp => emp.companyId === companyId);
          
          let employee = null;
          
          // Strategy 1: Match by exact biometricId (ONLY within same company)
          if (biometricUserId) {
            employee = companyEmployees.find(emp => emp.biometricId === biometricUserId);
          }
          
          // Strategy 2: Match by employeeId (exact match, ONLY within same company)
          if (!employee && biometricUserId) {
            employee = companyEmployees.find(emp => emp.employeeId === biometricUserId);
          }
          
          // Strategy 3: Match by extracting numeric part from employeeId (e.g., "EMP0001" -> "1")
          // ONLY within same company
          if (!employee && biometricUserId) {
            const numericBiometricId = biometricUserId.replace(/\D/g, ''); // Extract only digits
            if (numericBiometricId) {
              employee = companyEmployees.find(emp => {
                const empNumericId = emp.employeeId.replace(/\D/g, ''); // Extract digits from employeeId
                return empNumericId === numericBiometricId;
              });
            }
          }
          
          // ========== HARDENED RULE #3: If biometricId exists but no employee found, create unmapped log ==========
          if (!employee) {
            // Create DeviceUnmappedLog entry for audit trail
            try {
              await storage.createDeviceUnmappedLog({
                deviceId: deviceId,
                companyId: companyId,
                biometricId: biometricUserId,
                deviceUserName: deviceUserName || null,
                logTime: logTime,
                verifyMode: verifyMode,
                deviceLogHash: deviceLogHash,
                reason: 'EMPLOYEE_NOT_FOUND',
              });
            } catch (e) {
              // Ignore log errors, but log warning
              console.warn(`  ⚠ Failed to create unmapped log entry: ${e}`);
            }
            
            recordsFailed++;
            const errorMsg = `[UNMAPPED] Employee not found for biometricId=${biometricUserId}, name=${deviceUserName || '(empty)'}, companyId=${companyId}. Logged to DeviceUnmappedLog.`;
            errors.push(errorMsg);
            console.warn(`  ⚠ ${errorMsg}`);
            continue; // Do NOT attempt attendance creation
          }
          
          // ========== HARDENED RULE #4: Employee MUST belong to same company (double-check) ==========
          // This should never happen if we filtered correctly above, but add as safety check
          if (!employee.companyId || employee.companyId !== companyId) {
            // Create DeviceUnmappedLog entry for security audit
            try {
              await storage.createDeviceUnmappedLog({
                deviceId: deviceId,
                companyId: companyId,
                biometricId: biometricUserId,
                deviceUserName: deviceUserName || null,
                logTime: logTime,
                verifyMode: verifyMode,
                deviceLogHash: deviceLogHash,
                reason: 'COMPANY_MISMATCH',
              });
            } catch (e) {
              // Ignore log errors
            }
            
            recordsFailed++;
            const errorMsg = `[SECURITY REJECTED] Employee ${employee.id} (${employee.firstName} ${employee.lastName}) belongs to different company. Device companyId: ${companyId}, Employee companyId: ${employee.companyId || 'missing'}. Logged to DeviceUnmappedLog.`;
            errors.push(errorMsg);
            console.error(`  ✗ ${errorMsg}`);
            continue; // Do NOT attempt attendance creation
          }
          
          console.log(`  → [VALID] Matched employee: ${employee.firstName} ${employee.lastName} (ID: ${employee.id}, companyId: ${employee.companyId})`);
          
          // Use the validated companyId (device's companyId, which matches employee's companyId)
          const recordCompanyId = companyId;
          
          // Update employee biometricId if needed
          if (!employee.biometricId && biometricUserId) {
            try {
              await storage.updateEmployee(employee.id, {
                biometricId: biometricUserId,
              });
              employee.biometricId = biometricUserId;
              console.log(`  → Updated employee biometricId to ${biometricUserId}`);
            } catch (e) {
              // Ignore
            }
          }
          
          // CRITICAL: Always query database directly for active session (most up-to-date)
          // Use companyId to ensure we only get sessions for this company
          const activeSession = await storage.getActiveAttendance(employee.id, companyId);
          
          if (activeSession) {
            const clockInTime = new Date(activeSession.clockIn).getTime();
            const logTimeMs = logTime.getTime();
            const timeDiff = logTimeMs - clockInTime;
            
          // Get employee's shift for shift window calculation
          // Explicitly handle undefined: if shiftId exists, fetch it; otherwise use null
          // Normalize Shift type: description, clockInLateMargin, clockOutEarlyMargin can be undefined, convert to null
          let employeeShift: { id: number; name: string; description: string | null; createdAt: Date; startTime: string; endTime: string; daysOfWeek: string[]; clockInLateMargin: number | null; clockOutEarlyMargin: number | null; } | null = null;
          if (employee.shiftId !== null && employee.shiftId !== undefined) {
            const fetchedShift = await storage.getShift(employee.shiftId);
            if (fetchedShift) {
              // Normalize all optional fields: undefined -> null
              employeeShift = {
                ...fetchedShift,
                description: fetchedShift.description ?? null,
                clockInLateMargin: fetchedShift.clockInLateMargin ?? null,
                clockOutEarlyMargin: fetchedShift.clockOutEarlyMargin ?? null,
              };
            }
          }
            
            // Use shift window service to determine if clock-out is in same shift window
            // This properly handles overnight shifts (e.g., 6 PM - 3 AM)
            const isClockOutInSameWindow = await shiftWindowService.isClockOutInSameWindow(
              activeSession.clockIn,
              logTime,
              employeeShift,
              companyId,
              employee.id
            );
            
            // Improved clock-out detection with better time validation
            const MIN_CLOCK_OUT_INTERVAL = 60000; // 1 minute minimum
            const MAX_CLOCK_OUT_INTERVAL = 24 * 60 * 60 * 1000; // 24 hours maximum
            const isValidClockOut = timeDiff >= MIN_CLOCK_OUT_INTERVAL && timeDiff <= MAX_CLOCK_OUT_INTERVAL;
            const isDuplicateScan = Math.abs(timeDiff) < MIN_CLOCK_OUT_INTERVAL; // Within 1 minute = duplicate scan
            
            console.log(`  → Active session found: ID=${activeSession.id}, ClockIn=${activeSession.clockIn.toISOString()}`);
            console.log(`  → Shift window check: clockOutInSameWindow=${isClockOutInSameWindow}, validClockOut=${isValidClockOut}, timeDiff=${timeDiff}ms, isDuplicateScan=${isDuplicateScan}`);
            
            if (isDuplicateScan && !isValidClockOut) {
              // This is a duplicate scan within 1 minute of clock in - skip it
              console.log(`  → Skipping duplicate scan (within 1 minute of clock in)`);
              continue;
            }
            
            // Use shift window logic instead of same-day logic for overnight shifts
            if (isValidClockOut && isClockOutInSameWindow) {
              // This is a valid clock out - update existing record
              
              // ========== IDEMPOTENCY CHECK #2: deviceLogHash before update ==========
              // CRITICAL: Check hash again before update (race condition protection)
              // If hash already exists in another record, skip silently (idempotent)
              const existingHashRecord = await storage.findAttendanceByDeviceLogHash(deviceLogHash, companyId);
              if (existingHashRecord && existingHashRecord.id !== activeSession.id) {
                console.log(`  → SKIP (idempotent): deviceLogHash ${deviceLogHash} already processed in record ${existingHashRecord.id}`);
                continue; // Skip silently - already processed (idempotent)
              }
              
              // If hash exists in the same record, check if clock-out is already set
              // This handles the case where the same log was processed twice (idempotent)
              if (activeSession.deviceLogHash === deviceLogHash && activeSession.clockOut) {
                console.log(`  → SKIP (idempotent): deviceLogHash ${deviceLogHash} already processed for this record (clock-out already set)`);
                continue; // Skip silently - already processed (idempotent)
              }
              
              try {
                console.log(`  → UPDATING clock out for record ${activeSession.id}...`);
                
                // CRITICAL: Check if record is locked for payroll
                // When payrollLocked=true, no biometric updates are allowed
                if ((activeSession as any).payrollLocked === true) {
                  console.log(`  → SKIPPING: Active session ${activeSession.id} is locked for payroll. Biometric sync cannot update locked records.`);
                  continue; // Skip this log - payroll lock takes precedence
                }
                
                // CRITICAL: Check if manual entry is past cutoff (shiftEnd + gracePeriod)
                const { isManualEntry } = await import('../constants/attendance-constants');
                if (isManualEntry(activeSession as any)) {
                  // Get shift window for the manual record's clock-in
                  const manualShiftWindow = await shiftWindowService.getShiftWindow(
                    activeSession.clockIn,
                    employeeShift,
                    companyId,
                    employee.id
                  );
                  
                  // Check if manual record is past cutoff
                  const isPastCutoff = await this.isManualRecordPastCutoff(
                    activeSession,
                    logTime,
                    manualShiftWindow,
                    employeeShift
                  );
                  
                  if (isPastCutoff) {
                    // Manual record is past cutoff - auto-close it and proceed with biometric update
                    console.log(`  → Manual record ${activeSession.id} is past cutoff (shiftEnd + gracePeriod), auto-closing...`);
                    await this.autoCloseManualRecord(
                      activeSession.id,
                      manualShiftWindow.shiftEndDatetime,
                      companyId
                    );
                    // Continue to process biometric clock-out below
                  } else {
                    // Manual entry is still within cutoff - skip biometric update
                    console.log(`  → SKIPPING: Active session ${activeSession.id} is a manual entry (within cutoff). Manual entry takes precedence.`);
                    continue; // Skip this log - manual entry takes precedence
                  }
                }
                
                // CRITICAL: For cross-day/night shifts, workDate must remain unchanged
                // workDate is derived from clock-in time and shift start, NOT from clock-out time
                // Even if clock-out occurs on the next calendar day, workDate stays the same
                // This ensures attendance is never auto-split across dates
                
                // Only set attendanceStatus if it's a biometric entry (not manual)
                const updateData: any = {
                  clockOut: logTime,
                  deviceLogHash: deviceLogHash, // Mark this log as processed
                  source: 'biometric', // Ensure source is set
                  // CRITICAL: DO NOT include workDate in update - it must remain unchanged
                  // workDate is immutable and should never be recalculated on clock-out update
                  // workDate is always based on the original clock-in time and shift start date
                };
                
                // Use validation service to determine attendance status for biometric records
                // Normalize biometricStatus: never null, only set when applicable
                const normalizedBiometricStatus: string | undefined = activeSession.biometricStatus || undefined;
                const statusValidation = await attendanceValidationService.validateAttendanceStatus({
                  clockIn: activeSession.clockIn,
                  clockOut: logTime,
                  biometricStatus: normalizedBiometricStatus,
                }, { allowDefaults: true });
                
                // Use validation service result - do not calculate status here
                // This service should not assign attendance states - validation service handles that
                if (statusValidation.validatedData?.attendanceStatus) {
                  updateData.attendanceStatus = statusValidation.validatedData.attendanceStatus;
                } else {
                  // If validation doesn't provide status, default to present
                  // Status resolution is handled by validation service, not this ingestion service
                  updateData.attendanceStatus = "present";
                }
                
                // Ensure source is set to biometric
                updateData.source = 'biometric';
                
                // TENANT-SAFE: Include companyId for tenant isolation
                // CRITICAL: workDate is NOT included in updateData - it remains unchanged from clock-in
                const updateResult = await storage.updateAttendanceRecord(activeSession.id, updateData, {
                  allowManualOverride: false, // Never allow biometric to override manual
                  companyId, // TENANT-SAFE: Always provide companyId
                });
                
                // Determine new state and transition if needed (clock-out should transition to PRESENT)
                // Import state machine service - AttendanceState is an enum, use it correctly
                const { attendanceStateMachineService, TransitionReason, AttendanceState } = await import('./attendance-state-machine-service');
                // Normalize updateResult for determineState: ensure biometricStatus is not null
                // determineState accepts Partial<AttendanceRecord>, normalize the record
                const normalizedRecord: Partial<AttendanceRecord> = {
                  ...updateResult,
                  biometricStatus: (updateResult as any).biometricStatus ?? undefined,
                };
                const newState = await attendanceStateMachineService.determineState(normalizedRecord);
                // AttendanceState is an enum - use the enum value directly, TypeScript infers correctly
                const currentState = (updateResult as any).stateMachineState || AttendanceState.INCOMPLETE;
                
                // If state changed, transition it
                if (newState !== currentState) {
                  await attendanceStateMachineService.transitionState(
                    activeSession.id,
                    newState,
                    TransitionReason.CLOCK_OUT,
                    { id: "system", role: "system" },
                    { biometric: true, deviceId: device.deviceId },
                    companyId // TENANT-SAFE: Always provide companyId
                  );
                }
                
                // Emit event for real-time sync
                const { attendanceEventsService } = await import('./attendance-events-service');
                attendanceEventsService.emitUpdated(activeSession.id, companyId);
                
                recordsUpdated++;
                const hoursWorked = timeDiff / (1000 * 60 * 60);
                console.log(`  ✓✓✓ SUCCESS: Clock OUT updated! Record ${activeSession.id}: ${hoursWorked.toFixed(2)} hours worked`);
              } catch (updateError: any) {
                // Check if error is due to duplicate hash (race condition)
                if (updateError.code === 11000 || updateError.message?.includes('duplicate')) {
                  console.log(`  → Duplicate detected during clock out update (race condition), skipping`);
                } else {
                  recordsFailed++;
                  const errorMsg = `Failed to update clock out: ${updateError.message}`;
                  errors.push(errorMsg);
                  console.error(`  ✗ ERROR: ${errorMsg}`);
                  console.error(`  Error stack:`, updateError.stack);
                }
              }
              continue; // Skip to next log - don't create new record
            } else if (!isClockOutInSameWindow) {
              // Active session exists but clock-out is outside the shift window
              // This means the shift has ended (for overnight shifts, this happens after shift end time)
              // Close the previous session at the shift end time
              try {
                // Get shift window for the clock-in to determine proper shift end
                // employeeShift is already resolved above (null or Shift, never undefined)
                const shiftWindow = await shiftWindowService.getShiftWindow(
                  activeSession.clockIn,
                  employeeShift, // Already validated as Shift | null
                  companyId,
                  employee.id
                );
                
                // Use shift end time instead of end of day for proper overnight shift handling
                const shiftEndTime = shiftWindow.shiftEndDatetime;
                
                // CRITICAL: Check if record is locked for payroll
                // When payrollLocked=true, no biometric updates are allowed
                if ((activeSession as any).payrollLocked === true) {
                  console.log(`  → SKIPPING: Active session ${activeSession.id} is locked for payroll. Biometric sync cannot close locked records.`);
                  continue; // Skip closing this session - payroll lock takes precedence
                }
                
                // CRITICAL: Check if manual entry is past cutoff (shiftEnd + gracePeriod)
                const { isManualEntry } = await import('../constants/attendance-constants');
                if (isManualEntry(activeSession as any)) {
                  // Reuse shiftWindow already calculated above (line 1302)
                  // Check if manual record is past cutoff
                  const isPastCutoff = await this.isManualRecordPastCutoff(
                    activeSession,
                    logTime,
                    shiftWindow, // Reuse shiftWindow from above
                    employeeShift
                  );
                  
                  if (isPastCutoff) {
                    // Manual record is past cutoff - auto-close it and proceed with shift end closure
                    console.log(`  → Manual record ${activeSession.id} is past cutoff (shiftEnd + gracePeriod), auto-closing...`);
                    await this.autoCloseManualRecord(
                      activeSession.id,
                      shiftWindow.shiftEndDatetime,
                      companyId
                    );
                    // Continue to close at shift end time below
                  } else {
                    // Manual entry is still within cutoff - skip biometric update
                    console.log(`  → SKIPPING: Active session ${activeSession.id} is a manual entry (within cutoff). Manual entry takes precedence.`);
                    continue; // Skip closing this session - manual entry takes precedence
                  }
                }
                
                // Use validation service to determine attendance status based on shift duration
                // Normalize biometricStatus: never null, only set when applicable
                const normalizedBiometricStatus: string | undefined = activeSession.biometricStatus || undefined;
                const statusValidation = await attendanceValidationService.validateAttendanceStatus({
                  clockIn: activeSession.clockIn,
                  clockOut: shiftEndTime,
                  biometricStatus: normalizedBiometricStatus,
                }, { allowDefaults: true });
                
                // CRITICAL: For cross-day/night shifts, workDate must remain unchanged
                // workDate is derived from clock-in time and shift start, NOT from clock-out time
                // Even if closing session at shift end (which may be next day), workDate stays the same
                const closeData: any = {
                  clockOut: shiftEndTime,
                  source: 'biometric', // Ensure source is set
                  // CRITICAL: DO NOT include workDate in update - it must remain unchanged
                  // workDate is immutable and should never be recalculated when closing session
                  // workDate is always based on the original clock-in time and shift start date
                };
                
                if (statusValidation.validatedData?.attendanceStatus) {
                  closeData.attendanceStatus = statusValidation.validatedData.attendanceStatus;
                } else {
                  // Fallback to present if validation doesn't provide status
                  closeData.attendanceStatus = "present";
                }
                
                // TENANT-SAFE: Include companyId for tenant isolation
                // CRITICAL: workDate is NOT included in closeData - it remains unchanged from clock-in
                await storage.updateAttendanceRecord(activeSession.id, closeData, {
                  allowManualOverride: false, // Never allow biometric to override manual
                  companyId, // TENANT-SAFE: Always provide companyId
                });
                
                // Emit event for real-time sync
                const { attendanceEventsService } = await import('./attendance-events-service');
                attendanceEventsService.emitUpdated(activeSession.id, companyId);
                
                console.log(`  → Closed previous shift window session (shift ended at ${shiftEndTime.toISOString()})`);
              } catch (e) {
                console.error(`  → Failed to close previous shift window session: ${e}`);
              }
              // Continue to create new clock in below
            } else {
              // Clock-out is in same window but invalid time - skip this log
              console.log(`  → Invalid clock out time (diff: ${timeDiff}ms, valid: ${isValidClockOut}), skipping`);
              continue;
            }
          } else {
            console.log(`  → No active session found - treating as clock in`);
          }
          
          // No active session or previous session was closed - create new clock in
          // Note: Duplicate check by deviceLogHash already performed at line 494 using indexed MongoDB query
          // No need for redundant in-memory scan here
          
          // Enhanced duplicate punch check for clock-ins
          const duplicateType = await attendanceValidationService.checkDuplicatePunch(
            employee.id,
            logTime,
            "clock_in",
            companyId
          );
          
          if (duplicateType === "clock_in") {
            console.log(`  → Duplicate clock-in detected within time window, skipping`);
            continue;
          }
          
          // Leave & Holiday Awareness: Check if employee is on leave or if it's a holiday/day-off
          // Don't create biometric records for employees on leave or on holidays
          const logDate = new Date(logTime);
          const isOnLeave = await leaveService.isEmployeeOnLeave(
            employee.id,
            logDate,
            companyId
          );
          
          if (isOnLeave) {
            console.log(`  → Employee ${employee.id} is on leave for ${logDate.toISOString().split('T')[0]}, skipping biometric record creation`);
            continue;
          }
          
          // Check if date is a company holiday (uses company timezone for evaluation)
          let isHoliday = false;
          try {
            isHoliday = await storage.isCompanyHoliday(companyId, logDate);
          } catch (error: any) {
            console.warn(`  → Holiday check failed for company ${companyId} on ${logDate.toISOString().split('T')[0]}: ${error.message}`);
            isHoliday = false; // Fail-safe: treat as not a holiday if check fails
          }
          
          const isDayOff = await policyResolverService.isDayOff(companyId, logDate);
          
          if (isHoliday || isDayOff) {
            console.log(`  → Date ${logDate.toISOString().split('T')[0]} is a ${isHoliday ? 'company holiday' : 'day-off'} for company ${companyId}, skipping biometric record creation`);
            continue;
          }
          
          // CRITICAL: Calculate shift window for workDate derivation
          // workDate must be derived from company timezone and shift start date
          // Rules:
          // 1. workDate is always based on shift start date (not clock-in calendar date)
          // 2. If clockIn occurs before shiftStart but clockOut is next day, keep same workDate
          // 3. Never auto-split attendance across dates
          // 4. workDate is immutable once set (never changes on clock-out update)
          // 5. Manual correction can still change workDate if needed (handled by storage layer)
          
          // Explicitly handle undefined: if shiftId exists, fetch it; otherwise use null
          // Normalize Shift type: description, clockInLateMargin, clockOutEarlyMargin can be undefined, convert to null
          let employeeShift: { id: number; name: string; description: string | null; createdAt: Date; startTime: string; endTime: string; daysOfWeek: string[]; clockInLateMargin: number | null; clockOutEarlyMargin: number | null; } | null = null;
          if (employee.shiftId !== null && employee.shiftId !== undefined) {
            const fetchedShift = await storage.getShift(employee.shiftId);
            if (fetchedShift) {
              // Normalize all optional fields: undefined -> null
              employeeShift = {
                ...fetchedShift,
                description: fetchedShift.description ?? null,
                clockInLateMargin: fetchedShift.clockInLateMargin ?? null,
                clockOutEarlyMargin: fetchedShift.clockOutEarlyMargin ?? null,
              };
            }
          }
          
          // CRITICAL: Calculate shift window using clock-in time (logTime)
          // This ensures workDate is derived from the shift start date in company timezone
          // Even if clock-in happens before shift start, workDate is based on shift start date
          // This handles cross-day shifts correctly: workDate stays the same even if clock-out is next day
          const shiftWindow = await shiftWindowService.getShiftWindow(
            logTime, // Clock-in time (used to determine shift window and workDate)
            employeeShift, // Already validated as Shift | null
            companyId,
            employee.id
          );
          
          // CRITICAL: workDate is derived from shift window start date (in company timezone)
          // This ensures:
          // - workDate is always based on company timezone (not UTC)
          // - workDate is based on shift start date, not clock-in calendar date
          // - For night shifts: if clockIn is before shiftStart but clockOut is next day, workDate stays same
          // - workDate never auto-splits across dates
          const workDateForCheck = shiftWindow.workDate;
          
          // FIXED: Check for existing record by workDate (not shift window)
          // Manual records should NOT block biometric attendance creation
          // If manual record exists for workDate, mark it as overriddenByBiometric=true
          // Then proceed to create biometric record (unique index will prevent duplicate if both try to save)
          const workDateForDedup = shiftWindow.workDate;
          // FIXED: Use different variable name to avoid redeclaration - let TypeScript infer the correct type
          const existingAttendanceRecord = await storage.findAttendanceByWorkDate(employee.id, companyId, workDateForDedup);
          
          if (existingAttendanceRecord) {
            const { isManualEntry } = await import('../constants/attendance-constants');
            // FIXED: Explicitly type to avoid type narrowing issues - use the inferred type
            const recordToCheck = existingAttendanceRecord;
            const isManual = isManualEntry(recordToCheck as any);
            
            if (isManual) {
              // Get shift window for the manual record's clock-in to check cutoff
              const manualShiftWindow = await shiftWindowService.getShiftWindow(
                recordToCheck.clockIn,
                employeeShift,
                companyId,
                employee.id
              );
              
              // Check if manual record is past cutoff (shiftEnd + gracePeriod)
              const isPastCutoff = await this.isManualRecordPastCutoff(
                recordToCheck,
                logTime, // Current biometric log time
                manualShiftWindow,
                employeeShift
              );
              
              if (isPastCutoff) {
                // Manual record is past cutoff - auto-close it and mark as overridden
                console.log(`  → Manual record ${recordToCheck.id} is past cutoff (shiftEnd + gracePeriod), auto-closing and marking as overridden`);
                
                await this.autoCloseManualRecord(
                  recordToCheck.id,
                  manualShiftWindow.shiftEndDatetime,
                  companyId
                );
                
                // Delete the auto-closed manual record to allow biometric record creation
                // The unique index enforces one record per workDate, so we must delete before creating
                await storage.deleteAttendanceRecord(recordToCheck.id);
                console.log(`  → Deleted auto-closed manual record ${recordToCheck.id} to allow biometric record creation`);
                
                // Continue to create biometric record below (don't skip)
                // The record will be created with the biometric data
              } else {
                // Manual record is still within cutoff - it takes precedence
                // Mark it as overridden but don't delete (biometric is source of truth after cutoff)
                console.log(`  → Manual record ${recordToCheck.id} exists but is within cutoff. Marking as overridden but preserving.`);
                
                try {
                  await storage.updateAttendanceRecord(recordToCheck.id, {
                    overriddenByBiometric: true,
                    autoClosedReason: null, // Not auto-closed, just marked as overridden
                  }, {
                    allowManualOverride: true,
                    overrideReason: 'Marking manual record as overridden by biometric (within cutoff, preserving record)',
                    companyId,
                  });
                } catch (e) {
                  console.warn(`  → Failed to mark manual record as overridden: ${e}`);
                }
                
                // Skip creating new biometric record - manual record takes precedence within cutoff
                console.log(`  → Skipping biometric record creation - manual record within cutoff takes precedence`);
                continue;
              }
            } else {
              // Non-manual record exists (biometric or system) - this is a duplicate
              // This should not happen due to deviceLogHash check, but handle gracefully
              console.log(`  → Non-manual record already exists for workDate ${workDateForDedup.toISOString().split('T')[0]} (ID: ${recordToCheck.id}), skipping`);
              continue;
            }
          }
          
          // No existing record for this workDate - proceed to create new biometric record
          
          // ========== IDEMPOTENCY CHECK #3: deviceLogHash before creation (race condition protection) ==========
          // CRITICAL: Final hash check before creation (double-check in case it was created between initial check and now)
          // This ensures idempotency even in concurrent sync scenarios
          const finalHashCheck = await storage.findAttendanceByDeviceLogHash(deviceLogHash, companyId);
          if (finalHashCheck) {
            console.log(`  → SKIP (idempotent): deviceLogHash ${deviceLogHash} already processed in record ${finalHashCheck.id}`);
            continue; // Skip silently - already processed (idempotent)
          }
          
          // ========== IDEMPOTENCY CHECK #4: workDate check before creation (prevent duplicate sessions) ==========
          // CRITICAL: Final workDate check before creation (prevent duplicate sessions for same employee + workDate)
          // This ensures no duplicate attendance records for the same employee on the same workDate
          // Double-check in case another sync created a record between initial check and now
          const finalWorkDateCheck = await storage.findAttendanceByWorkDate(employee.id, companyId, workDateForDedup);
          if (finalWorkDateCheck && finalWorkDateCheck.id) {
            // If it's a manual record, we already handled it above
            // If it's a biometric record, it means another sync created it - skip silently (idempotent)
            const { isManualEntry } = await import('../constants/attendance-constants');
            if (!isManualEntry(finalWorkDateCheck as any)) {
              console.log(`  → SKIP (idempotent): Record already exists for employee ${employee.id} on workDate ${workDateForDedup.toISOString().split('T')[0]} (ID: ${finalWorkDateCheck.id})`);
              continue; // Skip silently - duplicate session prevented (idempotent)
            }
          }
          
          // Create new clock in record
          try {
            // Final validation: ensure companyId is valid before creating record
            if (!companyId || typeof companyId !== 'string' || companyId.trim() === '') {
              throw new Error(`Invalid companyId: ${companyId}`);
            }
            
            console.log(`  → CREATING new clock in record... (companyId: ${companyId})`);
            
            // Shift window already calculated above for manual record check, reuse it
            
            // Validate biometric record before creating
            // CRITICAL: companyId must be explicitly resolved (not undefined)
            if (!companyId || typeof companyId !== 'string' || companyId.trim() === '') {
              throw new Error(`Invalid companyId: ${companyId}. Cannot create attendance record without valid companyId.`);
            }
            
            const { AttendanceSource } = await import('../constants/attendance-constants');
            
            // Construct insert record with only required fields and fully resolved values
            // CRITICAL: companyId must be explicitly typed as string (not optional)
            const resolvedCompanyIdForRecord: string = companyId; // Type assertion: validated above
            // Don't type as InsertAttendanceRecord yet to avoid optional companyId inference
            // CRITICAL: workDate must be derived from company timezone and shift start date
            // workDate is calculated from shiftWindow.workDate which is already in company timezone
            // This ensures:
            // - workDate is based on shift start date (not clock-in calendar date)
            // - For night shifts crossing midnight: workDate stays same even if clock-out is next day
            // - workDate never auto-splits across dates
            // - Manual correction can still change workDate if needed (handled by storage layer)
            
            // FIXED: workDate must be string (YYYY-MM-DD) for InsertAttendanceRecord schema (date() type in Drizzle)
            // Convert Date to string format expected by schema
            // workDate is already normalized to company timezone by shiftWindowService
            const workDateString = shiftWindow.workDate.toISOString().split('T')[0]; // YYYY-MM-DD format
            
            const recordData = {
              employeeId: employee.id,
              clockIn: logTime,
              biometricStatus: 'success' as const, // Explicitly set for biometric records
              source: AttendanceSource.BIOMETRIC, // Explicit source tracking
              deviceId: device.deviceId,
              deviceLogHash: deviceLogHash, // Store hash for future duplicate detection
              companyId: resolvedCompanyIdForRecord, // Explicitly typed as string (required)
              // Set shift window fields for proper overnight shift handling
              shiftStartDatetime: shiftWindow.shiftStartDatetime,
              shiftEndDatetime: shiftWindow.shiftEndDatetime,
              workDate: workDateString, // CRITICAL: Derived from company timezone and shift start date
              // Set default attendance status (will be updated by validation if needed)
              attendanceStatus: 'present' as const,
            };
            
            // Type assert recordData for validation (companyId is required here)
            const validation = await attendanceValidationService.validateBiometricRecord(recordData as InsertAttendanceRecord, {
              checkDuplicates: true,
              allowDefaults: true, // Allow default 'present' status for clock-in only records
            });
            
            if (!validation.valid) {
              throw new Error(`Validation failed: ${validation.errors.join('; ')}`);
            }
            
            // Use validated data - ensure all fields are properly typed
            // CRITICAL: companyId must be explicitly resolved (not undefined)
            if (!companyId || typeof companyId !== 'string' || companyId.trim() === '') {
              throw new Error(`Invalid companyId: ${companyId}. Cannot create attendance record without valid companyId.`);
            }
            
            // Build final record from validated data, ensuring companyId is explicitly set as string
            // Note: InsertAttendanceRecord schema has companyId as optional, but we require it here
            const validatedData = validation.validatedData || {};
            
            // Construct final record: build explicitly to avoid type inference issues
            // Exclude companyId from validatedData spread, then set it explicitly
            const { companyId: _, ...validatedDataWithoutCompanyId } = validatedData as any;
            
            // Use the same resolved companyId from recordData to ensure consistency
            // Build record explicitly field-by-field to avoid type inference issues with spreads
            // CRITICAL: Set companyId explicitly as first property to establish it as required string
            const recordToCreate = {
              // CRITICAL: Set companyId first as required string (not optional)
              companyId: resolvedCompanyIdForRecord,
              // Base record fields (explicitly set to avoid spread type inference)
              employeeId: recordData.employeeId,
              clockIn: recordData.clockIn,
              biometricStatus: recordData.biometricStatus,
              source: recordData.source,
              deviceId: recordData.deviceId,
              deviceLogHash: recordData.deviceLogHash,
              // Shift window fields
              shiftStartDatetime: recordData.shiftStartDatetime,
              shiftEndDatetime: recordData.shiftEndDatetime,
              workDate: recordData.workDate,
              // Attendance status
              attendanceStatus: validatedData.attendanceStatus || recordData.attendanceStatus || 'present',
              // Merge any additional validated data (excluding companyId which is already set above)
              ...(validatedDataWithoutCompanyId.clockOut !== undefined ? { clockOut: validatedDataWithoutCompanyId.clockOut } : {}),
              ...(validatedDataWithoutCompanyId.notes !== undefined ? { notes: validatedDataWithoutCompanyId.notes } : {}),
              ...(validatedDataWithoutCompanyId.auditMetadata !== undefined ? { auditMetadata: validatedDataWithoutCompanyId.auditMetadata } : {}),
            };
            
            // Type assertion: companyId is guaranteed to be string (validated and explicitly set)
            // Use 'as unknown as' to bypass TypeScript's optional inference from schema
            const validatedRecord = recordToCreate as unknown as InsertAttendanceRecord;
            
            // Additional type assertion at call site to ensure companyId is recognized as string
            const newRecord = await storage.createAttendanceRecord(
              validatedRecord as InsertAttendanceRecord & { companyId: string },
              {
                validationResult: validation,
              }
            );
            
            // Initialize state machine state for biometric clock-in
            // Storage layer returns AttendanceRecord, but TypeScript may not infer all fields
            // Use type assertion through unknown for safety as TypeScript suggests
            const { attendanceStateMachineService, TransitionReason } = await import('./attendance-state-machine-service');
            const recordForStateMachine = newRecord as unknown as AttendanceRecord;
            
            await attendanceStateMachineService.initializeState(
              recordForStateMachine,
              TransitionReason.CLOCK_IN,
              { id: "system", role: "system" },
              { biometric: true, deviceId: device.deviceId }
            );
            
            // Emit event for real-time sync
            const { attendanceEventsService } = await import('./attendance-events-service');
            attendanceEventsService.emitCreated(newRecord.id, companyId);
            
            recordsCreated++;
            console.log(`  ✓✓ SUCCESS: Clock IN created! Record ID: ${newRecord.id}, Time: ${logTime.toISOString()}`);
          } catch (createError: any) {
            // Check if error is due to duplicate hash (race condition)
            if (createError.code === 11000 || createError.message?.includes('duplicate')) {
              console.log(`  → Duplicate detected during creation (race condition), skipping`);
            } else {
              recordsFailed++;
              const errorMsg = `Failed to create clock in: ${createError.message}`;
              errors.push(errorMsg);
              console.error(`  ✗ ERROR: ${errorMsg}`);
              console.error(`  Error stack:`, createError.stack);
            }
          }
        } catch (error: any) {
          recordsFailed++;
          const errorMsg = `Error processing log: ${error.message}`;
          errors.push(errorMsg);
          console.error(`✗ ERROR processing log:`, error);
          console.error(`  Error stack:`, error.stack);
        }
      }

      // Update device sync status
      const syncSummary = `Processed: ${recordsProcessed}, Created: ${recordsCreated}, Updated: ${recordsUpdated}, Failed: ${recordsFailed}`;
      console.log(`Sync summary for ${device.deviceName}: ${syncSummary}`);
      if (errors.length > 0) {
        console.warn(`Sync errors (first 5): ${errors.slice(0, 5).join('; ')}`);
      }
      
      await storage.updateBiometricDevice(deviceId, {
        lastSyncAt: new Date(),
        lastSyncStatus: recordsFailed === 0 ? 'success' : 'partial',
        lastSyncError: errors.length > 0 ? errors.slice(0, 10).join('; ') : undefined,
        isOnline: true,
        lastSeenAt: new Date(),
        connectionStatus: 'connected',
      });

      // Create sync log
      await storage.createDeviceSyncLog({
        deviceId,
        syncType: 'attendance',
        status: recordsFailed === 0 ? 'success' : 'partial',
        recordsProcessed,
        recordsCreated,
        recordsUpdated,
        recordsFailed,
        errorMessage: errors.length > 0 ? errors.join('; ') : undefined,
        companyId: companyId, // Multi-tenant: company association
        completedAt: new Date(),
        duration: Date.now() - startTime,
      });

      return {
        success: recordsFailed === 0,
        recordsProcessed,
        recordsCreated,
        recordsUpdated,
        recordsFailed,
        errors,
        duration: Date.now() - startTime,
      };
    } catch (error: any) {
      errors.push(error.message);
      
      // Update device status
      try {
        await storage.updateBiometricDevice(deviceId, {
          lastSyncStatus: 'failed',
          lastSyncError: error.message,
          connectionStatus: 'error',
        });
      } catch (e) {
        // Ignore update errors
      }

      return {
        success: false,
        recordsProcessed,
        recordsCreated,
        recordsUpdated,
        recordsFailed,
        errors,
        duration: Date.now() - startTime,
      };
    }
  }

  /**
   * Check device status (online/offline)
   */
  async checkDeviceStatus(deviceId: number): Promise<{ isOnline: boolean; lastSeenAt?: Date }> {
    try {
      const device = await storage.getBiometricDevice(deviceId);
      if (!device) {
        return { isOnline: false };
      }

      // Quick connection test
      const connectionResult = await this.testConnection(device);
      
      const isOnline = connectionResult.success;
      const lastSeenAt = isOnline ? new Date() : device.lastSeenAt;

      // Update device status
      await storage.updateBiometricDevice(deviceId, {
        isOnline,
        lastSeenAt,
        connectionStatus: isOnline ? 'connected' : 'disconnected',
      });

      return { isOnline, lastSeenAt };
    } catch (error) {
      return { isOnline: false };
    }
  }
}

export const biometricDeviceService = new BiometricDeviceService();

