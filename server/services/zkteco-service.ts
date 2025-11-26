// ZKTeco Biometric Device Integration Service
// This service connects to a ZKTeco biometric device via UDP protocol

import ZKLib from 'zklib-js';
import type { InsertAttendanceRecord } from "@shared/schema";

interface RetryConfig {
  maxRetries: number;
  initialDelay: number;
  maxDelay: number;
  backoffMultiplier: number;
}

export class ZKTecoService {
  private deviceIp: string;
  private devicePort: number;
  private deviceType: string;
  private deviceId: string;
  private timeout: number = 10000; // 10 second timeout
  private retryConfig: RetryConfig = {
    maxRetries: 3,
    initialDelay: 1000, // 1 second
    maxDelay: 5000, // 5 seconds max
    backoffMultiplier: 2,
  };

  constructor() {
    // These will be updated from settings
    // Prefer generic BIOMETRIC_* env vars, fall back to legacy ZKTECO_* names
    this.deviceIp =
      process.env.BIOMETRIC_DEVICE_IP ||
      process.env.ZKTECO_DEVICE_IP ||
      "192.168.1.201";
    this.devicePort = parseInt(
      process.env.BIOMETRIC_DEVICE_PORT ||
        process.env.ZKTECO_DEVICE_PORT ||
        "4370"
    );
    this.deviceType =
      process.env.BIOMETRIC_DEVICE_TYPE ||
      process.env.ZKTECO_DEVICE_TYPE ||
      "GENERIC";
    this.deviceId = `${this.deviceType}_MAIN`;
  }

  /**
   * Update device configuration from settings
   */
  updateDeviceConfig(ip?: string, port?: number, deviceType?: string) {
    if (ip) this.deviceIp = ip;
    if (port) this.devicePort = port;
    if (deviceType) {
      this.deviceType = deviceType;
      this.deviceId = `${deviceType}_MAIN`;
    }
  }

  /**
   * Sleep utility for retry delays
   */
  private async sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Calculate exponential backoff delay
   * Produces delays of 1s, 2s, 5s for attempts 0, 1, 2
   */
  private calculateBackoff(attempt: number): number {
    // Use exponential backoff with proper clamping to maxDelay
    const delay = this.retryConfig.initialDelay * Math.pow(this.retryConfig.backoffMultiplier, attempt);
    // Clamp to maxDelay (ensures 3rd retry hits 5000ms)
    return Math.min(Math.round(delay), this.retryConfig.maxDelay);
  }

  /**
   * Create and connect to device with retry mechanism
   */
  private async createConnection(): Promise<any> {
    let lastError: any;
    
    for (let attempt = 0; attempt <= this.retryConfig.maxRetries; attempt++) {
      try {
        if (attempt > 0) {
          const delay = this.calculateBackoff(attempt - 1);
          console.log(`Retry attempt ${attempt}/${this.retryConfig.maxRetries} after ${delay}ms delay...`);
          await this.sleep(delay);
        }
        
        const device = new ZKLib(this.deviceIp, this.devicePort, this.timeout, 4000);
        await device.createSocket();
        
        if (attempt > 0) {
          console.log(`Successfully connected on retry attempt ${attempt}`);
        }
        
        return device;
      } catch (error: any) {
        lastError = error;
        // Extract error message from ZKError object structure
        const errorMsg = error?.err?.message || error?.message || (error?.toString ? error.toString() : String(error));
        console.error(`Connection attempt ${attempt + 1} failed: ${errorMsg}`);
        
        // Don't retry on certain errors
        if (errorMsg.includes('INVALID_IP') || errorMsg.includes('INVALID_PORT')) {
          console.error('Invalid configuration detected, not retrying');
          throw error;
        }
      }
    }
    
    console.error(`Failed to create device connection after ${this.retryConfig.maxRetries + 1} attempts`);
    throw lastError;
  }

