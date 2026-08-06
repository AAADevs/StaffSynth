/**
 * Biometric device manager — ported from staffsynth-front device routes
 */

import { createHash } from "crypto";
import { prisma } from "../../src/services/prisma.service";
import { zktecoOps } from "../../src/device/zkteco-ops.service";
import { zkService } from "../../src/services/zk.service";
import { ingestPunchBatch } from "../../src/attendance/punch-ingestion.service";
import { coerceDevicePunchInstant } from "../../src/common/company-time";
import { runNightlyReconciliation } from "../../src/attendance/attendance-reconciliation.service";
import {
  isInitialImportMode,
  notifyInitialImportSummary,
} from "../../src/attendance/sync-notify-policy.service";
import logger from "../../src/common/logger";
import { subDays } from "date-fns";

function deviceConfig(device: { ip: string; port: number; timeout?: number | null }) {
  return { ip: device.ip, port: device.port, timeout: device.timeout ?? 10000 };
}

export class DeviceManagerService {
  async getDiagnostics(tenantId: string) {
    const [devices, settings, employees] = await Promise.all([
      prisma.device.findMany({ where: { tenantId } }),
      prisma.tenantSetting.findUnique({ where: { tenantId } }),
      prisma.employee.findMany({ where: { tenantId, status: "active", deletedAt: null } }),
    ]);

    const activeDevice = devices.find((d) => d.isActive) ?? devices[0];
    if (!activeDevice) {
      return {
        configured: false,
        configDetails: null,
        connectivity: {
          canConnect: false,
          error: "No active biometric device found for this company",
        },
        deviceInfo: null,
        staticIpValidation: {
          enabled: false,
          status: "NOT_CONFIGURED",
          message: "No device configured",
        },
        lastRejectedSync: null,
        lastSuccessfulTcpHandshake: null,
        employeeMapping: {
          completeness: 0,
          totalEmployees: 0,
          employeesWithBiometricId: 0,
          unmappedLogsCount: 0,
        },
        schedulerHealth: {
          isRunning: false,
          lastRealtimeSync: null,
          lastScheduledSync: null,
          devicesInRealtimeMode: 0,
          devicesInScheduledMode: 0,
          devicesInManualMode: 0,
        },
        recommendations: [
          "No active biometric device configured for this company",
        ],
      };
    }

    const diag = await zktecoOps.runDiagnostics(deviceConfig(activeDevice));
    const mapped = employees.filter(
      (e) => e.biometricId || e.deviceUserId,
    ).length;
    const unmappedLogsCount = await prisma.rawPunch.count({
      where: {
        tenantId,
        OR: [
          { rejectedReason: "NO_EMPLOYEE_MAPPING" },
          { isValid: false, employeeId: "" },
        ],
        receivedAt: { gte: subDays(new Date(), 7) },
      },
    });

    const lastFailed = await prisma.deviceSyncLog.findFirst({
      where: { tenantId, deviceId: activeDevice.id, status: "failed" },
      orderBy: { startedAt: "desc" },
    });

    const allowedIps = settings?.allowedStaticIps ?? [];
    const deviceIp = activeDevice.ip;
    const staticStatus =
      allowedIps.length === 0
        ? "NOT_CONFIGURED"
        : allowedIps.includes(deviceIp)
          ? "VALID"
          : "INVALID";

    return {
      configured: true,
      configDetails: {
        ip: activeDevice.ip,
        port: activeDevice.port,
        deviceName: activeDevice.name,
        deviceId: activeDevice.id,
        syncMode: activeDevice.syncMode,
        syncInterval: activeDevice.syncInterval,
      },
      connectivity: diag.connectivity,
      deviceInfo: diag.deviceInfo,
      staticIpValidation: {
        enabled: allowedIps.length > 0,
        configuredIps: allowedIps,
        deviceIp,
        status: staticStatus,
        message:
          staticStatus === "VALID"
            ? "Device IP matches allowed static IPs"
            : staticStatus === "INVALID"
              ? "Device IP not in allowed static IPs list"
              : "Static IP validation not configured",
      },
      lastRejectedSync: lastFailed
        ? {
            timestamp: lastFailed.completedAt ?? lastFailed.startedAt,
            reason: lastFailed.errorMessage,
            syncType: lastFailed.syncType,
            recordsProcessed: lastFailed.recordsProcessed,
            recordsFailed: lastFailed.recordsFailed,
          }
        : null,
      lastSuccessfulTcpHandshake: activeDevice.lastOnline
        ? {
            timestamp: activeDevice.lastOnline,
            connectionStatus: activeDevice.connectionStatus,
            isOnline: true,
          }
        : null,
      employeeMapping: {
        completeness:
          employees.length > 0
            ? Math.round((mapped / employees.length) * 100)
            : 0,
        totalEmployees: employees.length,
        employeesWithBiometricId: mapped,
        unmappedLogsCount,
      },
      schedulerHealth: {
        isRunning: true,
        lastRealtimeSync: null,
        lastScheduledSync: null,
        devicesInRealtimeMode: devices.filter((d) => d.syncMode === "realtime")
          .length,
        devicesInScheduledMode: devices.filter(
          (d) => d.syncMode === "scheduled",
        ).length,
        devicesInManualMode: devices.filter((d) => d.syncMode === "manual")
          .length,
        realtimeIntervalSeconds: 30,
        scheduledCheckIntervalSeconds: 60,
      },
      deviceLogHealth: await this.getDeviceLogHealth(tenantId),
      recommendations: diag.recommendations,
    };
  }

