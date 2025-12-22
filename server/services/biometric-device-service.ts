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

      // Get company timezone for time conversion
      const companySettings = await storage.getCompanySettings(companyId);
      const companyTimezone = companySettings?.timezone || device.timezone || 'UTC';
      console.log(`Using timezone: ${companyTimezone} for company ${companyId}`);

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
          
          // Create unique hash for this device log to prevent duplicate processing
          // Format: deviceId_timestamp_userId_verifyMode
          const verifyMode = deviceLog.verifyMode || deviceLog.verify || 1;
          const deviceLogHash = `${device.deviceId}_${logTime.getTime()}_${biometricUserId}_${verifyMode}`;
          
          recordsProcessed++;
          console.log(`\n[${recordsProcessed}] Processing log: deviceTime=${deviceLogTime}, companyTZ=${companyTimezone}, UTC=${logTime.toISOString()}, biometricId=${biometricUserId}, hash=${deviceLogHash}`);
          
          // CRITICAL: Check if this exact log has already been processed
          // Check for existing record with this hash
          const existingRecords = await storage.getAllAttendanceRecords(companyId);
          const existingRecord = existingRecords.find((rec: any) => 
            rec.deviceLogHash === deviceLogHash
          );
          
          if (existingRecord) {
            console.log(`  → Skipping already processed log: ${deviceLogHash}`);
            continue; // Skip this log - already processed
          }
          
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
            
            // Get employee's shift for shift window calculation
            const employeeShift = employee.shiftId ? await storage.getShift(employee.shiftId) : null;
            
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
              try {
                console.log(`  → UPDATING clock out for record ${activeSession.id}...`);
                
                // Preserve manual attendanceStatus - don't overwrite manual entries
                const existingStatus = (activeSession as any).attendanceStatus;
                const isManualEntry = activeSession.biometricStatus === "manual";
                
                // Only set attendanceStatus if it's a biometric entry (not manual)
                // For manual entries, preserve the existing status
                const updateData: any = {
                  clockOut: logTime,
                  deviceLogHash: deviceLogHash, // Mark this log as processed
                };
                
                if (!isManualEntry) {
                  // Use validation service to determine attendance status
                  const statusValidation = await attendanceValidationService.validateAttendanceStatus({
                    clockIn: activeSession.clockIn,
                    clockOut: logTime,
                    biometricStatus: activeSession.biometricStatus,
                  }, { allowDefaults: true });
                  
                  if (statusValidation.validatedData?.attendanceStatus) {
                    updateData.attendanceStatus = statusValidation.validatedData.attendanceStatus;
                  } else {
                    // Fallback to calculated status if validation doesn't provide one
                    updateData.attendanceStatus = timeDiff >= 4.5 * 60 * 60 * 1000 && timeDiff <= 5.5 * 60 * 60 * 1000 ? "half_day" : "present";
                  }
                } else {
                  // Preserve manual status
                  updateData.attendanceStatus = existingStatus || "present";
                  console.log(`  → Preserving manual attendanceStatus=${updateData.attendanceStatus} (not overwriting manual entry)`);
                }
                
                const updateResult = await storage.updateAttendanceRecord(activeSession.id, updateData);
                
                // Determine new state and transition if needed (clock-out should transition to PRESENT)
                const { attendanceStateMachineService, AttendanceState, TransitionReason } = await import('./attendance-state-machine-service');
                const newState = await attendanceStateMachineService.determineState(updateResult);
                const currentState = (updateResult as any).stateMachineState as AttendanceState || AttendanceState.INCOMPLETE;
                
                // If state changed, transition it
                if (newState !== currentState) {
                  await attendanceStateMachineService.transitionState(
                    activeSession.id,
                    newState,
                    TransitionReason.CLOCK_OUT,
                    { id: "system", role: "system" },
                    { biometric: true, deviceId: device.deviceId }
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
                const shiftWindow = await shiftWindowService.getShiftWindow(
                  activeSession.clockIn,
                  employeeShift,
                  companyId,
                  employee.id
                );
                
                // Use shift end time instead of end of day for proper overnight shift handling
                const shiftEndTime = shiftWindow.shiftEndDatetime;
                
                // Preserve manual attendanceStatus - don't overwrite manual entries
                const existingStatus = (activeSession as any).attendanceStatus;
                const isManualEntry = activeSession.biometricStatus === "manual";
                
                const closeData: any = {
                  clockOut: shiftEndTime,
                };
                
                if (!isManualEntry) {
                  // Use validation service to determine attendance status based on shift duration
                  const statusValidation = await attendanceValidationService.validateAttendanceStatus({
                    clockIn: activeSession.clockIn,
                    clockOut: shiftEndTime,
                    biometricStatus: activeSession.biometricStatus,
                  }, { allowDefaults: true });
                  
                  if (statusValidation.validatedData?.attendanceStatus) {
                    closeData.attendanceStatus = statusValidation.validatedData.attendanceStatus;
                  } else {
                    // Fallback to present if validation doesn't provide status
                    closeData.attendanceStatus = "present";
                  }
                } else {
                  // Preserve manual status
                  closeData.attendanceStatus = existingStatus || "present";
                  console.log(`  → Preserving manual attendanceStatus=${closeData.attendanceStatus} when closing previous shift window`);
                }
                
                await storage.updateAttendanceRecord(activeSession.id, closeData);
                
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
          // Final duplicate check using deviceLogHash (already checked above, but double-check for race conditions)
          const duplicateCheck = existingRecords.find((rec: any) => 
            rec.deviceLogHash === deviceLogHash
          );
          
          if (duplicateCheck) {
            console.log(`  → Duplicate log detected (hash: ${deviceLogHash}), skipping`);
            continue;
          }
          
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
          
          const isHoliday = await leaveService.isCompanyHoliday(logDate, companyId);
          const isDayOff = await policyResolverService.isDayOff(companyId, logDate);
          
          if (isHoliday || isDayOff) {
            console.log(`  → Date ${logDate.toISOString().split('T')[0]} is a ${isHoliday ? 'holiday' : 'day-off'} for company ${companyId}, skipping biometric record creation`);
            continue;
          }
          
          // Check if there's already a manual record for this date/employee
          // Don't create biometric record if manual entry exists (manual takes precedence)
          const logDateStart = new Date(Date.UTC(
            logDate.getUTCFullYear(),
            logDate.getUTCMonth(),
            logDate.getUTCDate(),
            0, 0, 0, 0
          ));
          const logDateEnd = new Date(Date.UTC(
            logDate.getUTCFullYear(),
            logDate.getUTCMonth(),
            logDate.getUTCDate(),
            23, 59, 59, 999
          ));
          
          const existingManualRecord = existingRecords.find((rec: any) => {
            if (rec.employeeId !== employee.id) return false;
            if (rec.biometricStatus !== "manual") return false; // Only check manual records
            const recClockIn = new Date(rec.clockIn);
            const recClockInUTC = new Date(recClockIn.toISOString());
            return recClockInUTC >= logDateStart && recClockInUTC <= logDateEnd;
          });
          
          if (existingManualRecord) {
            console.log(`  → Manual record exists for this date (ID: ${existingManualRecord.id}, status: ${(existingManualRecord as any).attendanceStatus}), skipping biometric record creation to preserve manual entry`);
            continue; // Skip creating biometric record - manual entry takes precedence
          }
          
          // Create new clock in record
          try {
            // Final validation: ensure companyId is valid before creating record
            if (!companyId || typeof companyId !== 'string' || companyId.trim() === '') {
              throw new Error(`Invalid companyId: ${companyId}`);
            }
            
            console.log(`  → CREATING new clock in record... (companyId: ${companyId})`);
            
            // Get shift window for this clock-in to set workDate and shift boundaries
            // This ensures overnight shifts are properly grouped by shift window, not calendar date
            const employeeShift = employee.shiftId ? await storage.getShift(employee.shiftId) : null;
            const shiftWindow = await shiftWindowService.getShiftWindow(
              logTime,
              employeeShift,
              companyId,
              employee.id
            );
            
            // Validate biometric record before creating
            const recordData: InsertAttendanceRecord = {
              employeeId: employee.id,
              clockIn: logTime,
              biometricStatus: 'success',
              deviceId: device.deviceId,
              deviceLogHash: deviceLogHash, // Store hash for future duplicate detection
              companyId: companyId, // Multi-tenant: company association (validated above)
              // Set shift window fields for proper overnight shift handling
              shiftStartDatetime: shiftWindow.shiftStartDatetime,
              shiftEndDatetime: shiftWindow.shiftEndDatetime,
              workDate: shiftWindow.workDate, // Policy-resolved work date (shift start date, not calendar date)
            } as any;
            
            const validation = await attendanceValidationService.validateBiometricRecord(recordData, {
              checkDuplicates: true,
              allowDefaults: true, // Allow default 'present' status for clock-in only records
            });
            
            if (!validation.valid) {
              throw new Error(`Validation failed: ${validation.errors.join('; ')}`);
            }
            
            // Use validated data
            const validatedRecord = validation.validatedData || recordData;
            validatedRecord.attendanceStatus = validatedRecord.attendanceStatus || 'present'; // Default for clock-in only
            
            // Ensure shift window fields are preserved from our calculation
            validatedRecord.shiftStartDatetime = shiftWindow.shiftStartDatetime;
            validatedRecord.shiftEndDatetime = shiftWindow.shiftEndDatetime;
            validatedRecord.workDate = shiftWindow.workDate;
            
            const newRecord = await storage.createAttendanceRecord(validatedRecord as InsertAttendanceRecord, {
              validationResult: validation,
            });
            
            // Initialize state machine state for biometric clock-in
            const { attendanceStateMachineService, TransitionReason } = await import('./attendance-state-machine-service');
            await attendanceStateMachineService.initializeState(
              newRecord,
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

