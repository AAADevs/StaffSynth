/**
 * Per-device ZKTeco operations — ported from staffsynth-front zkteco-service.ts
 */

import ZKLib from "node-zklib";
import logger from "../common/logger";
import {
  DEFAULT_COMPANY_TIMEZONE,
  parseDeviceLocalTimeString,
} from "../common/company-time";

export interface ZkDeviceConfig {
  ip: string;
  port: number;
  timeout?: number;
  deviceType?: string;
}

export class ZktecoOpsService {
  async withConnection<T>(
    config: ZkDeviceConfig,
    fn: (zk: any) => Promise<T>,
  ): Promise<T> {
    const timeout = config.timeout ?? 10000;
    const zk = new ZKLib(config.ip, config.port, timeout, 4000);
    try {
      await zk.createSocket();
      return await fn(zk);
    } finally {
      try {
        await zk.disconnect();
      } catch {
        // ignore
      }
    }
  }

  async testConnection(config: ZkDeviceConfig) {
    const start = Date.now();
    try {
      const result = await this.withConnection(config, async (zk) => {
        const info = await zk.getInfo();
        const { data: logs } = await zk.getAttendances();
        return { info, logsCount: logs?.length ?? 0 };
      });
      return {
        success: true,
        message: "Device connection successful",
        details: {
          ip: config.ip,
          port: config.port,
          connectionTimeMs: Date.now() - start,
          logsCount: result.logsCount,
          firmwareVersion: result.info?.version,
        },
      };
    } catch (error: any) {
      return {
        success: false,
        message: error?.message ?? "Connection failed",
        details: {
          ip: config.ip,
          port: config.port,
          connectionTimeMs: Date.now() - start,
          errorType: error?.name,
        },
      };
    }
  }

  async fetchAttendanceRecords(
    config: ZkDeviceConfig,
    timezone: string = DEFAULT_COMPANY_TIMEZONE,
  ) {
    return this.withConnection(config, async (zk) => {
      const { data: logs } = await zk.getAttendances();
      if (!logs?.length) return [];
      return logs.map((log: any) => {
        const rawTime = log.recordTime?.toString() || "";
        const parsed = parseDeviceLocalTimeString(rawTime, timezone);
        return {
          biometricUserId: String(
            log.deviceUserId ?? log.userId ?? log.uid ?? "",
          ),
          timestamp: parsed ?? new Date(NaN),
          verifyMode: log.verifyMode ?? 1,
          name: log.name ?? log.userName ?? "",
        };
      });
    });
  }

  async addUserToDevice(
    config: ZkDeviceConfig,
    userId: string,
    name: string,
  ): Promise<boolean> {
    const numericId = parseInt(userId.replace(/\D/g, ""), 10) || 0;
    if (!numericId) throw new Error(`Invalid user ID: ${userId}`);

    return this.withConnection(config, async (zk) => {
      await zk.setUser(numericId, userId, "", name, 0, "");
      logger.info(`Added user ${name} (${userId}) to device ${config.ip}`);
      return true;
    });
  }

  async removeUserFromDevice(
    config: ZkDeviceConfig,
    userId: string,
  ): Promise<boolean> {
    const numericId = parseInt(userId.replace(/\D/g, ""), 10) || 0;
    if (!numericId) throw new Error(`Invalid user ID: ${userId}`);

    return this.withConnection(config, async (zk) => {
      await zk.deleteUser(numericId);
      return true;
    });
  }

  async runDiagnostics(config: ZkDeviceConfig) {
    const start = Date.now();
    const recommendations: string[] = [];
    try {
      const info = await this.withConnection(config, async (zk) => zk.getInfo());
      const responseTime = Date.now() - start;
      if (responseTime > 5000) {
        recommendations.push("Device response time is slow (>5s)");
      }
      return {
        configured: true,
        configDetails: {
          ip: config.ip,
          port: config.port,
          timeout: config.timeout ?? 10000,
        },
        connectivity: { canConnect: true, responseTime },
        deviceInfo: {
          firmwareVersion: info?.version ?? "Unknown",
          serialNumber: info?.serialNumber,
        },
        recommendations,
      };
    } catch (error: any) {
      recommendations.push("Check device IP, port, and network connectivity");
      return {
        configured: true,
        configDetails: { ip: config.ip, port: config.port },
        connectivity: {
          canConnect: false,
          error: error?.message ?? "Connection failed",
        },
        deviceInfo: null,
        recommendations,
      };
    }
  }
}

export const zktecoOps = new ZktecoOpsService();