  private async getDeviceLogHealth(tenantId: string) {
    const since24h = subDays(new Date(), 1);
    const since7d = subDays(new Date(), 7);
    const [last, logs24h, logs7d] = await Promise.all([
      prisma.rawPunch.findFirst({
        where: { tenantId },
        orderBy: { timestamp: "desc" },
      }),
      prisma.rawPunch.count({
        where: { tenantId, receivedAt: { gte: since24h } },
      }),
      prisma.rawPunch.count({
        where: { tenantId, receivedAt: { gte: since7d } },
      }),
    ]);
    const stalenessHours = last
      ? (Date.now() - last.timestamp.getTime()) / 3_600_000
      : null;
    return {
      lastLogAt: last?.timestamp ?? null,
      lastLogReceivedAt: last?.receivedAt ?? null,
      logsLast24h: logs24h,
      logsLast7d: logs7d,
      logStalenessHours: stalenessHours,
    };
  }

  async getEmployeeSyncStatus(tenantId: string) {
    const [employees, devices] = await Promise.all([
      prisma.employee.findMany({
        where: { tenantId, status: "active", deletedAt: null },
        orderBy: { firstName: "asc" },
      }),
      prisma.device.findMany({ where: { tenantId, isActive: true } }),
    ]);
    const hasActiveDevice = devices.length > 0;

    const lastPunches = await prisma.rawPunch.groupBy({
      by: ["employeeId"],
      where: { tenantId, employeeId: { not: "" } },
      _max: { timestamp: true },
    });
    const lastByEmployee = new Map(
      lastPunches.map((p) => [p.employeeId, p._max.timestamp]),
    );

    return employees.map((emp) => ({
      id: emp.id,
      employeeId: emp.employeeId,
      firstName: emp.firstName,
      lastName: emp.lastName,
      biometricId: emp.biometricId ?? emp.deviceUserId ?? null,
      isSynced: hasActiveDevice && !!(emp.biometricId || emp.deviceUserId),
      hasUsedDevice: lastByEmployee.has(emp.id),
      lastAttendanceDate: lastByEmployee.get(emp.id) ?? null,
    }));
  }

