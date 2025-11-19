// Biometric Device Management Service
// Handles connection testing, synchronization, and device operations

import ZKLib from 'zklib-js';
import { storage } from '../storage';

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
        zkDevice = await ZKLib({
          ip: device.ipAddress,
          port: device.port || 4370,
          inport: device.port || 4370,
          timeout: device.timeout || 10000,
        });

        // Connect to device
        await zkDevice.createSocket();
        
        // Get device information
        const deviceInfo = await zkDevice.getInfo();
        const users = await zkDevice.getUsers();
        const logs = await zkDevice.getAttendances();
        
        await zkDevice.disconnect();
        
        return {
          success: true,
          message: 'Connection successful',
          deviceInfo: {
            firmwareVersion: deviceInfo?.firmwareVersion || device.firmwareVersion,
            serialNumber: deviceInfo?.serialNumber || device.serialNumber,
            deviceName: deviceInfo?.deviceName || device.deviceName,
            userCount: users?.length || 0,
            logCount: logs?.length || 0,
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
      
      return {
        success: false,
        message: 'Connection failed',
        error: error.message || 'Unknown error',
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
      const zkDevice = await ZKLib({
        ip: device.ipAddress,
        port: device.port,
        inport: device.port,
        timeout: device.timeout,
      });

      await zkDevice.createSocket();
      
      // Get users from device
      const deviceUsers = await zkDevice.getUsers();
      await zkDevice.disconnect();

      // Sync each user
      for (const deviceUser of deviceUsers || []) {
        try {
          recordsProcessed++;
          
          // Find employee by biometric ID
          const employees = await storage.getEmployees();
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
      await storage.updateBiometricDevice(deviceId, {
        lastSyncAt: new Date(),
        lastSyncStatus: recordsFailed === 0 ? 'success' : 'partial',
        lastSyncError: errors.length > 0 ? errors.join('; ') : undefined,
        isOnline: true,
        lastSeenAt: new Date(),
        connectionStatus: 'connected',
      });

      // Create sync log
      await storage.createDeviceSyncLog({
        deviceId,
        syncType: 'users',
        status: recordsFailed === 0 ? 'success' : 'partial',
        recordsProcessed,
        recordsCreated,
        recordsUpdated,
        recordsFailed,
        errorMessage: errors.length > 0 ? errors.join('; ') : undefined,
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
      const zkDevice = await ZKLib({
        ip: device.ipAddress,
        port: device.port,
        inport: device.port,
        timeout: device.timeout,
      });

      await zkDevice.createSocket();
      
      // Get attendance logs from device
      const deviceLogs = await zkDevice.getAttendances();
      await zkDevice.disconnect();

      // Get last sync time to only sync new records
      const lastSyncTime = device.lastSyncAt ? new Date(device.lastSyncAt) : new Date(0);

      // Sync each log
      for (const deviceLog of deviceLogs || []) {
        try {
          const logTime = new Date(deviceLog.timestamp);
          
          // Skip if already synced
          if (logTime <= lastSyncTime) {
            continue;
          }

          recordsProcessed++;
          
          // Find employee by biometric ID
          const employees = await storage.getEmployees();
          const employee = employees.find(emp => emp.biometricId === deviceLog.uid?.toString());
          
          if (employee) {
            // Check if attendance record already exists
            const existingRecords = await storage.getAttendanceRecords();
            const existingRecord = existingRecords.find(
              rec => rec.employeeId === employee.id &&
              new Date(rec.clockIn).toDateString() === logTime.toDateString() &&
              rec.deviceId === device.deviceId
            );

            if (!existingRecord) {
              // Create new attendance record
              await storage.createAttendanceRecord({
                employeeId: employee.id,
                clockIn: logTime,
                biometricStatus: 'success',
                deviceId: device.deviceId,
              });
              recordsCreated++;
            } else {
              recordsUpdated++;
            }
          } else {
            recordsFailed++;
            errors.push(`Employee with biometric ID ${deviceLog.uid} not found`);
          }
        } catch (error: any) {
          recordsFailed++;
          errors.push(`Error syncing log: ${error.message}`);
        }
      }

      // Update device sync status
      await storage.updateBiometricDevice(deviceId, {
        lastSyncAt: new Date(),
        lastSyncStatus: recordsFailed === 0 ? 'success' : 'partial',
        lastSyncError: errors.length > 0 ? errors.join('; ') : undefined,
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

