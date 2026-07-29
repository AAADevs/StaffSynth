/**
 * Admin attendance ops — ported from staffsynth-front admin routes
 */

import { prisma } from "../services/prisma.service";
import { AttendanceStatus } from "@prisma/client";
import { Decimal } from "@prisma/client/runtime/library";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import {
  correctWallClockMisstoredUtcInstant,
  companyTodayKey,
  isLikelyWallClockStoredAsUtc,
  parseCompanyLocalDateTime,
} from "../common/company-time";
import { subDays } from "date-fns";
import { runNightlyReconciliation } from "./attendance-reconciliation.service";
import logger from "../common/logger";
import { resolveEmployeeByDeviceUserId } from "./employee-device-resolve";
import { processRawPunchForPrisma } from "./punch-processor.service";

export class AttendanceAdminService {
  private async processExistingRawPunches(
    tenantId: string,
    punchFilter: any,
    settings?: any,
  ) {
    const punches = await prisma.rawPunch.findMany({
      where: punchFilter,
      orderBy: { timestamp: "asc" },
    });

    const results: Array<{
      success: boolean;
      rejectionReason?: string;
      error?: string;
      action?: string;
      employeeId?: string;
    }> = [];
    let successful = 0;
    let failed = 0;

    for (const punch of punches) {
      let employeeId = punch.employeeId;

      if (!employeeId) {
        const employee = await resolveEmployeeByDeviceUserId(
          tenantId,
          punch.deviceUserId,
        );
        if (employee) {
          employeeId = employee.id;
          await prisma.rawPunch.update({
            where: { id: punch.id },
            data: {
              employeeId,
              isValid: true,
              rejectedReason: null,
              lastProcessingError: null,
            },
          });
        }
      }

      if (!employeeId) {
        failed++;
        await prisma.rawPunch.update({
          where: { id: punch.id },
          data: {
            isProcessed: true,
            isValid: false,
            rejectedReason: "NO_EMPLOYEE_MAPPING",
            lastProcessingError: null,
          },
        });
        results.push({
          success: false,
          rejectionReason: "NO_EMPLOYEE_MAPPING",
          error: `No employee for deviceUserId ${punch.deviceUserId}`,
        });
        continue;
      }

      try {
        const result = await processRawPunchForPrisma(
          {
            id: punch.id,
            employeeId,
            timestamp: punch.timestamp,
            tenantId,
            deviceId: punch.deviceId,
            deviceName: punch.deviceName,
          },
          settings,
        );
        if (result.success) {
          successful++;
          results.push({
            success: true,
            action: result.action,
            employeeId,
          });
        } else {
          failed++;
          results.push({
            success: false,
            rejectionReason: result.reason ?? "IGNORED",
            employeeId,
          });
        }
      } catch (error: any) {
        failed++;
        await prisma.rawPunch.update({
          where: { id: punch.id },
          data: {
            isProcessed: false,
            lastProcessingError: error?.message ?? "Processing failed",
          },
        });
        results.push({
          success: false,
          rejectionReason: "ERROR",
          error: error?.message,
          employeeId,
        });
      }
    }

    return {
      total: punches.length,
      successful,
      failed,
      duplicates: 0,
      results,
    };
  }

  async getReconciliationReports(tenantId: string, limit = 10) {
    const reports = await prisma.reconciliationReport.findMany({
      where: { tenantId },
      orderBy: { runAt: "desc" },
      take: limit,
    });
    return { reports };
  }

  async rebuildAttendance(tenantId: string, deviceId?: string) {
    const punchFilter: any = { tenantId };
    if (deviceId) punchFilter.deviceId = deviceId;

    await prisma.$transaction([
      prisma.attendance.deleteMany({
        where: {
          tenantId,
          ...(deviceId ? { deviceId } : {}),
          isManualEdit: false,
        },
      }),
      prisma.rawPunch.updateMany({
        where: punchFilter,
        data: {
          isProcessed: false,
          isValid: true,
          rejectedReason: null,
          lastProcessingError: null,
        },
      }),
    ]);

    const settings = await prisma.tenantSetting.findUnique({
      where: { tenantId },
    });

    const result = await this.processExistingRawPunches(
      tenantId,
      punchFilter,
      settings ?? undefined,
    );
    await this.saveReconciliationReport(tenantId, result);

    return {
      success: true,
      deviceId: deviceId ?? null,
      ...result,
    };
  }