  /**
   * Check if device is online and accessible
   */
  async checkDeviceStatus(): Promise<{
    isOnline: boolean;
    firmwareVersion?: string;
    lastSync?: Date;
  }> {
    let device = null;
    try {
      device = await this.createConnection();
      
      // Get device info
      const info = await device.getInfo();
      
      await device.disconnect();
      
      return {
        isOnline: true,
        firmwareVersion: info?.version || "Unknown",
        lastSync: new Date(),
      };
    } catch (error: any) {
      // Extract error message from ZKError object structure
      const errorMsg = error?.err?.message || error?.message || String(error);
      console.error("ZKTeco device connection error:", errorMsg);
      
      // Try to disconnect if connection was established
      if (device) {
        try {
          await device.disconnect();
        } catch (e) {
          // Ignore disconnect errors
        }
      }
      
      return {
        isOnline: false,
      };
    }
  }

  /**
   * Fetch attendance records from the device
   */
  async fetchAttendanceRecords(): Promise<Array<{
    biometricUserId: string;
    timestamp: Date;
    verifyMode: number;
  }>> {
    let device = null;
    try {
      device = await this.createConnection();
      
      // Fetch attendance logs from the device
      const logs = await device.getAttendances();
      
      await device.disconnect();
      
      // Map the device logs to our format
      // Include name if available for better matching
      const records = logs.data.map((log: any) => ({
        biometricUserId: String(log.deviceUserId || log.userId || log.uid || ''),
        timestamp: new Date(log.recordTime),
        verifyMode: log.verifyMode || 1, // 1 = fingerprint, 15 = face, etc.
        name: log.name || log.userName || '', // Include name if available
      }));

      console.log(`Fetched ${records.length} attendance records from device`);
      return records;
    } catch (error: any) {
      console.error("Error fetching attendance from device:", error?.message || error);
      
      // Try to disconnect if connection was established
      if (device) {
        try {
          await device.disconnect();
        } catch (e) {
          // Ignore disconnect errors
        }
      }
      
      return [];
    }
  }

  /**
   * Add user to the device
   */
  async addUserToDevice(userId: string, name: string): Promise<boolean> {
    let device = null;
    try {
      device = await this.createConnection();
      
      // Convert userId to number for device UID
      // Extract numeric part if userId contains non-numeric characters
      const numericId = parseInt(userId.replace(/\D/g, '')) || 0;
      
      if (numericId === 0) {
        throw new Error(`Invalid user ID: ${userId}. Must contain numeric characters.`);
      }
      
      // Set user on the device
      // Parameters: uid (number), userid (string), password (string), name (string), role (number), cardno (string)
      await device.setUser(numericId, userId, '', name, 0, '');
      
      await device.disconnect();
      
      console.log(`Successfully added user ${name} with ID ${userId} (UID: ${numericId}) to device`);
      return true;
    } catch (error: any) {
      console.error("Error adding user to device:", error?.message || error);
      
      if (device) {
        try {
          await device.disconnect();
        } catch (e) {
          // Ignore disconnect errors
        }
      }
      
      return false;
    }
  }

  /**
   * Remove user from the device
   */
  async removeUserFromDevice(userId: string): Promise<boolean> {
    let device = null;
    try {
      device = await this.createConnection();
      
      // Convert userId to number for device UID
      const numericId = parseInt(userId.replace(/\D/g, '')) || 0;
      
      if (numericId === 0) {
        throw new Error(`Invalid user ID: ${userId}. Must contain numeric characters.`);
      }
      
      // Delete user from the device
      await device.deleteUser(numericId);
      
      await device.disconnect();
      
      console.log(`Successfully removed user ${userId} (UID: ${numericId}) from device`);
      return true;
    } catch (error: any) {
      console.error("Error removing user from device:", error?.message || error);
      
      if (device) {
        try {
          await device.disconnect();
        } catch (e) {
          // Ignore disconnect errors
        }
      }
      
      return false;
    }
  }