  async addUserToDevice(
    tenantId: string,
    body: {
      userId: string;
      name: string;
      employeeId?: string;
      deviceId?: string;
    },
  ) {
    const device = body.deviceId
      ? await prisma.device.findFirst({
          where: { id: body.deviceId, tenantId },
        })
      : await prisma.device.findFirst({ where: { tenantId, isActive: true } });

    if (!device) {
      throw new Error("No active device configured");
    }

    const records = await zktecoOps.fetchAttendanceRecords(deviceConfig(device));
    const exists = records.some(
      (r: { biometricUserId: string }) => r.biometricUserId === body.userId,
    );
    if (exists) {
      return {
        success: false,
        message: "User already exists on device",
        alreadyExists: true,
      };
    }

    await zktecoOps.addUserToDevice(
      deviceConfig(device),
      body.userId,
      body.name,
    );

    if (body.employeeId) {
      await prisma.employee.updateMany({
        where: { id: body.employeeId, tenantId },
        data: {
          biometricId: body.userId,
          deviceUserId: body.userId,
        },
      });
    }

    return { success: true, message: "User added to device successfully" };
  }

  async removeUserFromDevice(
    tenantId: string,
    userId: string,
    deviceId?: string,
  ) {
    const device = deviceId
      ? await prisma.device.findFirst({ where: { id: deviceId, tenantId } })
      : await prisma.device.findFirst({ where: { tenantId, isActive: true } });
    if (!device) throw new Error("No device configured");

    await zktecoOps.removeUserFromDevice(deviceConfig(device), userId);
    return { success: true, message: "User removed from device successfully" };
  }

  async syncUsersFromLogs(tenantId: string) {
    const device = await prisma.device.findFirst({
      where: { tenantId, isActive: true },
    });
    if (!device) throw new Error("No active device configured");

    const logs = await zktecoOps.fetchAttendanceRecords(deviceConfig(device));
    const userMap = new Map<string, string>();
    for (const log of logs) {
      if (log.biometricUserId && !userMap.has(log.biometricUserId)) {
        userMap.set(log.biometricUserId, log.name || log.biometricUserId);
      }
    }

    const employees = await prisma.employee.findMany({ where: { tenantId, deletedAt: null } });
    let matched = 0;
    let updated = 0;
    const errors: string[] = [];

    for (const [bioId, name] of userMap) {
      const emp =
        employees.find((e) => e.biometricId === bioId) ??
        employees.find((e) => e.employeeId === bioId) ??
        employees.find(
          (e) =>
            e.firstName.toLowerCase() === name.toLowerCase() ||
            `${e.firstName} ${e.lastName}`.toLowerCase() ===
              name.toLowerCase(),
        );
      if (emp) {
        matched++;
        if (!emp.biometricId && !emp.deviceUserId) {
          await prisma.employee.update({
            where: { id: emp.id },
            data: { biometricId: bioId, deviceUserId: bioId },
          });
          updated++;
        }
      }
    }

    return {
      success: true,
      message: `Synced ${updated} employees from device logs`,
      matched,
      updated,
      totalDeviceUsers: userMap.size,
      errors: errors.length ? errors : undefined,
    };
  }

