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
import { devLog, devWarn, devError } from '../utils/dev-log';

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
  async isManualRecordPastCutoff(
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
  async autoCloseManualRecord(
    recordId: number,
    shiftEndTime: Date,
    companyId: string
  ): Promise<void> {
    try {
      const { attendanceValidationService } = await import('./attendance-validation-service');
      // Get record by finding it in all records (getAttendanceRecord doesn't exist)
      const allRecords = await storage.getAllAttendanceRecords(companyId);
      const record = allRecords.find((r: any) => r.id === recordId);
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
      
      devLog(`  → Auto-closed manual record ${recordId} (past cutoff: shiftEnd + gracePeriod)`);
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
   * NEVER THROWS - Returns "UNKNOWN" if IP cannot be resolved
   * 
   * Priority order (EXACT):
   * 1. cf-connecting-ip (if valid and not private/loopback)
   * 2. x-forwarded-for (FIRST IP only, if valid and not private/loopback)
   * 3. req.ip (ONLY if not loopback/private AND no forwarded headers exist)
   * 4. req.connection.remoteAddress (ONLY if not loopback/private AND no forwarded headers exist)
   * 
   * Returns "UNKNOWN" if all resolved IPs are private/loopback or unresolvable
   * 
   * CRITICAL: Never return 127.0.0.1 if forwarded headers (cf-connecting-ip or x-forwarded-for) exist
   * 
   * This ensures we never compare against:
   * - Cloudflare edge IPs (162.158.x.x)
   * - Loopback IPs (127.0.0.1, ::1)
   * - Private IPs (10.x.x.x, 192.168.x.x, etc.)
   */
  static extractClientIP(req: any): string | null {
    try {
      // Check if forwarded headers exist (indicates proxy/Cloudflare)
      const hasForwardedHeaders = !!(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for']);
      const candidates: string[] = [];
      
      // 1. Prefer Cloudflare's cf-connecting-ip header (most reliable for Cloudflare)
      const cfConnectingIP = req.headers['cf-connecting-ip'];
      if (cfConnectingIP) {
        const ip = typeof cfConnectingIP === 'string' ? cfConnectingIP.trim() : String(cfConnectingIP).trim();
        // Trim IPv6 prefix (::ffff:)
        const normalizedIP = ip.replace(/^::ffff:/, '');
        if (normalizedIP && normalizedIP.length > 0 && !this.isInvalidIP(normalizedIP)) {
          return normalizedIP;
        }
        if (normalizedIP && normalizedIP.length > 0) {
          candidates.push(`cf-connecting-ip:${normalizedIP}`);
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
          candidates.push(`x-forwarded-for:${normalizedIP}`);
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
          candidates.push(`req.ip:${normalizedIP}`);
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
          candidates.push(`req.connection.remoteAddress:${normalizedIP}`);
        }
      }
      
      // All IPs were invalid (loopback/private) or unresolvable
      // Return null if IP cannot be resolved - NEVER throw
      // Log warning but do not block operations
      if (candidates.length > 0) {
        console.warn(`[BiometricDeviceService] All resolved IPs were invalid/private. Returning null. Candidates: ${candidates.join(', ')}`);
      } else {
        console.warn(`[BiometricDeviceService] No IP could be resolved from request headers. Returning null.`);
      }
      return null;
    } catch (error: any) {
      // NEVER THROW - return null on any error
      console.warn(`[BiometricDeviceService] Error extracting client IP: ${error.message}. Returning null.`);
      return null;
    }
  }

  /**
   * Normalize IP address for comparison (remove port, handle IPv6 mapped IPv4)
   */
  static normalizeIP(ip: string): string {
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
    const normalizedRequestIp = BiometricDeviceService.normalizeIP(requestSourceIp.trim());

    // Check if request IP is in allowed list
    const isAllowed = allowedIps.some((allowedIp: string) => {
      if (!allowedIp || typeof allowedIp !== 'string') return false;
      const normalizedAllowedIp = BiometricDeviceService.normalizeIP(allowedIp.trim());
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

    const expectedIp = BiometricDeviceService.normalizeIP(device.ipAddress.trim());
    
    // For outgoing connections (server connecting to device), requestSourceIp may not be available
    // In this case, we validate that device.ipAddress is configured (already checked above)
    // The actual connection will use device.ipAddress, so it will match by definition
    // For incoming connections (device pushing to server), requestSourceIp must match device.ipAddress
    if (!requestSourceIp || typeof requestSourceIp !== 'string') {
      // For outgoing connections, we can't validate the source IP, but we've validated device.ipAddress is set
      // This is acceptable for outgoing connections
      return { valid: true };
    }

    const attemptedIp = BiometricDeviceService.normalizeIP(requestSourceIp.trim());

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
   * Test connection to a biometric device (HEALTH check)
   * Logs IP warnings but does not hard-fail - attempts connection regardless
   */
  async testConnection(device: any, requestSourceIp?: string): Promise<DeviceConnectionResult> {
    let zkDevice: any = null;
    
    try {
      // HEALTH CHECK: Log IP warnings but don't block connection attempts
      // IP validation is informational for health checks, not a hard requirement
      if (device.companyId && requestSourceIp && typeof requestSourceIp === 'string' && requestSourceIp.trim() !== '') {
        const companyIpValidation = await this.validateCompanyStaticIP(device.companyId, requestSourceIp);
        if (!companyIpValidation.valid) {
          console.warn(`[BiometricDeviceService] [HEALTH] IP validation warning (non-blocking): ${companyIpValidation.reason}`);
        }
      }

      // HEALTH CHECK: Log IP mismatch warnings but don't block
      if (requestSourceIp && typeof requestSourceIp === 'string' && requestSourceIp.trim() !== '') {
        const ipValidation = this.validateStaticIP(device, requestSourceIp);
        if (!ipValidation.valid) {
          console.warn(`[BiometricDeviceService] [HEALTH] IP mismatch warning (non-blocking): ${ipValidation.reason}`);
        }
      }

      // HEALTH CHECK: Warn if device IP not configured, but still attempt connection
      if (!device.ipAddress || typeof device.ipAddress !== 'string' || device.ipAddress.trim() === '') {
        console.warn(`[BiometricDeviceService] [HEALTH] Device IP address not configured - connection may fail`);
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
      devLog(`Sync summary for ${device.deviceName}: ${syncSummary}`);
      if (errors.length > 0) {
        devWarn(`Sync errors (first 5): ${errors.slice(0, 5).join('; ')}`);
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
   * Delegates to BiometricIngestionService for unified ingestion logic
   */
  async syncAttendanceLogs(deviceId: number, options?: { forceBackfill?: boolean; source?: "manual" | "scheduler" | "device_online"; requestSourceIp?: string | null; reconciliation?: boolean }): Promise<SyncResult> {
    // Delegate to BiometricIngestionService for unified ingestion
    // This ensures all attendance syncs (manual, scheduled, push) route through
    // a single ingestion engine with consistent normalization and processing
    const ingestionService = new BiometricIngestionService();
    return ingestionService.syncAttendanceLogs(deviceId, options);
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

// Vendor adapter interface - maps vendor-specific fields to normalized format
export interface VendorAdapter {
  extractUserId(rawLog: any): string | null;
  extractLogTime(rawLog: any): string | null;
  extractVerifyMode(rawLog: any): number;
  extractUserName(rawLog: any): string | null;
}

// Default ZKTeco adapter (backward compatible)
export const zktecoAdapter: VendorAdapter = {
  extractUserId: (rawLog: any) => {
    return rawLog.UserID ?? rawLog.userId ?? rawLog.user_id ?? rawLog.pin ?? rawLog.biometricUserId ?? rawLog.biometric_id ?? null;
  },
  extractLogTime: (rawLog: any) => {
    return rawLog.LogTime ?? rawLog.logTime ?? rawLog.timestamp ?? rawLog.time ?? null;
  },
  extractVerifyMode: (rawLog: any) => {
    return rawLog.verifyMode ?? rawLog.verify ?? rawLog.VerifyMode ?? 1;
  },
  extractUserName: (rawLog: any) => {
    return rawLog.name ?? rawLog.userName ?? rawLog.Name ?? null;
  },
};

// Normalized attendance log structure
export interface NormalizedAttendanceLog {
  biometricUserId: string;
  logTime: Date;
  verifyMode: number;
  userName: string | null;
  deviceLogHash: string; // Always SHA-256, never device-provided
}

/**
 * Vendor-agnostic punch classification
 * Classifies punches based on system state, not vendor-specific codes
 */
export interface PunchClassification {
  type: 'CLOCK_IN' | 'CLOCK_OUT' | 'IGNORE';
  reason: string;
}

export interface PunchClassificationContext {
  employeeId: number;
  punchTime: Date;
  lastAttendanceForDay?: AttendanceRecord | null;
  companyPolicy: {
    duplicatePunchWindowMinutes?: number;
    maxDailySessions?: number;
    minimumSessionGapMinutes?: number;
  };
}

export function classifyPunch(context: PunchClassificationContext): PunchClassification {
  const { employeeId, punchTime, lastAttendanceForDay, companyPolicy } = context;
  
  // Default policy values
  const duplicatePunchWindow = (companyPolicy.duplicatePunchWindowMinutes || 2) * 60 * 1000; // Convert to ms
  const minimumSessionGap = (companyPolicy.minimumSessionGapMinutes || 30) * 60 * 1000; // 30 minutes default
  
  // If no attendance record exists for today, this is a CLOCK_IN
  if (!lastAttendanceForDay) {
    return { type: 'CLOCK_IN', reason: 'No existing attendance record' };
  }
  
  // If last record is closed, this is a CLOCK_IN
  if (lastAttendanceForDay.clockOut) {
    const lastClockOutTime = new Date(lastAttendanceForDay.clockOut).getTime();
    const timeSinceLastClockOut = punchTime.getTime() - lastClockOutTime;
    
    // Check minimum session gap
    if (timeSinceLastClockOut < minimumSessionGap) {
      return { 
        type: 'IGNORE', 
        reason: `Punch occurs ${Math.round(timeSinceLastClockOut / 60000)} minutes after last clock-out (minimum gap: ${companyPolicy.minimumSessionGapMinutes || 30} minutes)` 
      };
    }
    
    return { type: 'CLOCK_IN', reason: 'Previous session closed' };
  }
  
  // If last record is open, this is a CLOCK_OUT
  const lastClockInTime = new Date(lastAttendanceForDay.clockIn).getTime();
  const timeSinceClockIn = punchTime.getTime() - lastClockInTime;
  
  // Check duplicate punch window (too close to clock-in)
  if (timeSinceClockIn < duplicatePunchWindow) {
    return { 
      type: 'IGNORE', 
      reason: `Punch occurs ${Math.round(timeSinceClockIn / 60000)} minutes after clock-in (duplicate window: ${companyPolicy.duplicatePunchWindowMinutes || 2} minutes)` 
    };
  }
  
  return { type: 'CLOCK_OUT', reason: 'Open session exists' };
}

// PART 2: Backfill loop guard - in-memory mutex to prevent repeated backfills
const activeBackfills = new Set<number>();

// Static utility functions for normalization and ingestion
export class BiometricIngestionService {
  /**
   * Normalize attendance log from any vendor format
   * Always generates SHA-256 deviceLogHash (never accepts device-provided hashes)
   */
  static normalizeAttendanceLog(
    rawLog: any,
    device: { id: number; deviceId: string },
    adapter: VendorAdapter = zktecoAdapter
  ): NormalizedAttendanceLog | null {
    try {
      const biometricUserId = adapter.extractUserId(rawLog);
      const logTimeRaw = adapter.extractLogTime(rawLog);

      if (!biometricUserId || !logTimeRaw) {
        return null; // Invalid log - missing required fields
      }

      // Parse log time
      const logTime = new Date(logTimeRaw);
      if (isNaN(logTime.getTime())) {
        return null; // Invalid log - invalid timestamp
      }

      const verifyMode = adapter.extractVerifyMode(rawLog);
      const userName = adapter.extractUserName(rawLog);

      // ALWAYS generate SHA-256 hash - never accept device-provided hashes
      // Format: deviceId_timestamp_biometricUserId_verifyMode
      const hashInput = `${device.deviceId}_${logTime.getTime()}_${String(biometricUserId)}_${verifyMode}`;
      const deviceLogHash = crypto.createHash('sha256').update(hashInput).digest('hex');

      return {
        biometricUserId: String(biometricUserId),
        logTime,
        verifyMode,
        userName: userName ? String(userName).trim() : null,
        deviceLogHash, // Always SHA-256, never device-provided
      };
    } catch (error: any) {
      console.error('[BiometricIngestionService] Error normalizing attendance log:', error);
      return null; // Return null on error, don't throw
    }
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
    const normalizedRequestIp = BiometricDeviceService.normalizeIP(requestSourceIp.trim());

    // Check if request IP is in allowed list
    const isAllowed = allowedIps.some((allowedIp: string) => {
      if (!allowedIp || typeof allowedIp !== 'string') return false;
      const normalizedAllowedIp = BiometricDeviceService.normalizeIP(allowedIp.trim());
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

    const expectedIp = BiometricDeviceService.normalizeIP(device.ipAddress.trim());
    
    // For outgoing connections (server connecting to device), requestSourceIp may not be available
    // In this case, we validate that device.ipAddress is configured (already checked above)
    // The actual connection will use device.ipAddress, so it will match by definition
    // For incoming connections (device pushing to server), requestSourceIp must match device.ipAddress
    if (!requestSourceIp || typeof requestSourceIp !== 'string') {
      // For outgoing connections, we can't validate the source IP, but we've validated device.ipAddress is set
      // This is acceptable for outgoing connections
      return { valid: true };
    }

    const attemptedIp = BiometricDeviceService.normalizeIP(requestSourceIp.trim());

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
   * Test connection to a biometric device (HEALTH check)
   * Logs IP warnings but does not hard-fail - attempts connection regardless
   */
  async testConnection(device: any, requestSourceIp?: string): Promise<DeviceConnectionResult> {
    let zkDevice: any = null;
    
    try {
      // HEALTH CHECK: Log IP warnings but don't block connection attempts
      // IP validation is informational for health checks, not a hard requirement
      if (device.companyId && requestSourceIp && typeof requestSourceIp === 'string' && requestSourceIp.trim() !== '') {
        const companyIpValidation = await this.validateCompanyStaticIP(device.companyId, requestSourceIp);
        if (!companyIpValidation.valid) {
          console.warn(`[BiometricDeviceService] [HEALTH] IP validation warning (non-blocking): ${companyIpValidation.reason}`);
        }
      }

      // HEALTH CHECK: Log IP mismatch warnings but don't block
      if (requestSourceIp && typeof requestSourceIp === 'string' && requestSourceIp.trim() !== '') {
        const ipValidation = this.validateStaticIP(device, requestSourceIp);
        if (!ipValidation.valid) {
          console.warn(`[BiometricDeviceService] [HEALTH] IP mismatch warning (non-blocking): ${ipValidation.reason}`);
        }
      }

      // HEALTH CHECK: Warn if device IP not configured, but still attempt connection
      if (!device.ipAddress || typeof device.ipAddress !== 'string' || device.ipAddress.trim() === '') {
        console.warn(`[BiometricDeviceService] [HEALTH] Device IP address not configured - connection may fail`);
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
      devLog(`Sync summary for ${device.deviceName}: ${syncSummary}`);
      if (errors.length > 0) {
        devWarn(`Sync errors (first 5): ${errors.slice(0, 5).join('; ')}`);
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
  async syncAttendanceLogs(deviceId: number, options?: { forceBackfill?: boolean; source?: "manual" | "scheduler" | "device_online"; requestSourceIp?: string | null; reconciliation?: boolean }): Promise<SyncResult> {
    // CONTRACT: Normalize options with defaults, ignore unknown keys
    const {
      forceBackfill = false,
      source = "manual",
      requestSourceIp = null,
      reconciliation = false
    } = options ?? {};
    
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

      // FIX 2: DEVICE CONNECTION MUTEX - Check if device is already syncing
      if ((device as any).isSyncing === true) {
        console.log(`[BiometricIngestionService] Sync skipped: device ${device.deviceName} (ID: ${deviceId}) already syncing`);
        return {
          success: true,
          recordsProcessed: 0,
          recordsCreated: 0,
          recordsUpdated: 0,
          recordsFailed: 0,
          errors: [],
          duration: Date.now() - startTime,
        };
      }

      // Set syncing flag before connecting
      const mongoose = await import("mongoose");
      const BiometricDeviceModel = mongoose.model('BiometricDevice');
      await BiometricDeviceModel.findOneAndUpdate(
        { id: deviceId },
        { $set: { isSyncing: true } }
      ).catch((err: unknown) => {
        console.warn(`[BiometricIngestionService] Failed to set isSyncing flag:`, err);
      });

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

      // ========== AUTO-REPAIR BEFORE SYNC ==========
      // TASK 1: Guard with DEV_FLAGS
      // Run auto-repair to fix historical inconsistencies before syncing new data
      try {
        const { DEV_FLAGS } = await import('../config/dev-flags');
        if (DEV_FLAGS.ENABLE_AUTO_REPAIR) {
          const { attendanceAutoRepairService } = await import('./attendance-auto-repair');
          const repairResult = await attendanceAutoRepairService.repairCompanyAttendance(companyId, deviceId);
          if (repairResult.repairsApplied > 0) {
            devLog(`[BiometricIngestionService] Auto-repair applied ${repairResult.repairsApplied} repairs before sync`);
          }
          if (repairResult.errors.length > 0) {
            errors.push(...repairResult.errors.map(e => `Auto-repair: ${e}`));
          }
        }
      } catch (repairError: any) {
        devWarn(`[BiometricIngestionService] Auto-repair failed (non-fatal): ${repairError.message}`);
        // Don't fail sync if auto-repair fails
      }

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

      // All source values (manual, scheduler, device_online) are server-initiated and trusted
      // requestSourceIp is available but unused (kept for contract compatibility)

      // Connect to device with retry logic
      console.log(`Connecting to device ${device.deviceName} at ${device.ipAddress}:${device.port}`);
      
      let zkDevice: any = null;
      // FIX 4: RETRY LIMIT HARD STOP - Max 4 connection attempts (0, 1, 2, 3)
      const maxConnectionAttempts = 4;
      const retryCount = Math.min(device.retryCount || 3, maxConnectionAttempts - 1); // Ensure max 4 attempts total
      const retryDelay = device.retryDelay || 1000;
      let lastConnectError: any = null;
      
      // Retry connection with exponential backoff
      for (let attempt = 0; attempt <= retryCount && attempt < maxConnectionAttempts; attempt++) {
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
            // FIX 4: RETRY LIMIT HARD STOP - Final attempt failed
            console.error(`Failed to connect to device ${device.deviceName} at ${device.ipAddress}:${device.port} after max retries (${attempt + 1} attempts)`);
            console.error(`Final connection error: ${errorMsg}`);
            
            // Update device status to reflect connection failure
            try {
              await storage.updateBiometricDevice(deviceId, {
                isOnline: false,
                connectionStatus: 'disconnected',
                lastSyncStatus: 'failed',
                lastSyncError: `Connection failed after max retries (${attempt + 1} attempts): ${errorMsg}`,
              });
            } catch (e) {
              // Ignore update errors
            }
            
            // Return failure result instead of throwing - DO NOT re-trigger backfill
            return {
              success: false,
              recordsProcessed: 0,
              recordsCreated: 0,
              recordsUpdated: 0,
              recordsFailed: 0,
              errors: [`Failed to connect to device after max retries (${attempt + 1} attempts): ${errorMsg}`],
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

      // ========== BACKFILL LOGIC ==========
      // Determine backfill window:
      // PART 1: Forced Historical Backfill - Super Admin can force backfill to ignore lastSyncAt
      // - If forceBackfill=true → FULL BACKFILL (from epoch), ignore lastSyncAt
      // - If never synced → FULL BACKFILL (from epoch)
      // - If device was offline and now online → BACKFILL from lastSuccessfulSyncAt
      // - Otherwise → incremental sync from lastSyncAt
      const wasOffline = device.isOnline === false;
      const isNowOnline = true; // We just connected successfully
      const shouldBackfill = forceBackfill || !device.lastSyncAt || (wasOffline && isNowOnline);
      
      // PART 2: Backfill loop guard - prevent repeated backfills
      if (shouldBackfill && activeBackfills.has(deviceId)) {
        devLog(`[BiometricIngestionService] Backfill skipped: device ${device.deviceName} (ID: ${deviceId}) already has active backfill`);
        return {
          success: true,
          recordsProcessed: 0,
          recordsCreated: 0,
          recordsUpdated: 0,
          recordsFailed: 0,
          errors: ['Backfill already in progress'],
          duration: Date.now() - startTime,
        };
      }
      
      // Mark backfill as active
      if (shouldBackfill) {
        activeBackfills.add(deviceId);
      }
      
      let lastSyncTime: Date;
      if (shouldBackfill) {
        // Full backfill: fetch all logs
        lastSyncTime = new Date(0); // From epoch
        if (forceBackfill) {
          devLog(`[BiometricIngestionService] FORCED BACKFILL: Super Admin requested full backfill, ignoring lastSyncAt`);
        } else {
          devLog(`[BiometricIngestionService] Backfill mode: fetching all logs from device (device was offline or never synced)`);
        }
      } else {
        // Incremental sync: fetch logs since last sync
        lastSyncTime = device.lastSyncAt 
          ? new Date(new Date(device.lastSyncAt).getTime() - 60000) // 1 minute before last sync
          : new Date(0);
        devLog(`[BiometricIngestionService] Incremental sync: fetching logs after ${lastSyncTime.toISOString()}`);
      }
      
      devLog(`Last sync time (UTC): ${lastSyncTime.toISOString()}, filtering logs after this time`);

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
      
      devLog(`Processing ${deviceLogs.length} new logs in strict chronological order (oldest first)`);

      // Get all employees for matching (filtered by company)
      // Always use the device's companyId (already validated above)
      const employees = await storage.getEmployees(companyId);
      
      // Log employee biometric IDs for debugging (verbose only)
      const employeesWithBiometricId = employees.filter(emp => emp.biometricId);
      devLog(`Found ${employees.length} employees for company ${companyId}, ${employeesWithBiometricId.length} have biometricId set`);
      if (employeesWithBiometricId.length > 0 && process.env.DEBUG_VERBOSE === "true") {
        devLog(`Employee biometricIds: ${employeesWithBiometricId.map(e => `${e.firstName} ${e.lastName}=${e.biometricId}`).join(', ')}`);
      }

      // CRITICAL FIX: Track workDates for finalization after record creation
      const workDatesToFinalize = new Set<string>(); // Set of workDate strings (YYYY-MM-DD)
      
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
          devLog(`\n[${recordsProcessed}] Processing log: deviceTime=${deviceLogTime}, companyTZ=${companyTimezone}, UTC=${logTime.toISOString()}, biometricId=${biometricUserId}, hash=${deviceLogHash}`);
          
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
            
            devLog(`  → IGNORED: Log has no biometricId, skipping attendance creation`);
            continue; // Skip logs without biometricId
          }
          
          // ========== IDEMPOTENCY CHECK #1: deviceLogHash (globally unique per company) ==========
          // CRITICAL: Check if this exact log has already been processed BEFORE any database operations
          // TENANT-SAFE: Use direct MongoDB query with companyId + deviceLogHash for idempotency
          // This uses the unique index { deviceLogHash: 1, companyId: 1 } for fast, tenant-safe lookup
          // If hash exists, skip silently (idempotent behavior)
          const existingRecordByHash = await storage.findAttendanceByDeviceLogHash(deviceLogHash, companyId);
          
          if (existingRecordByHash) {
            devLog(`  → SKIP (idempotent): deviceLogHash ${deviceLogHash} already processed in record ${existingRecordByHash.id}`);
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
              devWarn(`  ⚠ Failed to create unmapped log entry: ${e}`);
            }
            
            recordsFailed++;
            const errorMsg = `[UNMAPPED] Employee not found for biometricId=${biometricUserId}, name=${deviceUserName || '(empty)'}, companyId=${companyId}. Logged to DeviceUnmappedLog.`;
            errors.push(errorMsg);
            devWarn(`  ⚠ ${errorMsg}`);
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
            devError(`  ✗ ${errorMsg}`);
            continue; // Do NOT attempt attendance creation
          }
          
          devLog(`  → [VALID] Matched employee: ${employee.firstName} ${employee.lastName} (ID: ${employee.id}, companyId: ${employee.companyId})`);
          
          // Use the validated companyId (device's companyId, which matches employee's companyId)
          const recordCompanyId = companyId;
          
          // Update employee biometricId if needed
          if (!employee.biometricId && biometricUserId) {
            try {
              await storage.updateEmployee(employee.id, {
                biometricId: biometricUserId,
              });
              employee.biometricId = biometricUserId;
              devLog(`  → Updated employee biometricId to ${biometricUserId}`);
            } catch (e) {
              // Ignore
            }
          }
          
          // ========== EDGE-CASE HARDENING: Multiple open sessions ==========
          // Check for multiple open sessions for same employee/day
          const allActiveSessions = await storage.getActiveAttendances(companyId);
          const employeeActiveSessions = allActiveSessions.filter((s: any) => s.employeeId === employee.id);
          
          if (employeeActiveSessions.length > 1) {
            // Multiple open sessions detected - keep earliest, close others
            devLog(`  → [EDGE-CASE] Multiple open sessions (${employeeActiveSessions.length}) detected for employee ${employee.id}`);
            employeeActiveSessions.sort((a: any, b: any) => 
              new Date(a.clockIn).getTime() - new Date(b.clockIn).getTime()
            );
            const keepSession = employeeActiveSessions[0];
            const closeSessions = employeeActiveSessions.slice(1);
            
            // Get company settings for auto-close
            const companySettings = await storage.getCompanySettings(companyId);
            const shiftEndTime = companySettings?.defaultShiftEndTime || '17:00';
            const [hours, minutes] = shiftEndTime.split(':').map(Number);
            
            for (const sessionToClose of closeSessions) {
              try {
                // Check if payroll locked
                if ((sessionToClose as any).payrollLocked === true) {
                  devLog(`  → Skipping payroll-locked session ${sessionToClose.id}`);
                  continue;
                }
                
                // Auto-close using shift end time or current time (whichever is earlier)
                const clockInDate = new Date(sessionToClose.clockIn);
                const autoCloseTime = new Date(clockInDate);
                autoCloseTime.setHours(hours, minutes, 0, 0);
                const closeTime = autoCloseTime < logTime ? autoCloseTime : logTime;
                
                // FIX: Enforce strict write-once behavior for biometric records
                if (sessionToClose.source === 'biometric') {
                  // Create override record instead of updating biometric record
                  const overrideData: Partial<AttendanceRecord> = {
                    clockOut: closeTime,
                    attendanceStatus: sessionToClose.attendanceStatus || 'present',
                  };
                  
                  await storage.createOverrideRecord(
                    sessionToClose.id,
                    overrideData,
                    'BIOMETRIC_CLOCK_OUT',
                    { id: 'system', role: 'system' },
                    companyId
                  );
                  devLog(`  → [EDGE-CASE] Auto-closed duplicate biometric session ${sessionToClose.id} via override, kept earliest (ID: ${keepSession.id})`);
                } else {
                  // Non-biometric record - can be updated normally
                  await storage.updateAttendanceRecord(sessionToClose.id, {
                    clockOut: closeTime,
                    source: sessionToClose.source || 'manual',
                    ...({ meta: { autoClosed: true, autoCloseReason: 'Multiple open sessions - kept earliest' } } as any),
                  }, {
                    allowManualOverride: false,
                    companyId,
                  });
                  devLog(`  → [EDGE-CASE] Auto-closed duplicate session ${sessionToClose.id}, kept earliest (ID: ${keepSession.id})`);
                }
              } catch (e: any) {
                devWarn(`  → Failed to auto-close duplicate session ${sessionToClose.id}: ${e.message}`);
              }
            }
          }
          
          // ========== VENDOR-AGNOSTIC PUNCH CLASSIFICATION ==========
          // Get company settings for policy values
          const companySettings = await storage.getCompanySettings(companyId);
          const duplicatePunchWindow = companySettings?.duplicatePunchWindowMinutes || 2;
          
          // Get last attendance record for this employee (for classification)
          const allEmployeeRecords = await storage.getAllAttendanceRecords(companyId);
          const employeeRecords = allEmployeeRecords.filter((r: any) => r.employeeId === employee.id);
          const lastAttendanceForDay = employeeRecords
            .filter((r: any) => {
              const recordDate = r.workDate ? new Date(r.workDate).toISOString().split('T')[0] : 
                               new Date(r.clockIn).toISOString().split('T')[0];
              const punchDate = logTime.toISOString().split('T')[0];
              return recordDate === punchDate;
            })
            .sort((a: any, b: any) => new Date(b.clockIn).getTime() - new Date(a.clockIn).getTime())[0];
          
          // Classify punch using vendor-agnostic logic
          const classification = classifyPunch({
            employeeId: employee.id,
            punchTime: logTime,
            lastAttendanceForDay: lastAttendanceForDay || null,
            companyPolicy: {
              duplicatePunchWindowMinutes: duplicatePunchWindow,
              minimumSessionGapMinutes: 30, // Default 30 minutes
            },
          });
          
          // Handle IGNORE classification
          if (classification.type === 'IGNORE') {
            devLog(`  → [CLASSIFICATION] ${classification.reason}`);
            recordsFailed++;
            errors.push(`Punch ignored: ${classification.reason}`);
            continue;
          }
          
          // CRITICAL: Always query database directly for active session (most up-to-date)
          // Use companyId to ensure we only get sessions for this company
          const activeSession = await storage.getActiveAttendance(employee.id, companyId);
          
          // ========== EDGE-CASE: Cross-day sessions ==========
          if (activeSession) {
            const clockInDate = new Date(activeSession.clockIn);
            const clockInDay = clockInDate.toISOString().split('T')[0];
            const punchDay = logTime.toISOString().split('T')[0];
            
            // If clockIn is on Day N and punch is on Day N+1, close Day N at 23:59:59
            if (clockInDay !== punchDay) {
              devLog(`  → [EDGE-CASE] Cross-day session detected: clockIn=${clockInDay}, punch=${punchDay}`);
              
              // Close Day N at 23:59:59 company timezone
              const dayEndTime = new Date(clockInDate);
              dayEndTime.setHours(23, 59, 59, 999);
              
              try {
                if ((activeSession as any).payrollLocked !== true) {
                  // FIX: Enforce strict write-once behavior for biometric records
                  if (activeSession.source === 'biometric') {
                    // Create override record instead of updating biometric record
                    const overrideData: Partial<AttendanceRecord> = {
                      clockOut: dayEndTime,
                      attendanceStatus: activeSession.attendanceStatus || 'present',
                    };
                    
                    const overrideRecord = await storage.createOverrideRecord(
                      activeSession.id,
                      overrideData,
                      'BIOMETRIC_CLOCK_OUT',
                      { id: 'system', role: 'system' },
                      companyId
                    );
                    devLog(`  → [EDGE-CASE] Closed cross-day biometric session ${activeSession.id} via override at ${dayEndTime.toISOString()}`);
                    
                    // Emit event (use override record ID)
                    const { attendanceEventsService } = await import('./attendance-events-service');
                    attendanceEventsService.emitUpdated(overrideRecord.id, companyId);
                    recordsUpdated++;
                  } else {
                    // Non-biometric record - can be updated normally
                    await storage.updateAttendanceRecord(activeSession.id, {
                      clockOut: dayEndTime,
                      source: activeSession.source || 'manual',
                      ...({ meta: { autoClosed: true, autoCloseReason: 'Cross-day session - closed at day end' } } as any),
                    }, {
                      allowManualOverride: false,
                      companyId,
                    });
                    devLog(`  → [EDGE-CASE] Closed cross-day session ${activeSession.id} at ${dayEndTime.toISOString()}`);
                    
                    // Emit event
                    const { attendanceEventsService } = await import('./attendance-events-service');
                    attendanceEventsService.emitUpdated(activeSession.id, companyId);
                    recordsUpdated++;
                  }
                }
              } catch (e: any) {
                devWarn(`  → Failed to close cross-day session: ${e.message}`);
              }
              
              // Continue to create new session for Day N+1 below
            } else {
              // Same day - proceed with normal clock-out logic
              const clockInTime = new Date(activeSession.clockIn).getTime();
              const logTimeMs = logTime.getTime();
              
              // Check if record is already closed (shouldn't happen, but safety check)
              if (activeSession.clockOut) {
                devLog(`  → Active session ${activeSession.id} already has clockOut, skipping`);
                continue;
              }
              
              devLog(`  → [CLASSIFICATION] ${classification.type}: ${classification.reason}`);
              devLog(`  → Active session found: ID=${activeSession.id}, ClockIn=${activeSession.clockIn.toISOString()}, closing with punch at ${logTime.toISOString()}`);
            
            // ========== IDEMPOTENCY CHECK: deviceLogHash before update ==========
            // CRITICAL: Check hash again before update (race condition protection)
            // If hash already exists in another record, skip silently (idempotent)
            const existingHashRecord = await storage.findAttendanceByDeviceLogHash(deviceLogHash, companyId);
            if (existingHashRecord && existingHashRecord.id !== activeSession.id) {
              devLog(`  → SKIP (idempotent): deviceLogHash ${deviceLogHash} already processed in record ${existingHashRecord.id}`);
              continue; // Skip silently - already processed (idempotent)
            }
            
            // If hash exists in the same record, check if clock-out is already set
            // This handles the case where the same log was processed twice (idempotent)
            if ((activeSession as any).deviceLogHash === deviceLogHash && activeSession.clockOut) {
              devLog(`  → SKIP (idempotent): deviceLogHash ${deviceLogHash} already processed for this record (clock-out already set)`);
              continue; // Skip silently - already processed (idempotent)
            }
            
            try {
              devLog(`  → UPDATING clock out for record ${activeSession.id}...`);
              
              // CRITICAL: Check if record is locked for payroll
              // When payrollLocked=true, no biometric updates are allowed
              if ((activeSession as any).payrollLocked === true) {
                devLog(`  → SKIPPING: Active session ${activeSession.id} is locked for payroll. Biometric sync cannot update locked records.`);
                continue; // Skip this log - payroll lock takes precedence
              }
              
              // CRITICAL: Check if manual entry is past cutoff (shiftEnd + gracePeriod)
              // Get employee's shift for shift window calculation
              let employeeShift: { id: number; name: string; description: string | null; createdAt: Date; startTime: string; endTime: string; daysOfWeek: string[]; clockInLateMargin: number | null; clockOutEarlyMargin: number | null; } | null = null;
              if (employee.shiftId !== null && employee.shiftId !== undefined) {
                const fetchedShift = await storage.getShift(employee.shiftId);
                if (fetchedShift) {
                  employeeShift = {
                    ...fetchedShift,
                    description: fetchedShift.description ?? null,
                    clockInLateMargin: fetchedShift.clockInLateMargin ?? null,
                    clockOutEarlyMargin: fetchedShift.clockOutEarlyMargin ?? null,
                  };
                }
              }
              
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
                const isPastCutoff = await biometricDeviceService.isManualRecordPastCutoff(
                  activeSession,
                  logTime,
                  manualShiftWindow,
                  employeeShift
                );
                
                if (isPastCutoff) {
                  // Manual record is past cutoff - auto-close it and proceed with biometric update
                  devLog(`  → Manual record ${activeSession.id} is past cutoff (shiftEnd + gracePeriod), auto-closing...`);
                  await biometricDeviceService.autoCloseManualRecord(
                    activeSession.id,
                    manualShiftWindow.shiftEndDatetime,
                    companyId
                  );
                  // Continue to process biometric clock-out below
                } else {
                  // Manual entry is still within cutoff
                  if (reconciliation) {
                    // RECONCILIATION MODE: Skip manual entry silently
                    devLog(`  → [RECONCILIATION] Skipping manual entry ${activeSession.id} (within cutoff) - silent skip in reconciliation mode`);
                    continue; // Skip silently, do NOT mark as failed
                  } else {
                    // Normal mode: Manual entry takes precedence
                    console.log(`  → SKIPPING: Active session ${activeSession.id} is a manual entry (within cutoff). Manual entry takes precedence.`);
                    continue; // Skip this log - manual entry takes precedence
                  }
                }
              }
              
              // CRITICAL: For cross-day/night shifts, workDate must remain unchanged
              // workDate is derived from clock-in time and shift start, NOT from clock-out time
              // Even if clock-out occurs on the next calendar day, workDate stays the same
              // This ensures attendance is never auto-split across dates
              
              // FIX: Enforce strict write-once behavior for biometric records
              // If activeSession is biometric, create override record instead of updating
              const isBiometricRecord = activeSession.source === 'biometric';
              
              if (isBiometricRecord) {
                // Use validation service to determine attendance status for biometric records
                const normalizedBiometricStatus: string | undefined = activeSession.biometricStatus || undefined;
                const statusValidation = await attendanceValidationService.validateAttendanceStatus({
                  clockIn: activeSession.clockIn,
                  clockOut: logTime,
                  biometricStatus: normalizedBiometricStatus,
                }, { allowDefaults: true });
                
                // Create override record instead of updating biometric record
                const overrideData: Partial<AttendanceRecord> = {
                  clockOut: logTime,
                  attendanceStatus: statusValidation.validatedData?.attendanceStatus || 'present',
                };
                
                const overrideRecord = await storage.createOverrideRecord(
                  activeSession.id,
                  overrideData,
                  'BIOMETRIC_CLOCK_OUT',
                  { id: 'system', role: 'system' },
                  companyId
                );
                
                // Determine new state and transition if needed (clock-out should transition to PRESENT)
                const { attendanceStateMachineService, TransitionReason, AttendanceState } = await import('./attendance-state-machine-service');
                const normalizedRecord: Partial<AttendanceRecord> = {
                  ...overrideRecord,
                  biometricStatus: (overrideRecord as any).biometricStatus ?? undefined,
                };
                const newState = await attendanceStateMachineService.determineState(normalizedRecord);
                const currentState = (overrideRecord as any).stateMachineState || AttendanceState.INCOMPLETE;
                
                // If state changed, transition it (use override record ID)
                if (newState !== currentState) {
                  await attendanceStateMachineService.transitionState(
                    overrideRecord.id,
                    newState,
                    TransitionReason.CLOCK_OUT,
                    { id: "system", role: "system" },
                    { biometric: true, deviceId: device.deviceId },
                    companyId
                  );
                }
                
                // Emit event for real-time sync (use override record ID)
                const { attendanceEventsService } = await import('./attendance-events-service');
                attendanceEventsService.emitUpdated(overrideRecord.id, companyId);
                
                // CRITICAL FIX: Track workDate for finalization (override records also need finalization)
                const overrideWorkDate = (overrideRecord as any).workDate || (activeSession as any).workDate;
                if (overrideWorkDate) {
                  // Convert workDate to string format (YYYY-MM-DD) if it's a Date object
                  const workDateStr = overrideWorkDate instanceof Date 
                    ? overrideWorkDate.toISOString().split('T')[0]
                    : typeof overrideWorkDate === 'string'
                    ? overrideWorkDate
                    : new Date(overrideWorkDate).toISOString().split('T')[0];
                  workDatesToFinalize.add(workDateStr);
                }
                
                recordsUpdated++;
                const hoursWorked = timeDiff / (1000 * 60 * 60);
                console.log(`  ✓✓✓ SUCCESS: Clock OUT override created! Original record ${activeSession.id}, Override record ${overrideRecord.id}: ${hoursWorked.toFixed(2)} hours worked`);
              } else {
                // Non-biometric record (manual/system) - can be updated normally
                // Only set attendanceStatus if it's a biometric entry (not manual)
                // CRITICAL: deviceLogHash is IMMUTABLE after initial insert - NEVER include in UPDATE
                // deviceLogHash is set only on CREATE (clock-in), never on UPDATE (clock-out)
                const updateData: any = {
                  clockOut: logTime,
                  // deviceLogHash is EXCLUDED - it's immutable after initial insert
                  source: activeSession.source || 'manual', // Preserve original source
                  // CRITICAL: DO NOT include workDate in update - it must remain unchanged
                  // workDate is immutable and should never be recalculated on clock-out update
                  // workDate is always based on the original clock-in time and shift start date
                };
                
                // Use validation service to determine attendance status
                const normalizedBiometricStatus: string | undefined = activeSession.biometricStatus || undefined;
                const statusValidation = await attendanceValidationService.validateAttendanceStatus({
                  clockIn: activeSession.clockIn,
                  clockOut: logTime,
                  biometricStatus: normalizedBiometricStatus,
                }, { allowDefaults: true });
                
                // Use validation service result - do not calculate status here
                if (statusValidation.validatedData?.attendanceStatus) {
                  updateData.attendanceStatus = statusValidation.validatedData.attendanceStatus;
                } else {
                  updateData.attendanceStatus = "present";
                }
                
                // TENANT-SAFE: Include companyId for tenant isolation
                // CRITICAL: workDate is NOT included in updateData - it remains unchanged from clock-in
                const updateResult = await storage.updateAttendanceRecord(activeSession.id, updateData, {
                  allowManualOverride: false, // Never allow biometric to override manual
                  companyId, // TENANT-SAFE: Always provide companyId
                });
                
                // Determine new state and transition if needed (clock-out should transition to PRESENT)
                const { attendanceStateMachineService, TransitionReason, AttendanceState } = await import('./attendance-state-machine-service');
                const normalizedRecord: Partial<AttendanceRecord> = {
                  ...updateResult,
                  biometricStatus: (updateResult as any).biometricStatus ?? undefined,
                };
                const newState = await attendanceStateMachineService.determineState(normalizedRecord);
                const currentState = (updateResult as any).stateMachineState || AttendanceState.INCOMPLETE;
                
                // If state changed, transition it
                if (newState !== currentState) {
                  await attendanceStateMachineService.transitionState(
                    activeSession.id,
                    newState,
                    TransitionReason.CLOCK_OUT,
                    { id: "system", role: "system" },
                    { biometric: true, deviceId: device.deviceId },
                    companyId
                  );
                }
                
                // Emit event for real-time sync
                const { attendanceEventsService } = await import('./attendance-events-service');
                attendanceEventsService.emitUpdated(activeSession.id, companyId);
                
                // CRITICAL FIX: Track workDate for finalization
                const updatedWorkDate = (updateResult as any).workDate || (activeSession as any).workDate;
                if (updatedWorkDate) {
                  // Convert workDate to string format (YYYY-MM-DD) if it's a Date object
                  const workDateStr = updatedWorkDate instanceof Date 
                    ? updatedWorkDate.toISOString().split('T')[0]
                    : typeof updatedWorkDate === 'string'
                    ? updatedWorkDate
                    : new Date(updatedWorkDate).toISOString().split('T')[0];
                  workDatesToFinalize.add(workDateStr);
                }
                
                recordsUpdated++;
                const hoursWorked = timeDiff / (1000 * 60 * 60);
                console.log(`  ✓✓✓ SUCCESS: Clock OUT updated! Record ${activeSession.id}: ${hoursWorked.toFixed(2)} hours worked`);
              }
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
            }
          } else {
            // NO ACTIVE SESSION: Verify classification allows CLOCK_IN
            if (classification.type !== 'CLOCK_IN') {
              console.log(`  → [CLASSIFICATION] Expected CLOCK_IN but got ${classification.type}: ${classification.reason}`);
              recordsFailed++;
              errors.push(`Punch classification mismatch: ${classification.reason}`);
              continue;
            }
            
            console.log(`  → [CLASSIFICATION] ${classification.type}: ${classification.reason}`);
            console.log(`  → No active session found - creating new clock-in record`);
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
              const isPastCutoff = await biometricDeviceService.isManualRecordPastCutoff(
                recordToCheck,
                logTime, // Current biometric log time
                manualShiftWindow,
                employeeShift
              );
              
              if (isPastCutoff) {
                // Manual record is past cutoff - auto-close it and mark as overridden
                devLog(`  → Manual record ${recordToCheck.id} is past cutoff (shiftEnd + gracePeriod), auto-closing and marking as overridden`);
                
                await biometricDeviceService.autoCloseManualRecord(
                  recordToCheck.id,
                  manualShiftWindow.shiftEndDatetime,
                  companyId
                );
                
                // Delete the auto-closed manual record to allow biometric record creation
                // The unique index enforces one record per workDate, so we must delete before creating
                await storage.deleteAttendanceRecord(recordToCheck.id);
                devLog(`  → Deleted auto-closed manual record ${recordToCheck.id} to allow biometric record creation`);
                
                // Continue to create biometric record below (don't skip)
                // The record will be created with the biometric data
              } else {
                // Manual record is still within cutoff
                if (reconciliation) {
                  // RECONCILIATION MODE: Skip manual record silently
                  devLog(`  → [RECONCILIATION] Skipping manual record ${recordToCheck.id} (within cutoff) - silent skip in reconciliation mode`);
                  continue; // Skip silently, do NOT mark as failed
                } else {
                  // Normal mode: Manual record takes precedence
                  // Mark it as overridden but don't delete (biometric is source of truth after cutoff)
                  devLog(`  → Manual record ${recordToCheck.id} exists but is within cutoff. Marking as overridden but preserving.`);
                  
                  try {
                    await storage.updateAttendanceRecord(recordToCheck.id, {
                      ...({ overriddenByBiometric: true } as any),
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
          
          // RECONCILIATION MODE: Handle overlapping active sessions
          // Before creating new clock-in, check for active session that would cause overlap
          if (reconciliation) {
            const activeSession = await storage.getActiveAttendance(employee.id, companyId);
            if (activeSession && !activeSession.clockOut) {
              // RECONCILIATION: Auto-close overlapping session at newClockInTime - 1 minute
              const autoCloseTime = new Date(logTime.getTime() - 60000); // 1 minute before new clock-in
              
              devLog(`  → [RECONCILIATION] Auto-closing overlapping session ${activeSession.id} at ${autoCloseTime.toISOString()} to allow new clock-in`);
              
              try {
                // Check if payroll locked
                if ((activeSession as any).payrollLocked === true) {
                  devLog(`  → [RECONCILIATION] Skipping payroll-locked session ${activeSession.id}`);
                } else {
                  // Auto-close the overlapping session
                  if (activeSession.source === 'biometric') {
                    // Create override record for biometric session
                    const overrideData: Partial<AttendanceRecord> = {
                      clockOut: autoCloseTime,
                      attendanceStatus: activeSession.attendanceStatus || 'present',
                    };
                    
                    const overrideRecord = await storage.createOverrideRecord(
                      activeSession.id,
                      overrideData,
                      'INITIAL_BIOMETRIC_RECONCILIATION',
                      { id: 'system', role: 'system' },
                      companyId
                    );
                    
                    // AUDIT: Log reconciliation action
                    devLog(`  → [RECONCILIATION] Auto-closed session ${activeSession.id} via override ${overrideRecord.id} - employeeId: ${employee.id}, originalSessionId: ${activeSession.id}, autoClosedTime: ${autoCloseTime.toISOString()}, reason: INITIAL_BIOMETRIC_RECONCILIATION`);
                    
                    // Emit event
                    const { attendanceEventsService } = await import('./attendance-events-service');
                    attendanceEventsService.emitUpdated(overrideRecord.id, companyId);
                    recordsUpdated++;
                  } else {
                    // Non-biometric record - can be updated normally
                    await storage.updateAttendanceRecord(activeSession.id, {
                      clockOut: autoCloseTime,
                      source: activeSession.source || 'manual',
                      ...({ meta: { autoClosed: true, autoCloseReason: 'INITIAL_BIOMETRIC_RECONCILIATION' } } as any),
                    }, {
                      allowManualOverride: false,
                      companyId,
                    });
                    
                    // AUDIT: Log reconciliation action
                    devLog(`  → [RECONCILIATION] Auto-closed session ${activeSession.id} - employeeId: ${employee.id}, originalSessionId: ${activeSession.id}, autoClosedTime: ${autoCloseTime.toISOString()}, reason: INITIAL_BIOMETRIC_RECONCILIATION`);
                    
                    // Emit event
                    const { attendanceEventsService } = await import('./attendance-events-service');
                    attendanceEventsService.emitUpdated(activeSession.id, companyId);
                    recordsUpdated++;
                  }
                }
              } catch (reconcileError: any) {
                devWarn(`  → [RECONCILIATION] Failed to auto-close overlapping session ${activeSession.id}: ${reconcileError.message}`);
                // Continue with new record creation - reconciliation is best-effort
              }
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
            let newRecord: AttendanceRecord;
            try {
              newRecord = await storage.createAttendanceRecord(
                validatedRecord as InsertAttendanceRecord & { companyId: string },
                {
                  validationResult: validation,
                }
              );
            } catch (createError: any) {
              // RECONCILIATION MODE: Handle overlap violations by auto-closing conflicting session
              if (reconciliation && (createError.message?.includes('overlap') || createError.message?.includes('Overlapping session'))) {
                devLog(`  → [RECONCILIATION] Overlap violation detected, attempting to resolve...`);
                
                // Get active session and auto-close it
                const conflictingSession = await storage.getActiveAttendance(employee.id, companyId);
                if (conflictingSession && !conflictingSession.clockOut) {
                  const autoCloseTime = new Date(logTime.getTime() - 60000); // 1 minute before new clock-in
                  
                  try {
                    if (conflictingSession.source === 'biometric') {
                      const overrideData: Partial<AttendanceRecord> = {
                        clockOut: autoCloseTime,
                        attendanceStatus: conflictingSession.attendanceStatus || 'present',
                      };
                      
                      const overrideRecord = await storage.createOverrideRecord(
                        conflictingSession.id,
                        overrideData,
                        'INITIAL_BIOMETRIC_RECONCILIATION',
                        { id: 'system', role: 'system' },
                        companyId
                      );
                      
                      devLog(`  → [RECONCILIATION] Auto-closed conflicting session ${conflictingSession.id} via override ${overrideRecord.id} - employeeId: ${employee.id}, originalSessionId: ${conflictingSession.id}, autoClosedTime: ${autoCloseTime.toISOString()}, reason: INITIAL_BIOMETRIC_RECONCILIATION`);
                      
                      const { attendanceEventsService } = await import('./attendance-events-service');
                      attendanceEventsService.emitUpdated(overrideRecord.id, companyId);
                      recordsUpdated++;
                    } else {
                      await storage.updateAttendanceRecord(conflictingSession.id, {
                        clockOut: autoCloseTime,
                        source: conflictingSession.source || 'manual',
                        ...({ meta: { autoClosed: true, autoCloseReason: 'INITIAL_BIOMETRIC_RECONCILIATION' } } as any),
                      }, {
                        allowManualOverride: false,
                        companyId,
                      });
                      
                      devLog(`  → [RECONCILIATION] Auto-closed conflicting session ${conflictingSession.id} - employeeId: ${employee.id}, originalSessionId: ${conflictingSession.id}, autoClosedTime: ${autoCloseTime.toISOString()}, reason: INITIAL_BIOMETRIC_RECONCILIATION`);
                      
                      const { attendanceEventsService } = await import('./attendance-events-service');
                      attendanceEventsService.emitUpdated(conflictingSession.id, companyId);
                      recordsUpdated++;
                    }
                    
                    // Retry creation after auto-closing
                    newRecord = await storage.createAttendanceRecord(
                      validatedRecord as InsertAttendanceRecord & { companyId: string },
                      {
                        validationResult: validation,
                      }
                    );
                    devLog(`  → [RECONCILIATION] Successfully created record after resolving overlap`);
                  } catch (retryError: any) {
                    // If retry also fails, throw original error
                    throw createError;
                  }
                } else {
                  // No conflicting session found, rethrow original error
                  throw createError;
                }
              } else {
                // Not reconciliation mode or different error - rethrow
                throw createError;
              }
            }
            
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
            
            // CRITICAL FIX: Track workDate for finalization
            const recordWorkDate = (newRecord as any).workDate;
            if (recordWorkDate) {
              // Convert workDate to string format (YYYY-MM-DD) if it's a Date object
              const workDateStr = recordWorkDate instanceof Date 
                ? recordWorkDate.toISOString().split('T')[0]
                : typeof recordWorkDate === 'string'
                ? recordWorkDate
                : new Date(recordWorkDate).toISOString().split('T')[0];
              workDatesToFinalize.add(workDateStr);
            }
            
            recordsCreated++;
            console.log(`  ✓✓ SUCCESS: Clock IN created! Record ID: ${newRecord.id}, Time: ${logTime.toISOString()}`);
          } catch (createError: any) {
            // Check if error is due to duplicate hash (race condition)
            if (createError.code === 11000 || createError.message?.includes('duplicate')) {
              console.log(`  → Duplicate detected during creation (race condition), skipping`);
            } else if (reconciliation && (createError.message?.includes('overlap') || createError.message?.includes('Overlapping session'))) {
              // RECONCILIATION MODE: Overlap errors should have been handled above, but if they slip through, log and continue
              devWarn(`  → [RECONCILIATION] Overlap error not resolved: ${createError.message} - skipping this record`);
              // Do NOT mark as failed in reconciliation mode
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

      // CRITICAL FIX: Finalize attendanceDays for all workDates with created/updated records
      // This ensures biometric records appear in dashboard, stats, payroll, and reports
      // RECONCILIATION MODE: Always run finalization even if some records were skipped
      // Also finalize ALL existing biometric records' workDates to backfill past records
      try {
        const { finalizeAttendanceForCompany } = await import('./daily-attendance-job');
        const { devLog, devWarn } = await import('../utils/dev-log');
        
        // Collect workDates from existing biometric records (for backfill)
        const allBiometricRecords = await storage.getAllAttendanceRecords(companyId);
        const existingBiometricWorkDates = new Set<string>();
        for (const record of allBiometricRecords) {
          if ((record as any).source === 'biometric' && (record as any).workDate) {
            const workDate = (record as any).workDate;
            const workDateStr = workDate instanceof Date 
              ? workDate.toISOString().split('T')[0]
              : typeof workDate === 'string'
              ? workDate
              : new Date(workDate).toISOString().split('T')[0];
            existingBiometricWorkDates.add(workDateStr);
          }
        }
        
        // Merge with workDates from this sync
        const allWorkDatesToFinalize = new Set([...workDatesToFinalize, ...existingBiometricWorkDates]);
        
        // RECONCILIATION MODE: Always finalize, even if no new records were created
        const shouldFinalize = reconciliation || allWorkDatesToFinalize.size > 0;
        
        if (shouldFinalize) {
          if (reconciliation) {
            devLog(`[BiometricIngestionService] [RECONCILIATION] Finalizing attendanceDays for ${allWorkDatesToFinalize.size} workDate(s) (reconciliation mode - always finalize)`);
          } else {
            devLog(`[BiometricIngestionService] Finalizing attendanceDays for ${allWorkDatesToFinalize.size} workDate(s) (${workDatesToFinalize.size} from this sync, ${existingBiometricWorkDates.size} from existing records)`);
          }
          
          // Finalize each unique workDate
          for (const workDateStr of allWorkDatesToFinalize) {
            try {
              // Convert workDate string (YYYY-MM-DD) to Date object
              const workDate = new Date(workDateStr + 'T00:00:00.000Z');
              await finalizeAttendanceForCompany(companyId, workDate);
            } catch (finalizeError: any) {
              // FAILURE SAFETY: Do NOT rollback biometric records on finalization failure
              // Log error and continue with other workDates
              devWarn(`[BiometricIngestionService] Failed to finalize workDate ${workDateStr}: ${finalizeError.message}`);
              errors.push(`Finalization failed for ${workDateStr}: ${finalizeError.message}`);
            }
          }
        }
      } catch (finalizeError: any) {
        // FAILURE SAFETY: Do NOT rollback biometric records on finalization failure
        devWarn(`[BiometricIngestionService] Failed to trigger finalization: ${finalizeError.message}`);
        errors.push(`Finalization error: ${finalizeError.message}`);
      }

      // Update device sync status
      const syncSummary = `Processed: ${recordsProcessed}, Created: ${recordsCreated}, Updated: ${recordsUpdated}, Failed: ${recordsFailed}`;
      devLog(`Sync summary for ${device.deviceName}: ${syncSummary}`);
      if (errors.length > 0) {
        devWarn(`Sync errors (first 5): ${errors.slice(0, 5).join('; ')}`);
      }
      
      // Update device sync status and backfill metadata
      const updateData: any = {
        lastSyncAt: new Date(),
        lastSyncStatus: recordsFailed === 0 ? 'success' : 'partial',
        lastSyncError: errors.length > 0 ? errors.slice(0, 10).join('; ') : undefined,
        isOnline: true,
        lastSeenAt: new Date(),
        connectionStatus: 'connected',
      };
      
      // Update lastSuccessfulSyncAt if sync was successful
      if (recordsFailed === 0) {
        updateData.lastSuccessfulSyncAt = new Date();
      }
      
      // Update lastBackfillAt if this was a backfill operation
      if (shouldBackfill) {
        updateData.lastBackfillAt = new Date();
      }
      
      await storage.updateBiometricDevice(deviceId, updateData);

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
    } finally {
      // FIX 2: DEVICE CONNECTION MUTEX - Always reset syncing flag
      try {
        const mongoose = await import("mongoose");
        const BiometricDeviceModel = mongoose.model('BiometricDevice');
        await BiometricDeviceModel.findOneAndUpdate(
          { id: deviceId },
          { $set: { isSyncing: false } }
        );
      } catch (e) {
        // Ignore errors when resetting flag
        devWarn(`[BiometricIngestionService] Failed to reset isSyncing flag:`, e);
      }
      
      // PART 2: Clear backfill mutex on error/completion
      activeBackfills.delete(deviceId);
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

// Unified ingestion function for PUSH, PULL, SYSTEM sources
export interface IngestionSource {
  type: "PUSH" | "PULL" | "SYSTEM";
  deviceId: number;
  companyId: string;
  requestIP?: string;
}

export interface IngestionResult {
  success: boolean;
  recordsProcessed: number;
  recordsCreated: number;
  recordsUpdated: number;
  recordsFailed: number;
  errors: string[];
  duration: number;
}

/**
 * Unified attendance log ingestion pipeline
 * Handles PUSH, PULL, and SYSTEM sources through a single, idempotent pipeline
 */
export async function ingestAttendanceLogs(
  rawLogs: any[],
  device: { id: number; deviceId: string; companyId: string },
  source: IngestionSource,
  adapter: VendorAdapter = zktecoAdapter
): Promise<IngestionResult> {
  const startTime = Date.now();
  const errors: string[] = [];
  let recordsProcessed = 0;
  let recordsCreated = 0;
  let recordsUpdated = 0;
  let recordsFailed = 0;

  try {
    if (!Array.isArray(rawLogs) || rawLogs.length === 0) {
      return {
        success: true,
        recordsProcessed: 0,
        recordsCreated: 0,
        recordsUpdated: 0,
        recordsFailed: 0,
        errors: [],
        duration: Date.now() - startTime,
      };
    }

    // Normalize all logs first
    const normalizedLogs: NormalizedAttendanceLog[] = [];
    for (const rawLog of rawLogs) {
      const normalized = BiometricIngestionService.normalizeAttendanceLog(rawLog, device, adapter);
      if (normalized) {
        normalizedLogs.push(normalized);
      } else {
        recordsFailed++;
        errors.push(`Invalid log format: missing required fields`);
      }
    }

    // Process normalized logs (idempotent)
    for (const log of normalizedLogs) {
      recordsProcessed++;
      
      try {
        // Check idempotency by deviceLogHash
        const existing = await storage.findAttendanceByDeviceLogHash(log.deviceLogHash, device.companyId);
        if (existing) {
          // Already processed - skip silently (idempotent)
          continue;
        }

        // Find employee by biometric ID
        let employee = await storage.findEmployeeByBiometricId(log.biometricUserId);
        if (!employee) {
          employee = await storage.findEmployeeByEmployeeId(log.biometricUserId);
        }

        if (!employee || employee.companyId !== device.companyId) {
          // Log unmapped log
          try {
            await storage.createDeviceUnmappedLog({
              deviceId: device.id,
              companyId: device.companyId,
              biometricId: log.biometricUserId,
              deviceUserName: log.userName,
              logTime: log.logTime,
              verifyMode: log.verifyMode,
              deviceLogHash: log.deviceLogHash,
              reason: 'EMPLOYEE_NOT_FOUND',
            });
          } catch (e) {
            // Ignore log errors
          }
          recordsFailed++;
          errors.push(`Employee not found for biometric ID: ${log.biometricUserId}`);
          continue;
        }

        // Process attendance record (delegates to existing sync logic)
        // This will be integrated with the existing syncAttendanceLogs logic
        // For now, we'll use a simplified version that creates/updates records
        
        // Check for active session
        const activeSession = await storage.getActiveAttendance(employee.id, device.companyId);
        
        if (activeSession && !activeSession.clockOut) {
          // Update existing session with clock-out
          const { attendanceValidationService } = await import('./attendance-validation-service');
          const statusValidation = await attendanceValidationService.validateAttendanceStatus({
            clockIn: activeSession.clockIn,
            clockOut: log.logTime,
            biometricStatus: activeSession.biometricStatus,
          }, { allowDefaults: true });

          // FIX: Enforce strict write-once behavior for biometric records
          if (activeSession.source === 'biometric') {
            // Create override record instead of updating biometric record
            const overrideData: Partial<AttendanceRecord> = {
              clockOut: log.logTime,
              attendanceStatus: statusValidation.validatedData?.attendanceStatus || 'present',
            };
            
            await storage.createOverrideRecord(
              activeSession.id,
              overrideData,
              'BIOMETRIC_CLOCK_OUT',
              { id: 'system', role: 'system' },
              device.companyId
            );
            recordsUpdated++;
          } else {
            // Non-biometric record - can be updated normally
            // CRITICAL: deviceLogHash is IMMUTABLE after initial insert - NEVER include in UPDATE
            // deviceLogHash is set only on CREATE (clock-in), never on UPDATE (clock-out)
            await storage.updateAttendanceRecord(activeSession.id, {
              clockOut: log.logTime,
              attendanceStatus: statusValidation.validatedData?.attendanceStatus || 'present',
              source: activeSession.source || 'manual', // Preserve original source
              // deviceLogHash is EXCLUDED - it's immutable after initial insert
            } as any, { companyId: device.companyId });
            recordsUpdated++;
          }
        } else {
          // Create new clock-in record
          const { attendanceValidationService } = await import('./attendance-validation-service');
          const { shiftWindowService } = await import('./shift-window-service');
          
          const employeeShift = employee.shiftId ? await storage.getShift(employee.shiftId) : null;
          const shiftWindow = await shiftWindowService.getShiftWindow(log.logTime, employeeShift as any, device.companyId, employee.id);
          
          const recordData: InsertAttendanceRecord = {
            employeeId: employee.id,
            clockIn: log.logTime,
            clockOut: null,
            biometricStatus: 'success',
            deviceId: device.deviceId,
            deviceLogHash: log.deviceLogHash,
            companyId: device.companyId,
            shiftStartDatetime: shiftWindow.shiftStartDatetime,
            shiftEndDatetime: shiftWindow.shiftEndDatetime,
            workDate: shiftWindow.workDate.toISOString().split('T')[0],
            attendanceStatus: 'present',
          };

          const validation = await attendanceValidationService.validateBiometricRecord(recordData, {
            checkDuplicates: true,
            allowDefaults: true,
          });

          if (validation.valid && validation.validatedData) {
            // Ensure all required fields are present - explicitly set required fields
            // companyId is guaranteed to be string (device.companyId is validated earlier)
            const finalRecord: InsertAttendanceRecord = {
              ...validation.validatedData,
              employeeId: employee.id,
              clockIn: log.logTime,
              clockOut: null,
              biometricStatus: 'success' as const,
              deviceId: device.deviceId,
              deviceLogHash: log.deviceLogHash,
              companyId: device.companyId, // Required, always string - set after spread to ensure it's not overridden
              shiftStartDatetime: shiftWindow.shiftStartDatetime,
              shiftEndDatetime: shiftWindow.shiftEndDatetime,
              workDate: shiftWindow.workDate.toISOString().split('T')[0],
              attendanceStatus: 'present' as const,
            };
            
            // Type assertion: companyId is guaranteed to be string (device.companyId validated earlier)
            // The schema allows optional companyId for backward compatibility, but we always provide it
            // We use type assertion because TypeScript infers optional from schema, but we guarantee it's set
            const recordToCreate: any = {
              ...validation.validatedData,
              employeeId: employee.id,
              clockIn: log.logTime,
              clockOut: null,
              biometricStatus: 'success',
              deviceId: device.deviceId,
              deviceLogHash: log.deviceLogHash,
              companyId: device.companyId, // Explicitly ensure companyId is set (required for multi-tenancy)
              shiftStartDatetime: shiftWindow.shiftStartDatetime,
              shiftEndDatetime: shiftWindow.shiftEndDatetime,
              workDate: shiftWindow.workDate.toISOString().split('T')[0],
              attendanceStatus: 'present',
            };
            await storage.createAttendanceRecord(recordToCreate, {
              skipValidation: true,
              validationResult: validation,
            });
            recordsCreated++;
          } else {
            recordsFailed++;
            errors.push(`Validation failed: ${validation.errors.join('; ')}`);
          }
        }
      } catch (error: any) {
        recordsFailed++;
        errors.push(`Error processing log: ${error.message}`);
        console.error(`[Ingestion] Error processing log:`, error);
      }
    }

    // Log audit entry
    try {
      await storage.createDeviceSyncLog({
        deviceId: device.id,
        syncType: 'attendance',
        success: recordsFailed === 0,
        recordsProcessed,
        recordsCreated,
        recordsUpdated,
        recordsFailed,
        errorMessage: errors.length > 0 ? errors.slice(0, 5).join('; ') : null,
        companyId: device.companyId,
        completedAt: new Date(),
        duration: Date.now() - startTime,
      });
    } catch (auditError) {
      // Log audit error but don't block
      console.error('[Ingestion] Failed to log audit:', auditError);
    }

    return {
      success: recordsFailed === 0,
      recordsProcessed,
      recordsCreated,
      recordsUpdated,
      recordsFailed,
      errors: errors.slice(0, 10), // Limit errors in response
      duration: Date.now() - startTime,
    };
  } catch (error: any) {
    console.error('[Ingestion] Fatal error:', error);
    return {
      success: false,
      recordsProcessed,
      recordsCreated,
      recordsUpdated,
      recordsFailed,
      errors: [error.message || 'Fatal ingestion error'],
      duration: Date.now() - startTime,
    };
  }
}