  /**
   * Clear all attendance records from the device (after syncing)
   */
  async clearAttendanceRecords(): Promise<boolean> {
    let device = null;
    try {
      device = await this.createConnection();
      
      // Clear attendance log from the device
      await device.clearAttendanceLog();
      
      await device.disconnect();
      
      console.log("Successfully cleared attendance records from device");
      return true;
    } catch (error: any) {
      console.error("Error clearing attendance records:", error?.message || error);
      
      if (device) {
        try {
          await device.disconnect();
        } catch (e) {
          // Ignore disconnect errors
        }
      }
      
      return false;
    }
  }

  /**
   * Get device configuration info
   */
  getDeviceInfo() {
    return {
      deviceId: this.deviceId,
      ipAddress: this.deviceIp,
      port: this.devicePort,
      deviceName: "Biometric Device",
    };
  }

  /**
   * Run comprehensive diagnostics on device connectivity
   */
  async runDiagnostics(): Promise<{
    configured: boolean;
    configDetails: any;
    connectivity: {
      canConnect: boolean;
      responseTime?: number;
      error?: string;
    };
    deviceInfo?: {
      firmwareVersion?: string;
      serialNumber?: string;
    };
    recommendations: string[];
  }> {
    const diagnostics: any = {
      configured: true,
      configDetails: {
        ip: this.deviceIp,
        port: this.devicePort,
        timeout: this.timeout,
      },
      connectivity: {
        canConnect: false,
      },
      recommendations: [],
    };

    // Check configuration
    if (!this.deviceIp || this.deviceIp === "192.168.1.201") {
      diagnostics.configured = false;
        diagnostics.recommendations.push(
          "Biometric device IP environment variable not set or using default value. Please configure BIOMETRIC_DEVICE_IP (or legacy ZKTECO_DEVICE_IP) with the actual device IP address."
        );
    }

    // Test connectivity
    const startTime = Date.now();
    let device = null;
    
    try {
      device = await this.createConnection();
      const responseTime = Date.now() - startTime;
      
      diagnostics.connectivity.canConnect = true;
      diagnostics.connectivity.responseTime = responseTime;
      
      // Get device info if connected
      try {
        const info = await device.getInfo();
        diagnostics.deviceInfo = {
          firmwareVersion: info?.version || "Unknown",
          serialNumber: info?.serialNumber || "Unknown",
        };
        diagnostics.recommendations.push("Device is online and responding normally.");
      } catch (infoError) {
        diagnostics.recommendations.push(
          "Connected to device but failed to retrieve device information. The device may be in use or experiencing issues."
        );
      }
      
      await device.disconnect();
    } catch (error: any) {
      diagnostics.connectivity.canConnect = false;
      // Extract error message from ZKError object structure
      const extractedError = error?.err?.message || error?.message || (error?.toString ? error.toString() : String(error));
      diagnostics.connectivity.error = extractedError;
      
      // Analyze error and provide recommendations
      const errorMsg = extractedError.toLowerCase();
      
      if (errorMsg.includes('timeout')) {
        diagnostics.recommendations.push(
          "Connection timeout - Device may be powered off, on a different network, or behind a firewall.",
          "Check: 1) Device is powered on, 2) IP address is correct, 3) Device is on same network or accessible via VPN, 4) Firewall allows UDP port " + this.devicePort
        );
      } else if (errorMsg.includes('network') || errorMsg.includes('econnrefused')) {
        diagnostics.recommendations.push(
          "Network error - Cannot reach device at " + this.deviceIp + ":" + this.devicePort,
          "Verify the device IP address and ensure network connectivity."
        );
      } else {
        diagnostics.recommendations.push(
          "Unknown error: " + diagnostics.connectivity.error,
          "Check device status, network configuration, and firewall settings."
        );
      }
      
      // Cloud environment recommendations
      if (this.deviceIp.startsWith('10.') || this.deviceIp.startsWith('192.168.') || this.deviceIp.startsWith('172.')) {
        diagnostics.recommendations.push(
          "Note: Device is on a private network (" + this.deviceIp + "). Cloud environments may not have direct access to private networks.",
          "Consider: 1) Setting up a VPN tunnel, 2) Deploying on a server within the same network, 3) Using a public IP with port forwarding."
        );
      }
    }

    return diagnostics;
  }
}

export const zktecoService = new ZKTecoService();