  async syncEmployeesFromDevice(tenantId: string) {
    const device = await prisma.device.findFirst({
      where: { tenantId, isActive: true },
    });
    if (!device) throw new Error("No active device configured");

    const logs = await zktecoOps.fetchAttendanceRecords(deviceConfig(device));
    const userMap = new Map<string, string>();
    for (const log of logs) {
      if (log.biometricUserId) {
        userMap.set(log.biometricUserId, log.name || `User ${log.biometricUserId}`);
      }
    }

    const employees = await prisma.employee.findMany({ where: { tenantId, deletedAt: null } });
    const settings = await prisma.tenantSetting.findUnique({
      where: { tenantId },
    });
    const defaultDept = await prisma.department.findFirst({
      where: { tenantId },
    });
    const defaultShift = await prisma.shift.findFirst({ where: { tenantId } });

    let created = 0;
    let updated = 0;
    let skipped = 0;
    const errors: string[] = [];

    for (const [bioId, name] of userMap) {
      const existing = employees.find(
        (e) =>
          e.biometricId === bioId ||
          e.deviceUserId === bioId ||
          e.employeeId === bioId,
      );
      if (existing) {
        if (!existing.biometricId) {
          await prisma.employee.update({
            where: { id: existing.id },
            data: { biometricId: bioId, deviceUserId: bioId },
          });
          updated++;
        } else {
          skipped++;
        }
        continue;
      }

      if (!defaultDept || !defaultShift) {
        errors.push("Missing default department or shift for new employees");
        break;
      }

      const parts = name.split(" ");
      const empCode = `EMP${String(employees.length + created + 1).padStart(4, "0")}`;
      await prisma.employee.create({
        data: {
          tenantId,
          employeeId: bioId.length <= 10 ? bioId : empCode,
          firstName: parts[0] || name,
          lastName: parts.slice(1).join(" ") || "",
          biometricId: bioId,
          deviceUserId: bioId,
          departmentId: defaultDept.id,
          shiftId: defaultShift.id,
          status: "active",
          currency: settings?.currency ?? "PKR",
        },
      });
      created++;
    }

    return {
      success: true,
      message: `Sync completed: ${created} created, ${updated} updated, ${skipped} skipped`,
      created,
      updated,
      skipped,
      totalDeviceUsers: userMap.size,
      errors: errors.length ? errors : undefined,
    };
  }

  async testConnection(tenantId: string, deviceId: string) {
    const device = await prisma.device.findFirst({
      where: { id: deviceId, tenantId },
    });
    if (!device) throw new Error("Device not found");

    const result = await zktecoOps.testConnection(deviceConfig(device));
    await prisma.device.update({
      where: { id: deviceId },
      data: {
        lastOnline: result.success ? new Date() : device.lastOnline,
        connectionStatus: result.success ? "online" : "offline",
        firmwareVersion:
          (result.details as any)?.firmwareVersion ?? device.firmwareVersion,
        lastSyncError: result.success ? null : result.message,
      },
    });
    return result;
  }

  async getDeviceStatus(tenantId: string, deviceId: string) {
    const device = await prisma.device.findFirst({
      where: { id: deviceId, tenantId },
    });
    if (!device) throw new Error("Device not found");
    const result = await zktecoOps.testConnection(deviceConfig(device));
    return { isOnline: result.success, message: result.message };
  }

  async getSyncLogs(tenantId: string, deviceId: string, limit = 100) {
    const device = await prisma.device.findFirst({
      where: { id: deviceId, tenantId },
    });
    if (!device) throw new Error("Device not found");

    return prisma.deviceSyncLog.findMany({
      where: { tenantId, deviceId },
      orderBy: { startedAt: "desc" },
      take: limit,
    });
  }

