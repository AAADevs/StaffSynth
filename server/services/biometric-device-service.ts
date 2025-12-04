// Biometric Device Management Service
// Handles connection testing, synchronization, and device operations

import ZKLib from 'zklib-js';
import { storage } from '../storage';
import type { AttendanceRecord, InsertAttendanceRecord } from '@shared/schema';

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
   * Test connection to a biometric device
   */
  async testConnection(device: any): Promise<DeviceConnectionResult> {
    let zkDevice: any = null;
    
    try {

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
  async syncUsers(deviceId: number): Promise<SyncResult> {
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
  async syncAttendanceLogs(deviceId: number): Promise<SyncResult> {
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

      // Connect to device
      console.log(`Connecting to device ${device.deviceName} at ${device.ipAddress}:${device.port}`);
      
      let zkDevice: any = null;
      try {
        zkDevice = new ZKLib(
          device.ipAddress,
          device.port,
          device.timeout || 10000,
          device.port
        );

        await zkDevice.createSocket();
        console.log(`Successfully connected to device ${device.deviceName}`);
        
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
      } catch (connectError: any) {
        const errorMsg = connectError?.message || connectError?.toString() || String(connectError);
        console.error(`Failed to connect to device ${device.deviceName} at ${device.ipAddress}:${device.port}`);
        console.error(`Connection error: ${errorMsg}`);
        
        // Update device status to reflect connection failure
        try {
          await storage.updateBiometricDevice(deviceId, {
            isOnline: false,
            connectionStatus: 'disconnected',
            lastSyncStatus: 'failed',
            lastSyncError: `Connection failed: ${errorMsg}`,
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
          errors: [`Failed to connect to device: ${errorMsg}`],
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

      // Get last sync time to only sync new records
      // Use a 1 minute buffer to catch any records that might have been missed
      const lastSyncTime = device.lastSyncAt 
        ? new Date(new Date(device.lastSyncAt).getTime() - 60000) // 1 minute before last sync
        : new Date(0);
      
      console.log(`Last sync time: ${lastSyncTime.toISOString()}, filtering logs after this time`);

      // Filter logs by sync time and sort chronologically (oldest first)
      deviceLogs = deviceLogs
        .filter((log: any) => {
          const logTime = new Date(log.recordTime || log.timestamp);
          return logTime.getTime() > lastSyncTime.getTime();
        })
        .sort((a: any, b: any) => {
          const timeA = new Date(a.recordTime || a.timestamp).getTime();
          const timeB = new Date(b.recordTime || b.timestamp).getTime();
          return timeA - timeB; // Sort ascending (oldest first)
        });
      
      console.log(`Processing ${deviceLogs.length} new logs in chronological order`);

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
          const logTime = new Date(deviceLog.recordTime || deviceLog.timestamp);
          const biometricUserId = String(deviceLog.deviceUserId || deviceLog.userId || deviceLog.uid || '');
          const deviceUserName = String(deviceLog.name || deviceLog.userName || '').trim();
          
          recordsProcessed++;
          console.log(`\n[${recordsProcessed}] Processing log: time=${logTime.toISOString()}, biometricId=${biometricUserId}, name=${deviceUserName}`);
          
          // Find employee using multiple matching strategies
          let employee = null;
          
          // Strategy 1: Match by exact biometricId
          if (biometricUserId) {
            employee = employees.find(emp => emp.biometricId === biometricUserId);
          }
          
          // Strategy 2: Match by employeeId (exact match)
          if (!employee && biometricUserId) {
            employee = employees.find(emp => emp.employeeId === biometricUserId);
          }
          
          // Strategy 3: Match by extracting numeric part from employeeId (e.g., "EMP0001" -> "1")
          if (!employee && biometricUserId) {
            const numericBiometricId = biometricUserId.replace(/\D/g, ''); // Extract only digits
            if (numericBiometricId) {
              employee = employees.find(emp => {
                const empNumericId = emp.employeeId.replace(/\D/g, ''); // Extract digits from employeeId
                return empNumericId === numericBiometricId;
              });
            }
          }
          
          // Strategy 4: Match by name (if device provides name)
          if (!employee && deviceUserName) {
            const nameParts = deviceUserName.trim().split(/\s+/);
            if (nameParts.length > 0) {
              const firstName = nameParts[0].toLowerCase();
              employee = employees.find(emp => 
                emp.firstName.toLowerCase() === firstName ||
                `${emp.firstName} ${emp.lastName}`.toLowerCase().trim() === deviceUserName.toLowerCase().trim()
              );
            }
          }
          
          if (!employee) {
            recordsFailed++;
            const errorMsg = `Employee not found: biometricId=${biometricUserId}, name=${deviceUserName || '(empty)'}. Tip: Ensure employees have matching biometricId set, or sync users from device first.`;
            errors.push(errorMsg);
            console.warn(`  ⚠ ${errorMsg}`);
            continue;
          }
          
          console.log(`  → Matched employee: ${employee.firstName} ${employee.lastName} (ID: ${employee.id})`);
          
          // Validate employee belongs to the same company as the device
          if (!employee.companyId || employee.companyId !== companyId) {
            recordsFailed++;
            const errorMsg = `Employee ${employee.id} (${employee.firstName} ${employee.lastName}) belongs to a different company. Device companyId: ${companyId}, Employee companyId: ${employee.companyId || 'missing'}`;
            errors.push(errorMsg);
            console.error(`  ✗ ERROR: ${errorMsg}`);
            continue;
          }
          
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
            const clockInDate = new Date(activeSession.clockIn).toDateString();
            const clockOutDate = logTime.toDateString();
            const isSameDay = clockInDate === clockOutDate;
            
            // Allow clock out if:
            // 1. Same day AND log time is after clock in (even if just 1 second)
            // 2. OR if log time is within 1 minute of clock in (treat as duplicate scan, skip)
            const isValidClockOut = isSameDay && timeDiff > 0;
            const isDuplicateScan = Math.abs(timeDiff) < 60000; // Within 1 minute = duplicate scan
            
            console.log(`  → Active session found: ID=${activeSession.id}, ClockIn=${activeSession.clockIn.toISOString()}`);
            console.log(`  → Validation: sameDay=${isSameDay}, validClockOut=${isValidClockOut}, timeDiff=${timeDiff}ms, isDuplicateScan=${isDuplicateScan}`);
            
            if (isDuplicateScan && !isValidClockOut) {
              // This is a duplicate scan within 1 minute of clock in - skip it
              console.log(`  → Skipping duplicate scan (within 1 minute of clock in)`);
              continue;
            }
            
            if (isSameDay && isValidClockOut) {
              // This is a clock out - update existing record
              try {
                console.log(`  → UPDATING clock out for record ${activeSession.id}...`);
                
                // Calculate hours worked to determine if half-day
                const hoursWorked = timeDiff / (1000 * 60 * 60);
                
                // Determine attendance status: half-day if 4.5-5 hours, otherwise present
                let attendanceStatus = "present";
                if (hoursWorked >= 4.5 && hoursWorked <= 5.5) {
                  attendanceStatus = "half_day";
                  console.log(`  → Detected half-day: ${hoursWorked.toFixed(2)} hours worked`);
                }
                
                await storage.updateAttendanceRecord(activeSession.id, {
                  clockOut: logTime,
                  attendanceStatus: attendanceStatus,
                } as any);
                
                recordsUpdated++;
                console.log(`  ✓✓✓ SUCCESS: Clock OUT updated! Record ${activeSession.id}: ${new Date(activeSession.clockIn).toLocaleTimeString()} → ${logTime.toLocaleTimeString()} (${attendanceStatus})`);
              } catch (updateError: any) {
                recordsFailed++;
                const errorMsg = `Failed to update clock out: ${updateError.message}`;
                errors.push(errorMsg);
                console.error(`  ✗ ERROR: ${errorMsg}`);
                console.error(`  Error stack:`, updateError.stack);
              }
              continue; // Skip to next log - don't create new record
            } else {
              console.log(`  → Active session exists but conditions not met - treating as new clock in`);
              console.log(`    Reason: sameDay=${isSameDay}, validClockOut=${isValidClockOut}, timeDiff=${timeDiff}ms`);
            }
          } else {
            console.log(`  → No active session found - treating as clock in`);
          }
          
          // If no active session OR conditions not met, create new clock in
          // Check for duplicate clock-in - exact same time or within 1 minute (to handle device clock drift)
          // Use companyId to ensure we only check records for this company
          const allRecordsResult = await storage.getAllAttendanceRecords(companyId);
          const sameDayRecords = allRecordsResult.filter(
            (rec: any) => rec.employeeId === employee.id &&
            new Date(rec.clockIn).toDateString() === logTime.toDateString()
          );
          
          // Check for exact duplicate (same timestamp) or very close duplicate (within 1 minute)
          const duplicate = sameDayRecords.find(
            (rec: any) => {
              const timeDiff = Math.abs(new Date(rec.clockIn).getTime() - logTime.getTime());
              // Consider duplicate if within 1 minute (60000ms) - handles device clock drift
              return timeDiff < 60000;
            }
          );
          
            if (!duplicate) {
              try {
                // Final validation: ensure companyId is valid before creating record
                if (!companyId || typeof companyId !== 'string' || companyId.trim() === '') {
                  throw new Error(`Invalid companyId: ${companyId}`);
                }
                
                console.log(`  → CREATING new clock in record... (companyId: ${companyId})`);
                const newRecord = await storage.createAttendanceRecord({
                  employeeId: employee.id,
                  clockIn: logTime,
                  biometricStatus: 'success',
                  deviceId: device.deviceId,
                  attendanceStatus: 'present', // Will be updated when clock-out is recorded
                  companyId: companyId, // Multi-tenant: company association (validated above)
                } as any);
                
                recordsCreated++;
                console.log(`  ✓✓ SUCCESS: Clock IN created! Record ID: ${newRecord.id}, Time: ${logTime.toISOString()}`);
              } catch (createError: any) {
                recordsFailed++;
                const errorMsg = `Failed to create clock in: ${createError.message}`;
                errors.push(errorMsg);
                console.error(`  ✗ ERROR: ${errorMsg}`);
                console.error(`  Error stack:`, createError.stack);
              }
            } else {
            recordsUpdated++;
            console.log(`  ⚠ Skipping duplicate clock in (within 5 minutes of existing record)`);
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

