import ZKLib from "node-zklib";
import { prisma } from "./prisma.service";
import { socketService } from "./socket.service";
import { AttendanceService } from "../../modules/attendance/attendance.service";
import logger from "../common/logger";
import {
  buildEmployeeDeviceMap,
  extractDeviceUserId,
  parseDeviceRecordTime,
} from "../attendance/employee-device-resolve";
import {
  isInitialImportMode,
  notifyInitialImportSummary,
} from "../attendance/sync-notify-policy.service";

const attendanceService = new AttendanceService();

export class ZKService {
  private static instance: ZKService;

  private constructor() {}

  public static getInstance(): ZKService {
    if (!ZKService.instance) {
      ZKService.instance = new ZKService();
    }
    return ZKService.instance;
  }

  public async fetchAttendance(deviceId: string) {
    const device = await prisma.device.findUnique({
      where: { id: deviceId },
      include: { tenant: true },
    });

    if (!device || !device.isActive) {
      logger.warn(`Device ${deviceId} not found or inactive.`);
      return;
    }

    socketService.emitToTenant(device.tenantId, "sync_status", {
      status: "connecting",
      message: `Connecting to ${device.name}...`,
    });

    const settings = await prisma.tenantSetting.findUnique({
      where: { tenantId: device.tenantId },
    });

    const zkInstance = new ZKLib(device.ip, device.port, 10000, 4000);
    const initialImport = await isInitialImportMode(device.tenantId);
    let syncLogId: string | null = null;
    const syncStartedAt = new Date();

    try {
      const syncLog = await prisma.deviceSyncLog.create({
        data: {
          deviceId,
          tenantId: device.tenantId,
          syncType: initialImport ? "initial_import" : "attendance",
          status: "running",
        },
      });
      syncLogId = syncLog.id;

      await zkInstance.createSocket();

      const { data: logs } = await zkInstance.getAttendances();

      if (!logs || logs.length === 0) {
        if (syncLogId) {
          await prisma.deviceSyncLog.update({
            where: { id: syncLogId },
            data: {
              status: "success",
              recordsProcessed: 0,
              completedAt: new Date(),
              duration: Date.now() - syncStartedAt.getTime(),
            },
          });
        }
        socketService.emitToTenant(device.tenantId, "sync_status", {
          status: "completed",
          message: "No new logs found on device.",
        });
        return;
      }

      socketService.emitToTenant(device.tenantId, "sync_status", {
        status: "fetching",
        message: "Downloading logs from device...",
      });

      const typedLogs = logs as Array<Record<string, unknown>>;
      const deviceUserIds: string[] = Array.from(
        new Set(
          typedLogs
            .map((log) => extractDeviceUserId(log))
            .filter((id) => id.length > 0),
        ),
      );

      const employees = await prisma.employee.findMany({
        where: {
          tenantId: device.tenantId,
          deletedAt: null,
          OR: [
            { deviceUserId: { in: deviceUserIds } },
            { biometricId: { in: deviceUserIds } },
          ],
        },
        select: { id: true, deviceUserId: true, biometricId: true },
      });

      const employeeMap = buildEmployeeDeviceMap(employees);

      let newFromDevice = 0;
      let skippedFromDevice = 0;
      for (const log of logs) {
        const deviceUserId = extractDeviceUserId(log as Record<string, unknown>);
        if (!deviceUserId) continue;

        const timezone = settings?.timezone ?? "Asia/Karachi";
        const timestamp = parseDeviceRecordTime(
          log as Record<string, unknown>,
          timezone,
        );
        if (isNaN(timestamp.getTime())) continue;

        const employeeId = employeeMap.get(deviceUserId) ?? "";
        const hasEmployee = Boolean(employeeId);

        const punchKey = {
          deviceUserId_timestamp_tenantId: {
            deviceUserId,
            timestamp,
            tenantId: device.tenantId,
          },
        };
        const existingPunch = await prisma.rawPunch.findUnique({
          where: punchKey,
          select: { id: true, employeeId: true, isProcessed: true },
        });

        if (existingPunch) {
          skippedFromDevice++;
          const needsEmployeeLink =
            hasEmployee &&
            (!existingPunch.employeeId || existingPunch.employeeId === "");

          if (needsEmployeeLink) {
            await prisma.rawPunch.update({
              where: punchKey,
              data: {
                employeeId,
                isValid: true,
                rejectedReason: null,
                isProcessed: false,
                deviceId: device.id,
                deviceName: device.name,
                punchType: (log as { state?: number }).state ?? 0,
              },
            });
          } else {
            await prisma.rawPunch.update({
              where: punchKey,
              data: {
                deviceId: device.id,
                deviceName: device.name,
                punchType: (log as { state?: number }).state ?? 0,
              },
            });
          }
          continue;
        }

        await prisma.rawPunch.create({
          data: {
            employeeId,
            deviceUserId,
            timestamp,
            deviceId: device.id,
            deviceName: device.name,
            tenantId: device.tenantId,
            punchType: (log as { state?: number }).state ?? 0,
            isProcessed: false,
            isValid: hasEmployee,
            rejectedReason: hasEmployee ? null : "NO_EMPLOYEE_MAPPING",
          },
        });
        newFromDevice++;
      }

      // Re-link punches that were stored without an employee mapping
      const orphans = await prisma.rawPunch.findMany({
        where: {
          tenantId: device.tenantId,
          employeeId: "",
        },
      });

      for (const punch of orphans) {
        const matchedEmployeeId = employeeMap.get(punch.deviceUserId);
        if (!matchedEmployeeId) continue;

        await prisma.rawPunch.update({
          where: { id: punch.id },
          data: {
            employeeId: matchedEmployeeId,
            isValid: true,
            rejectedReason: null,
            isProcessed: false,
          },
        });
      }

      const unprocessedPunches = await prisma.rawPunch.findMany({
        where: {
          tenantId: device.tenantId,
          isProcessed: false,
          employeeId: { not: "" },
        },
        orderBy: { timestamp: "asc" },
      });

      const total = unprocessedPunches.length;
      let processedCount = 0;
      let failedCount = 0;

      for (let i = 0; i < total; i++) {
        const punch = unprocessedPunches[i];

        try {
          const result = await attendanceService.processRawPunch(
            { ...punch, deviceId: punch.deviceId ?? device.id },
            settings,
          );
          if (result.success) processedCount++;
          else failedCount++;
        } catch {
          failedCount++;
        }

        const currentCount = i + 1;
        const progress = Math.round((currentCount / total) * 100);
        if (currentCount % 5 === 0 || currentCount === total) {
          socketService.emitToTenant(device.tenantId, "sync_progress", {
            progress,
            current: currentCount,
            total,
          });
        }
        await new Promise((res) => setTimeout(res, 20));
      }

      if (syncLogId) {
        await prisma.deviceSyncLog.update({
          where: { id: syncLogId },
          data: {
            status:
              failedCount > 0 && processedCount === 0 ? "failed" : "success",
            recordsProcessed: total,
            recordsCreated: processedCount,
            recordsUpdated: skippedFromDevice,
            recordsFailed: failedCount,
            details: {
              deviceLogsFetched: logs.length,
              newFromDevice,
              alreadyMapped: skippedFromDevice,
            },
            completedAt: new Date(),
            duration: Date.now() - syncStartedAt.getTime(),
          },
        });
      }

      if (initialImport && processedCount > 0) {
        await notifyInitialImportSummary(device.tenantId, {
          source: "device_sync",
          deviceId: device.id,
          deviceName: device.name,
          processed: processedCount,
          failed: failedCount,
          skipped: skippedFromDevice,
        });
      }

      await prisma.device.update({
        where: { id: deviceId },
        data: { lastOnline: new Date(), lastSyncError: null },
      });

      const unmappedCount = await prisma.rawPunch.count({
        where: {
          tenantId: device.tenantId,
          employeeId: "",
        },
      });

      socketService.emitToTenant(device.tenantId, "sync_status", {
        status: "completed",
        message:
          unmappedCount > 0
            ? `Sync finished. Processed ${total} punches. ${unmappedCount} punch(es) have no employee mapping — set biometricId on employees.`
            : `Sync finished! Processed ${total} records.`,
      });

      logger.info(
        `Device sync ${device.name}: new=${newFromDevice}, skipped=${skippedFromDevice}, processed=${total}, unmapped=${unmappedCount}`,
      );
    } catch (error) {
      logger.error(`Error connecting to device ${device.name}:`, error);
      if (syncLogId) {
        await prisma.deviceSyncLog
          .update({
            where: { id: syncLogId },
            data: {
              status: "failed",
              recordsProcessed: 0,
              recordsFailed: 0,
              errorMessage:
                error instanceof Error ? error.message : "Sync failed",
              completedAt: new Date(),
              duration: Date.now() - syncStartedAt.getTime(),
            },
          })
          .catch(() => undefined);
      }
      await prisma.device
        .update({
          where: { id: deviceId },
          data: {
            lastSyncError:
              error instanceof Error ? error.message : "Sync failed",
          },
        })
        .catch(() => undefined);

      socketService.emitToTenant(device.tenantId, "sync_status", {
        status: "error",
        message:
          error instanceof Error ? error.message : "Device sync failed",
      });
    } finally {
      try {
        await zkInstance.disconnect();
      } catch {
        // Ignore disconnect errors
      }
    }
  }
}

export const zkService = ZKService.getInstance();