  async uploadLogs(
    tenantId: string,
    deviceId: string,
    logs: any[],
    timezone: string,
    options?: { finalize?: boolean },
  ) {
    const device = await prisma.device.findFirst({
      where: { id: deviceId, tenantId },
    });
    if (!device) throw new Error("Device not found");

    const settings = await prisma.tenantSetting.findUnique({
      where: { tenantId },
    });
    const inputs = [];
    const errors: string[] = [];

    for (let i = 0; i < logs.length; i++) {
      const log = logs[i];
      const deviceUserId = String(
        log.deviceUserId ??
          log.biometricId ??
          log.UserID ??
          log.userId ??
          "",
      );
      const timeRaw =
        log.punchTimeUTC ?? log.timestamp ?? log.LogTime ?? log.time;
      const direction = String(
        log.direction ?? log.punchType ?? log.Type ?? "",
      ).toUpperCase();

      if (!deviceUserId) {
        errors.push(`Row ${i + 1}: Missing deviceUserId`);
        continue;
      }
      if (!timeRaw) {
        errors.push(`Row ${i + 1}: Missing punch time`);
        continue;
      }

      let punchTimeUTC: Date | null = null;
      if (log.punchTimeUTC != null) {
        const raw = log.punchTimeUTC;
        punchTimeUTC =
          raw instanceof Date ? new Date(raw.getTime()) : new Date(String(raw));
        if (isNaN(punchTimeUTC.getTime())) punchTimeUTC = null;
      } else {
        punchTimeUTC = coerceDevicePunchInstant(timeRaw, timezone);
      }
      if (!punchTimeUTC) {
        errors.push(`Row ${i + 1}: Invalid punch time`);
        continue;
      }

      inputs.push({
        tenantId,
        deviceId: device.id,
        deviceUserId,
        punchTimeUTC,
        deviceName: device.name,
        punchType: direction === "OUT" ? 1 : 0,
        source: "csv_upload" as const,
      });
    }

    if (!inputs.length) {
      throw new Error("No valid logs to import");
    }

    const finalize = options?.finalize !== false;
    const initialImport = finalize ? await isInitialImportMode(tenantId) : false;
    const result = await ingestPunchBatch(inputs, settings ?? undefined);

    if (finalize) {
      await runNightlyReconciliation(tenantId, 7).catch(() => undefined);

      if (initialImport && result.successful > 0) {
        await notifyInitialImportSummary(tenantId, {
          source: "csv_upload",
          deviceId: device.id,
          deviceName: device.name,
          processed: result.successful,
          failed: result.failed,
          skipped: result.duplicates + (logs.length - inputs.length),
        });
      } else if (initialImport && result.successful === 0 && result.total > 0) {
        await notifyInitialImportSummary(tenantId, {
          source: "csv_upload",
          deviceId: device.id,
          deviceName: device.name,
          processed: 0,
          failed: result.failed,
          skipped: result.total,
        });
      }
    }

    return {
      success: true,
      imported: result.successful,
      duplicates: result.duplicates,
      failed: result.failed,
      total: result.total,
      skipped: logs.length - inputs.length,
      batchSize: inputs.length,
      finalized: finalize,
      errors: errors.length ? errors.slice(0, 10) : undefined,
    };
  }

  async downloadLogsCsv(tenantId: string, deviceId: string): Promise<string> {
    const device = await prisma.device.findFirst({
      where: { id: deviceId, tenantId },
    });
    if (!device) throw new Error("Device not found");

    const punches = await prisma.rawPunch.findMany({
      where: { tenantId, deviceId },
      orderBy: { timestamp: "desc" },
      take: 5000,
    });

    const header =
      "Biometric ID,Punch Time (UTC),Type,Device ID,Work Date,Created At\n";
    const rows = punches
      .map((p) =>
        [
          p.deviceUserId,
          p.timestamp.toISOString(),
          p.punchType === 1 ? "OUT" : "IN",
          device.id,
          p.timestamp.toISOString().slice(0, 10),
          p.receivedAt.toISOString(),
        ].join(","),
      )
      .join("\n");
    return header + rows;
  }

  async logSyncStart(deviceId: string, tenantId: string, syncType: string) {
    return prisma.deviceSyncLog.create({
      data: { deviceId, tenantId, syncType, status: "running" },
    });
  }

  async logSyncComplete(
    logId: string,
    data: {
      status: string;
      recordsProcessed: number;
      recordsCreated?: number;
      recordsFailed?: number;
      errorMessage?: string;
      startedAt: Date;
    },
  ) {
    const duration = Date.now() - data.startedAt.getTime();
    return prisma.deviceSyncLog.update({
      where: { id: logId },
      data: {
        status: data.status,
        recordsProcessed: data.recordsProcessed,
        recordsCreated: data.recordsCreated ?? 0,
        recordsFailed: data.recordsFailed ?? 0,
        errorMessage: data.errorMessage,
        completedAt: new Date(),
        duration,
      },
    });
  }

  hashPunch(deviceUserId: string, timestamp: Date, tenantId: string) {
    return createHash("sha256")
      .update(`${tenantId}:${deviceUserId}:${timestamp.toISOString()}`)
      .digest("hex");
  }
}

export const deviceManagerService = new DeviceManagerService();