  async reprocessLastNDays(
    tenantId: string,
    daysBack = 7,
    deviceId?: string,
  ) {
    const clamped = Math.min(90, Math.max(1, daysBack));
    const since = subDays(new Date(), clamped);
    const punchFilter: any = {
      tenantId,
      timestamp: { gte: since },
    };
    if (deviceId) punchFilter.deviceId = deviceId;

    await prisma.rawPunch.updateMany({
      where: punchFilter,
      data: {
        isProcessed: false,
        isValid: true,
        rejectedReason: null,
        lastProcessingError: null,
      },
    });

    const settings = await prisma.tenantSetting.findUnique({
      where: { tenantId },
    });

    const result = await this.processExistingRawPunches(
      tenantId,
      punchFilter,
      settings ?? undefined,
    );
    return {
      success: true,
      deviceId: deviceId ?? null,
      daysBack: clamped,
      ...result,
    };
  }

  async dedupAttendanceDays(tenantId: string) {
    const settings = await prisma.tenantSetting.findUnique({
      where: { tenantId },
    });
    const tz = settings?.timezone ?? "UTC";

    const records = await prisma.attendance.findMany({ where: { tenantId } });
    const groups = new Map<string, typeof records>();

    for (const r of records) {
      const key = `${r.employeeId}-${r.workDate}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(r);
    }

    let duplicateGroupsFixed = 0;
    let recordsDeleted = 0;
    let workDatesNormalized = 0;

    for (const [, group] of groups) {
      if (group.length <= 1) continue;
      duplicateGroupsFixed++;

      const sorted = [...group].sort((a, b) => {
        if (a.checkOut && !b.checkOut) return -1;
        if (!a.checkOut && b.checkOut) return 1;
        return b.updatedAt.getTime() - a.updatedAt.getTime();
      });
      const keep = sorted[0];
      const toDelete = sorted.slice(1);
      recordsDeleted += toDelete.length;

      await prisma.attendance.deleteMany({
        where: { id: { in: toDelete.map((d) => d.id) } },
      });

      const calendarKey = formatInTimeZone(
        fromZonedTime(`${keep.workDate}T12:00:00`, tz),
        tz,
        "yyyy-MM-dd",
      );
      if (calendarKey !== keep.workDate) {
        await prisma.attendance.update({
          where: { id: keep.id },
          data: { workDate: calendarKey },
        });
        workDatesNormalized++;
      }
    }

    return {
      success: true,
      duplicateGroupsFixed,
      recordsDeleted,
      workDatesNormalized,
    };
  }

  private async reassignRawPunchTimestamp(
    punch: {
      id: string;
      tenantId: string;
      deviceUserId: string;
      timestamp: Date;
    },
    corrected: Date,
  ) {
    const existing = await prisma.rawPunch.findUnique({
      where: {
        deviceUserId_timestamp_tenantId: {
          deviceUserId: punch.deviceUserId,
          timestamp: corrected,
          tenantId: punch.tenantId,
        },
      },
    });

    if (existing) {
      if (existing.id !== punch.id) {
        await prisma.rawPunch.delete({ where: { id: punch.id } });
        await prisma.rawPunch.update({
          where: { id: existing.id },
          data: { isProcessed: false },
        });
      }
      return;
    }

    await prisma.rawPunch.update({
      where: { id: punch.id },
      data: { timestamp: corrected, isProcessed: false },
    });
  }

  /**
   * Fix raw punches where device wall clock was stored as UTC (production UTC-server bug).
   * Run with dryRun=true first, then dryRun=false to apply and reprocess attendance.
   */
  async repairDeviceWallClockTimestamps(
    tenantId: string,
    options: { daysBack?: number; dryRun?: boolean } = {},
  ) {
    const daysBack = Math.min(90, Math.max(1, options.daysBack ?? 30));
    const dryRun = options.dryRun ?? false;
    const settings = await prisma.tenantSetting.findUnique({
      where: { tenantId },
    });
    const tz = settings?.timezone ?? "Asia/Karachi";
    const since = subDays(new Date(), daysBack);

    const punches = await prisma.rawPunch.findMany({
      where: {
        tenantId,
        timestamp: { gte: since },
        isValid: true,
      },
      orderBy: { timestamp: "asc" },
    });

    let candidates = 0;
    let repaired = 0;
    const errors: string[] = [];
    const samples: Array<{
      punchId: string;
      before: string;
      after: string;
    }> = [];

    for (const punch of punches) {
      if (!isLikelyWallClockStoredAsUtc(punch.timestamp, tz)) continue;

      const corrected = correctWallClockMisstoredUtcInstant(punch.timestamp, tz);
      if (corrected.getTime() === punch.timestamp.getTime()) continue;

      candidates++;
      samples.push({
        punchId: punch.id,
        before: punch.timestamp.toISOString(),
        after: corrected.toISOString(),
      });

      if (dryRun) {
        repaired++;
        continue;
      }

      try {
        await this.reassignRawPunchTimestamp(punch, corrected);
        repaired++;
      } catch (error: any) {
        errors.push(`${punch.id}: ${error?.message ?? String(error)}`);
      }
    }

    let reprocessed: Awaited<ReturnType<AttendanceAdminService["reprocessLastNDays"]>> | null =
      null;
    if (!dryRun && repaired > 0) {
      reprocessed = await this.reprocessLastNDays(tenantId, daysBack);
    }

    return {
      success: true,
      dryRun,
      daysBack,
      timezone: tz,
      candidates,
      repaired,
      samples: samples.slice(0, 10),
      reprocessed,
      errors: errors.length ? errors.slice(0, 20) : undefined,
      message: dryRun
        ? `Found ${repaired} punch(es) to repair. Call again with dryRun=false to apply.`
        : `Repaired ${repaired} punch timestamp(s) and reprocessed attendance.`,
    };
  }

  async fixTimezoneOffset(tenantId: string) {
    const affected = await prisma.rawPunch.findMany({
      where: {
        tenantId,
        employeeId: { not: "" },
      },
      take: 500,
    });

    const gmt7 = affected.filter((p) =>
      String(p.timestamp).includes("GMT") ||
      (p as any).rawPayload?.recordTime?.includes?.("GMT-0700"),
    );

    if (!gmt7.length) {
      return {
        success: true,
        message: "No records found with GMT-7 offset.",
        affectedRawLogs: [],
        daysUpdated: 0,
      };
    }

    let daysUpdated = 0;
    for (const punch of gmt7) {
      const att = await prisma.attendance.findFirst({
        where: { tenantId, employeeId: punch.employeeId },
      });
      if (!att?.checkIn) continue;

      const checkIn = new Date(att.checkIn.replace(" ", "T"));
      const checkOut = att.checkOut
        ? new Date(att.checkOut.replace(" ", "T"))
        : null;
      checkIn.setHours(checkIn.getHours() + 12);
      if (checkOut) checkOut.setHours(checkOut.getHours() + 12);

      const fmt = (d: Date) =>
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;

      await prisma.attendance.update({
        where: { id: att.id },
        data: {
          checkIn: fmt(checkIn),
          checkOut: checkOut ? fmt(checkOut) : att.checkOut,
          flags: { tzFixed: true, originalTZ: "MST" },
        },
      });
      daysUpdated++;
    }

    return {
      success: true,
      message: `Correction complete. Fixed ${daysUpdated} daily records.`,
      affectedRawLogs: gmt7,
      daysUpdated,
    };
  }

  async getUnmappedDeviceUsers(tenantId: string, limit = 200) {
    const employees = await prisma.employee.findMany({
      where: { tenantId, status: "active", deletedAt: null },
    });
    const mapped = new Set<string>();
    for (const e of employees) {
      if (e.biometricId) mapped.add(e.biometricId);
      if (e.deviceUserId) mapped.add(e.deviceUserId);
      mapped.add(e.employeeId);
    }

    const rows = await prisma.rawPunch.groupBy({
      by: ["deviceUserId"],
      where: {
        tenantId,
        OR: [
          { rejectedReason: "NO_EMPLOYEE_MAPPING" },
          { isValid: false, employeeId: "" },
        ],
      },
      _count: { id: true },
      _min: { receivedAt: true },
      _max: { receivedAt: true },
      orderBy: { _max: { receivedAt: "desc" } },
      take: limit,
    });

    const unmapped = rows
      .filter((r) => !mapped.has(r.deviceUserId))
      .map((r) => ({
        biometricId: r.deviceUserId,
        deviceIds: [] as string[],
        firstSeen: r._min.receivedAt,
        lastSeen: r._max.receivedAt,
        occurrences: r._count.id,
        reason: "NO_EMPLOYEE_MAPPING",
      }));

    return {
      unmapped,
      total: unmapped.length,
      warning:
        unmapped.length > 0
          ? `${unmapped.length} device user(s) have no employee mapping`
          : null,
    };
  }

  async getMappingConflicts(tenantId: string) {
    const employees = await prisma.employee.findMany({
      where: { tenantId, deletedAt: null, biometricId: { not: null } },
    });
    const byBio = new Map<string, typeof employees>();
    for (const e of employees) {
      const bio = e.biometricId!;
      if (!byBio.has(bio)) byBio.set(bio, []);
      byBio.get(bio)!.push(e);
    }

    const conflicts = [...byBio.entries()]
      .filter(([, list]) => list.length > 1)
      .map(([biometricId, list]) => ({
        biometricId,
        employees: list.map((e) => ({
          id: e.id,
          firstName: e.firstName,
          lastName: e.lastName,
          employeeId: e.employeeId,
        })),
        count: list.length,
      }));

    return { conflicts, total: conflicts.length };
  }

  async mapEmployeeBiometric(
    tenantId: string,
    employeeId: string,
    biometricId: string,
  ) {
    const trimmed = biometricId.trim();
    if (trimmed) {
      const conflict = await prisma.employee.findFirst({
        where: {
          tenantId,
          deletedAt: null,
          biometricId: trimmed,
          NOT: { id: employeeId },
        },
      });
      if (conflict) {
        const err: any = new Error(
          "biometricId already assigned to another employee",
        );
        err.status = 409;
        err.conflictingEmployee = {
          id: conflict.id,
          name: `${conflict.firstName} ${conflict.lastName}`,
        };
        throw err;
      }
    }

    await prisma.employee.update({
      where: { id: employeeId, tenantId },
      data: {
        biometricId: trimmed || null,
        deviceUserId: trimmed || null,
      },
    });

    if (trimmed) {
      await prisma.rawPunch.updateMany({
        where: {
          tenantId,
          deviceUserId: trimmed,
          employeeId: "",
        },
        data: { employeeId, isValid: true, rejectedReason: null },
      });
    }

    return { success: true, employeeId, biometricId: trimmed };
  }

  async getMappingStats(tenantId: string) {
    const employees = await prisma.employee.findMany({
      where: { tenantId, status: "active", deletedAt: null },
    });
    const mapped = employees.filter((e) => e.biometricId || e.deviceUserId);
    const [total, processed, pending, rejected] = await Promise.all([
      prisma.rawPunch.count({ where: { tenantId } }),
      prisma.rawPunch.count({ where: { tenantId, isProcessed: true } }),
      prisma.rawPunch.count({
        where: { tenantId, isProcessed: false, isValid: true },
      }),
      prisma.rawPunch.count({ where: { tenantId, isValid: false } }),
    ]);

    const { unmapped, total: unmappedTotal } =
      await this.getUnmappedDeviceUsers(tenantId, 20);

    return {
      mapping: {
        totalEmployees: employees.length,
        mappedEmployees: mapped.length,
        unmappedEmployees: employees.length - mapped.length,
        mappingPercentage:
          employees.length > 0
            ? Math.round((mapped.length / employees.length) * 100)
            : 0,
      },
      rawLogs: { total, processed, pending, rejected },
      warnings: {
        unmappedDeviceUsers: unmappedTotal,
        topUnmappedDeviceUsers: unmapped,
      },
    };
  }

  async reprocessMappingRange(
    tenantId: string,
    startDate: string,
    endDate: string,
    deviceId?: string,
  ) {
    const start = new Date(startDate);
    const end = new Date(endDate);
    const punchFilter: any = {
      tenantId,
      timestamp: { gte: start, lte: end },
    };
    if (deviceId) punchFilter.deviceId = deviceId;

    await prisma.$transaction([
      prisma.attendance.deleteMany({
        where: {
          tenantId,
          workDate: { gte: startDate.slice(0, 10), lte: endDate.slice(0, 10) },
          isManualEdit: false,
        },
      }),
      prisma.rawPunch.updateMany({
        where: punchFilter,
        data: {
          isProcessed: false,
          isValid: true,
          rejectedReason: null,
        },
      }),
    ]);

    const settings = await prisma.tenantSetting.findUnique({
      where: { tenantId },
    });

    const result = await this.processExistingRawPunches(
      tenantId,
      punchFilter,
      settings ?? undefined,
    );

    const remaining = await prisma.rawPunch.count({
      where: {
        ...punchFilter,
        OR: [
          { rejectedReason: "NO_EMPLOYEE_MAPPING" },
          { isValid: false, employeeId: "" },
        ],
      },
    });

    const stats = await this.getMappingStats(tenantId);
    return {
      success: true,
      range: { startDate: start.toISOString(), endDate: end.toISOString() },
      reprocess: result,
      remainingNoEmployeeMappingInRange: remaining,
      rawLogStats: stats.rawLogs,
    };
  }

  async reprocessDevice(tenantId: string, deviceId: string) {
    return this.rebuildAttendance(tenantId, deviceId);
  }

  async autoCloseSessions(tenantId: string) {
    const open = await prisma.attendance.findMany({
      where: {
        tenantId,
        employee: { deletedAt: null },
        checkIn: { not: null },
        checkOut: null,
        isManualEdit: false,
      },
    });
    const settings = await prisma.tenantSetting.findUnique({
      where: { tenantId },
    });
    const maxHours = settings?.maxShiftDurationHours ?? 16;
    const timezone = settings?.timezone || "Asia/Karachi";
    const errors: string[] = [];
    let closed = 0;

    for (const row of open) {
      try {
        const checkIn = parseCompanyLocalDateTime(row.checkIn!, timezone);
        const maxWindowEnd = new Date(checkIn.getTime() + maxHours * 3_600_000);
        const hours = (Date.now() - checkIn.getTime()) / 3_600_000;
        if (hours > maxHours) {
          const actualOutPunch = await prisma.rawPunch.findFirst({
            where: {
              tenantId,
              employeeId: row.employeeId,
              isValid: true,
              timestamp: {
                gt: checkIn,
                lte: maxWindowEnd,
              },
            },
            orderBy: { timestamp: "desc" },
          });
          const out = new Date(
            actualOutPunch?.timestamp.getTime() ?? maxWindowEnd.getTime(),
          );
          const fmt = (d: Date) =>
            formatInTimeZone(d, timezone, "yyyy-MM-dd HH:mm:ss");
          const totalHours = new Decimal(
            Math.max(0, (out.getTime() - checkIn.getTime()) / 3_600_000).toFixed(2),
          );
          const totalWorkedMinutes = Math.max(
            0,
            Math.round((out.getTime() - checkIn.getTime()) / 60_000),
          );
          const overtimeMinutes = Math.max(0, totalWorkedMinutes - 8 * 60);

          await prisma.attendance.update({
            where: { id: row.id },
            data: {
              checkOut: fmt(out),
              status: AttendanceStatus.PRESENT,
              totalHours,
              totalWorkedMinutes,
              payableMinutes: totalWorkedMinutes,
              overtimeMinutes,
              approvedOvertimeMinutes: row.approvedOvertimeMinutes ?? 0,
              statusReason: actualOutPunch
                ? "Recovered checkout from device punch"
                : "Auto-closed missing checkout",
              method: actualOutPunch ? "BIOMETRIC" : row.method,
              ...(actualOutPunch
                ? {
                    deviceId: actualOutPunch.deviceId ?? row.deviceId,
                    source: "biometric",
                    biometricStatus: "success",
                    deviceLogHash: actualOutPunch.deviceLogHash ?? row.deviceLogHash,
                    flags: {
                      ...(row.flags && typeof row.flags === "object" ? row.flags : {}),
                      DEVICE_CHECKOUT_RECOVERED: true,
                    },
                  }
                : {}),
            },
          });
          if (actualOutPunch && !actualOutPunch.isProcessed) {
            await prisma.rawPunch.update({
              where: { id: actualOutPunch.id },
              data: { isProcessed: true },
            });
          }
          closed++;
        }
      } catch (e: any) {
        errors.push(e?.message ?? String(e));
      }
    }

    return { success: true, checked: open.length, closed, errors };
  }

  async inactivityCheck(tenantId: string) {
    const settings = await prisma.tenantSetting.findUnique({
      where: { tenantId },
    });
    const thresholdHours = settings?.inactivityThresholdHours ?? 24;
    const timezone = settings?.timezone ?? "Asia/Karachi";
    const employees = await prisma.employee.findMany({
      where: { tenantId, status: "active", deletedAt: null },
      select: { id: true, shiftId: true },
    });

    let marked = 0;
    const errors: string[] = [];
    const since = subDays(new Date(), 30);

    for (const emp of employees) {
      const last = await prisma.attendance.findFirst({
        where: {
          tenantId,
          employeeId: emp.id,
          checkOut: { not: null },
        },
        orderBy: { updatedAt: "desc" },
      });
      if (!last?.checkOut) continue;
      const lastOut = parseCompanyLocalDateTime(last.checkOut, timezone);
      const inactiveHours = (Date.now() - lastOut.getTime()) / 3_600_000;
      if (inactiveHours < thresholdHours) continue;

      const workDate = companyTodayKey(timezone);
      const existing = await prisma.attendance.findUnique({
        where: {
          employeeId_workDate: { employeeId: emp.id, workDate },
        },
      });
      if (!existing) {
        await prisma.attendance.create({
          data: {
            tenantId,
            employeeId: emp.id,
            workDate,
            status: AttendanceStatus.ABSENT,
            source: "system",
            shiftId: emp.shiftId,
          },
        });
        marked++;
      }
    }

    return {
      success: true,
      checked: employees.length,
      marked,
      errors,
      message: `Checked ${employees.length} employees, marked ${marked} as absent`,
    };
  }

  private async saveReconciliationReport(
    tenantId: string,
    result: { total: number; successful: number; failed: number },
  ) {
    const today = new Date().toISOString().slice(0, 10);
    await prisma.reconciliationReport.create({
      data: {
        tenantId,
        dateRangeStart: today,
        dateRangeEnd: today,
        stats: {
          rawLogsChecked: result.total,
          sessionsChecked: 0,
          dailyRecordsChecked: result.successful,
          payrollRecordsChecked: 0,
        },
        mismatches: [],
        autoFixesApplied: result.successful,
        errors: result.failed > 0 ? [`${result.failed} punches failed`] : [],
      },
    });
  }
}

export const attendanceAdminService = new AttendanceAdminService();
