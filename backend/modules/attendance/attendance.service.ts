import { prisma } from "../../src/services/prisma.service";
import { AttendanceStatus, Prisma } from "@prisma/client";
import { Decimal } from "@prisma/client/runtime/library";
import {
  format,
  parse,
  eachDayOfInterval,
} from "date-fns";
import { toZonedTime, fromZonedTime, formatInTimeZone, format as formatTz } from "date-fns-tz";
import logger from "../../src/common/logger";
import { processRawPunchForPrisma } from "../../src/attendance/punch-processor.service";
import {
  getShiftWindowForPunch,
  isWorkDateAbsentEligible,
  previousDateStr,
} from "../../src/attendance/shift-window.service";
import {
  applyManualBulkWithAudit,
  applyManualDeleteWithAudit,
  applyManualUpdateByIdWithAudit,
  applyManualUpsertWithAudit,
} from "../../src/attendance/manual-override.service";
import { listAttendanceManualAudits } from "../../src/attendance/manual-audit.service";
import { withEmployeeLock } from "../../src/attendance/employee-lock.service";
import { attendanceEvents } from "../../src/attendance/attendance-events.service";
import { onPunchProcessed } from "../../src/attendance/sync-notify-policy.service";
import { getAttendanceSummary } from "../../src/attendance/attendance-summary.service";
import { buildRichAttendancePdf } from "../../src/attendance/attendance-report-pdf.service";
import {
  mapAttendanceRecordToListItem,
  mapActiveSessionToListItem,
} from "../../src/attendance/attendance-list-mapper.service";
import { tenantVisibleAttendance } from "../../src/attendance/attendance.filters";
import {
  buildWorkingDayIndexSet,
  isCompanyWorkingDateKey,
  isEmployeeExpectedWorkDay,
  listWorkingDateKeysInRange,
  resolveWorkingDays,
} from "../../src/attendance/working-days.util";
import {
  getEmployeeInactiveDateMap,
  isWorkDateAfterInactive,
  resolveInactiveDateKey,
} from "../employee/employee-inactive.util";

export class AttendanceService {
  private filterRowsByInactiveDates<T extends { employeeId: string; workDate: string }>(
    records: T[],
    inactiveDateMap: Map<string, string>,
  ): T[] {
    if (inactiveDateMap.size === 0) {
      return records;
    }

    return records.filter((record) => {
      const inactiveDateKey = inactiveDateMap.get(record.employeeId) ?? null;
      return !isWorkDateAfterInactive(record.workDate, inactiveDateKey);
    });
  }
  private sortAttendanceRows(records: any[]) {
    return records.sort((a, b) => {
      const dateCompare = String(b.workDate).localeCompare(String(a.workDate));
      if (dateCompare !== 0) return dateCompare;

      const bUpdated = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
      const aUpdated = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
      return bUpdated - aUpdated;
    });
  }

  private getNextWorkingDateKey(
    timezone: string,
    workingDayIndexSet: Set<number>,
  ) {
    const today = toZonedTime(new Date(), timezone);

    for (let offsetDays = 1; offsetDays <= 14; offsetDays++) {
      const candidate = new Date(today);
      candidate.setDate(today.getDate() + offsetDays);
      const candidateKey = format(candidate, "yyyy-MM-dd");

      if (isCompanyWorkingDateKey(candidateKey, timezone, workingDayIndexSet)) {
        return candidateKey;
      }
    }

    return format(today, "yyyy-MM-dd");
  }

  private async buildRawPunchLookupForRange({
    tenantId,
    employeeIds,
    startDate,
    endDate,
    timezone,
  }: {
    tenantId: string;
    employeeIds: string[];
    startDate: string;
    endDate: string;
    timezone: string;
  }) {
    if (employeeIds.length === 0) {
      return new Map<string, any[]>();
    }

    const punches = await prisma.rawPunch.findMany({
      where: {
        tenantId,
        employeeId: { in: employeeIds },
        timestamp: {
          gte: fromZonedTime(`${startDate}T00:00:00`, timezone),
          lte: fromZonedTime(`${endDate}T23:59:59.999`, timezone),
        },
      },
      orderBy: { timestamp: "asc" },
    });

    const lookup = new Map<string, any[]>();
    for (const punch of punches) {
      const punchDate = formatInTimeZone(punch.timestamp, timezone, "yyyy-MM-dd");
      const key = `${punch.employeeId}-${punchDate}`;
      const existing = lookup.get(key) ?? [];
      existing.push(punch);
      lookup.set(key, existing);
    }

    return lookup;
  }

  private async attachOffShiftPunchesToAbsentRows({
    records,
    tenantId,
    startDate,
    endDate,
    timezone,
  }: {
    records: any[];
    tenantId: string;
    startDate: string;
    endDate: string;
    timezone: string;
  }) {
    const absentEmployeeIds = Array.from(
      new Set(
        records
          .filter((record) => record.status === AttendanceStatus.ABSENT)
          .map((record) => record.employeeId)
          .filter(Boolean),
      ),
    );
    const rawPunchLookup = await this.buildRawPunchLookupForRange({
      tenantId,
      employeeIds: absentEmployeeIds,
      startDate,
      endDate,
      timezone,
    });

    return records.map((record) => {
      if (record.status !== AttendanceStatus.ABSENT) return record;
      if (record.checkIn || record.checkOut) return record;

      const offShiftPunches =
        rawPunchLookup.get(`${record.employeeId}-${record.workDate}`) ?? [];
      if (offShiftPunches.length === 0) return record;

      const firstPunch = offShiftPunches[0];
      const lastPunch =
        offShiftPunches.length > 1
          ? offShiftPunches[offShiftPunches.length - 1]
          : null;

      return {
        ...record,
        checkIn: formatInTimeZone(firstPunch.timestamp, timezone, "yyyy-MM-dd HH:mm:ss"),
        checkOut: lastPunch
          ? formatInTimeZone(lastPunch.timestamp, timezone, "yyyy-MM-dd HH:mm:ss")
          : null,
        deviceId: record.deviceId ?? firstPunch.deviceId ?? null,
        deviceName: record.deviceName ?? firstPunch.deviceName ?? null,
        source: record.source === "system" ? "biometric" : record.source,
        biometricStatus: "off_shift",
        deviceLogHash: record.deviceLogHash ?? firstPunch.deviceLogHash ?? null,
        flags: {
          ...(record.flags && typeof record.flags === "object" ? record.flags : {}),
          OFF_SHIFT_PUNCH: true,
          severity: "red",
          punchCount: offShiftPunches.length,
          reason: "Biometric punch found outside the assigned shift window",
        },
      };
    });
  }

  private async buildDerivedHolidayRows({
    tenantId,
    startDate,
    endDate,
    timezone,
  }: {
    tenantId: string;
    startDate: string;
    endDate: string;
    timezone: string;
  }) {
    const holidays = await prisma.holiday.findMany({
      where: {
        tenantId,
        startDate: { lte: fromZonedTime(`${endDate}T23:59:59`, timezone) },
        OR: [
          { endDate: null },
          { endDate: { gte: fromZonedTime(`${startDate}T00:00:00`, timezone) } },
        ],
      },
      orderBy: { startDate: "asc" },
    });

    const rows: any[] = [];

    for (const holiday of holidays) {
      const holidayStart = toZonedTime(holiday.startDate, timezone);
      const holidayEnd = toZonedTime(holiday.endDate ?? holiday.startDate, timezone);

      for (const date of eachDayOfInterval({ start: holidayStart, end: holidayEnd })) {
        const workDate = format(date, "yyyy-MM-dd");
        if (workDate < startDate || workDate > endDate) continue;

        rows.push({
          id: `holiday-${holiday.id}-${workDate}`,
          employeeId: "holiday",
          employeeName: "",
          holidayId: holiday.id,
          holidayName: holiday.name,
          recordType: "holiday",
          checkIn: null,
          checkOut: null,
          workDate,
          status: AttendanceStatus.HOLIDAY,
          totalHours: new Decimal(0),
          shiftId: null,
          deviceId: null,
          source: "system",
          isManualEdit: false,
          isOverridden: false,
          isOverride: false,
          biometricStatus: null,
          deviceLogHash: null,
          createdAt: holiday.createdAt,
          updatedAt: holiday.updatedAt,
        });
      }
    }

    return rows;
  }

  private resolveEffectiveShift(
    employeeShift: {
      startTime?: string | null;
      endTime?: string | null;
      crossesMidnight?: boolean | null;
      clockInLateMargin?: number | null;
      clockOutEarlyMargin?: number | null;
      gracePeriod?: number | null;
      daysOfWeek?: string[] | null;
    } | null | undefined,
    shiftDefaults?: { startTime?: string; endTime?: string },
  ) {
    const startTime =
      employeeShift?.startTime ??
      shiftDefaults?.startTime ??
      "09:00:00";
    const endTime =
      employeeShift?.endTime ??
      shiftDefaults?.endTime ??
      "19:00:00";

    return {
      startTime,
      endTime,
      crossesMidnight: employeeShift?.crossesMidnight ?? undefined,
      clockInLateMargin: employeeShift?.clockInLateMargin ?? undefined,
      clockOutEarlyMargin: employeeShift?.clockOutEarlyMargin ?? undefined,
      gracePeriod: employeeShift?.gracePeriod ?? undefined,
      daysOfWeek: employeeShift?.daysOfWeek ?? undefined,
    };
  }

  private buildExistingAttendanceKeys(
    existingRecords: any[],
    timezone: string,
    shiftDefaults?: { startTime?: string; endTime?: string },
  ) {
    const nowUtc = new Date();
    const keys = new Set<string>();

    for (const record of existingRecords) {
      const key = `${record.employeeId}-${record.workDate}`;
      const isSystemAbsent =
        record.status === AttendanceStatus.ABSENT &&
        !record.checkIn &&
        record.source === "system" &&
        !record.isManualEdit;

      if (isSystemAbsent) {
        const shift = this.resolveEffectiveShift(
          record.employee?.shift,
          shiftDefaults,
        );
        if (
          !isWorkDateAbsentEligible(
            record.workDate,
            nowUtc,
            shift,
            timezone,
            shiftDefaults,
          )
        ) {
          continue;
        }
      }

      keys.add(key);
    }

    return keys;
  }

  private async buildDerivedAbsentRows({
    tenantId,
    startDate,
    endDate,
    timezone,
    workingDayIndexSet,
    existingRecords,
    employeeId,
    shiftDefaults,
  }: {
    tenantId: string;
    startDate: string;
    endDate: string;
    timezone: string;
    workingDayIndexSet: Set<number>;
    existingRecords: any[];
    employeeId?: string;
    shiftDefaults?: { startTime?: string; endTime?: string };
  }) {
    const nowUtc = new Date();
    const nowKey = formatInTimeZone(nowUtc, timezone, "yyyy-MM-dd");
    const workingKeys = listWorkingDateKeysInRange(
      startDate,
      endDate,
      timezone,
      workingDayIndexSet,
    ).filter((key) => key <= nowKey);

    if (workingKeys.length === 0) return [];

    const existingKeys = this.buildExistingAttendanceKeys(
      existingRecords,
      timezone,
      shiftDefaults,
    );

    const [employees, holidays] = await Promise.all([
      prisma.employee.findMany({
        where: {
          tenantId,
          deletedAt: null,
          ...(employeeId
            ? { id: employeeId }
            : { status: "active" }),
        },
        include: { shift: true },
      }),
      prisma.holiday.findMany({ where: { tenantId } }),
    ]);
    const rawPunchLookup = await this.buildRawPunchLookupForRange({
      tenantId,
      employeeIds: employees.map((employee) => employee.id),
      startDate,
      endDate,
      timezone,
    });

    const derivedRows: any[] = [];

    for (const employee of employees) {
      const inactiveDateKey = resolveInactiveDateKey(employee, timezone);
      const effectiveShift = this.resolveEffectiveShift(
        employee.shift,
        shiftDefaults,
      );
      for (const workDate of workingKeys) {
        if (isWorkDateAfterInactive(workDate, inactiveDateKey)) continue;
        if (existingKeys.has(`${employee.id}-${workDate}`)) continue;
        if (employee.hireDate) {
          const hireDateKey = formatInTimeZone(
            employee.hireDate,
            timezone,
            "yyyy-MM-dd",
          );
          if (workDate < hireDateKey) continue;
        }
        if (
          !isEmployeeExpectedWorkDay(
            workDate,
            timezone,
            workingDayIndexSet,
            effectiveShift.daysOfWeek,
          )
        ) {
          continue;
        }
        if (this.isDateInHolidayRange(workDate, holidays)) continue;
        if (
          !isWorkDateAbsentEligible(
            workDate,
            nowUtc,
            effectiveShift,
            timezone,
            shiftDefaults,
          )
        ) {
          continue;
        }

        const offShiftPunches = rawPunchLookup.get(`${employee.id}-${workDate}`) ?? [];
        const firstPunch = offShiftPunches[0];
        const lastPunch =
          offShiftPunches.length > 1
            ? offShiftPunches[offShiftPunches.length - 1]
            : null;
        const hasOffShiftPunches = offShiftPunches.length > 0;

        derivedRows.push({
          id: `absent-${employee.id}-${workDate}`,
          employeeId: employee.id,
          employee: {
            firstName: employee.firstName,
            lastName: employee.lastName,
            employeeId: employee.employeeId,
            shift: effectiveShift,
          },
          device: null,
          checkIn: firstPunch
            ? formatInTimeZone(firstPunch.timestamp, timezone, "yyyy-MM-dd HH:mm:ss")
            : null,
          checkOut: lastPunch
            ? formatInTimeZone(lastPunch.timestamp, timezone, "yyyy-MM-dd HH:mm:ss")
            : null,
          workDate,
          status: AttendanceStatus.ABSENT,
          totalHours: new Decimal(0),
          shiftId: employee.shiftId,
          deviceId: firstPunch?.deviceId ?? null,
          deviceName: firstPunch?.deviceName ?? null,
          source: hasOffShiftPunches ? "biometric" : "system",
          isManualEdit: false,
          isOverridden: false,
          isOverride: false,
          biometricStatus: hasOffShiftPunches ? "off_shift" : null,
          deviceLogHash: firstPunch?.deviceLogHash ?? null,
          flags: hasOffShiftPunches
            ? {
                OFF_SHIFT_PUNCH: true,
                severity: "red",
                punchCount: offShiftPunches.length,
                reason: "Biometric punch found outside the assigned shift window",
              }
            : null,
          createdAt: fromZonedTime(`${workDate}T00:00:00`, timezone),
          updatedAt: fromZonedTime(`${workDate}T00:00:00`, timezone),
        });
      }
    }

    return derivedRows;
  }

  /**
   * GET ALL RECORDS (Filtered by Tenant)
   */

  async getAll(
    tenantId: string,
    startDate?: string,
    endDate?: string,
    limit: number = 10,
    offset: number = 0,
    employeeId?: string,
    status?: string,
    month?: number,
    year?: number,
    settings?: any,
  ) {
    const tz = settings?.timezone || "Asia/Karachi";
    const shiftLookupDefaults = {
      startTime: settings?.defaultShiftStartTime,
      endTime: settings?.defaultShiftEndTime,
    };
    const workingDayIndexSet = buildWorkingDayIndexSet(
      resolveWorkingDays(settings),
    );

    // 1. Determine the Date Filter logic
    let rangeStart: string | undefined;
    let rangeEnd: string | undefined;
    let dateFilter: { workDate?: { gte?: string; lte?: string; in?: string[] } } =
      {};

    if (month !== undefined && year !== undefined) {
      const firstDay = new Date(year, month - 1, 1);
      const lastDay = new Date(year, month, 0);
      rangeStart = firstDay.toISOString().split("T")[0];
      rangeEnd = lastDay.toISOString().split("T")[0];
    } else if (startDate && endDate) {
      rangeStart = startDate;
      rangeEnd = endDate;
    }

    if (rangeStart && rangeEnd) {
      const workingKeys = listWorkingDateKeysInRange(
        rangeStart,
        rangeEnd,
        tz,
        workingDayIndexSet,
      );
      dateFilter = { workDate: { in: workingKeys } };
    }

    const normalizedEmployeeId =
      employeeId &&
      employeeId !== "all" &&
      String(employeeId).trim() !== "" &&
      String(employeeId) !== "undefined"
        ? String(employeeId).trim()
        : undefined;

    if (normalizedEmployeeId) {
      const employee = await prisma.employee.findFirst({
        where: { id: normalizedEmployeeId, tenantId, deletedAt: null },
        select: { id: true },
      });
      if (!employee) {
        return { records: [], total: 0 };
      }
    }

    const inactiveDateMap = await getEmployeeInactiveDateMap(
      tenantId,
      tz,
      normalizedEmployeeId,
    );

    const baseWhere: any = tenantVisibleAttendance(tenantId, {
      ...dateFilter,
      ...(normalizedEmployeeId ? { employeeId: normalizedEmployeeId } : {}),
      ...(status && status !== "all"
        ? { status: status as AttendanceStatus }
        : {}),
    });
    const baseWhereWithoutStatus: any = tenantVisibleAttendance(tenantId, {
      ...dateFilter,
      ...(normalizedEmployeeId ? { employeeId: normalizedEmployeeId } : {}),
    });

    const include = {
      employee: {
        select: {
          firstName: true,
          lastName: true,
          employeeId: true,
          hireDate: true,
          shiftId: true,
          overtimeEligible: true,
          shift: {
            select: {
              daysOfWeek: true,
              startTime: true,
              endTime: true,
              crossesMidnight: true,
              clockInLateMargin: true,
              clockOutEarlyMargin: true,
              gracePeriod: true,
            },
          },
        },
      },
      device: { select: { id: true, name: true } },
    };

    if (!rangeStart || !rangeEnd) {
      const now = toZonedTime(new Date(), tz);
      const recentStart = new Date(now);
      recentStart.setDate(now.getDate() - 30);
      rangeStart = format(recentStart, "yyyy-MM-dd");
      rangeEnd = this.getNextWorkingDateKey(tz, workingDayIndexSet);
    }

    const shouldIncludeDerivedAbsents =
      !status ||
      status === "all" ||
      String(status).toUpperCase() === AttendanceStatus.ABSENT;
    const shouldIncludeDerivedHolidays =
      !status ||
      status === "all" ||
      String(status).toUpperCase() === AttendanceStatus.HOLIDAY;

    if (rangeStart && rangeEnd) {
      await this.removePrematureAbsentRecords(tenantId, tz, shiftLookupDefaults);

      const allRecords = await prisma.attendance.findMany({
        where: baseWhere,
        include,
        orderBy: [{ workDate: "desc" }, { updatedAt: "desc" }],
      });
      const recordsWithOffShiftPunches =
        await this.attachOffShiftPunchesToAbsentRows({
          records: allRecords,
          tenantId,
          startDate: rangeStart,
          endDate: rangeEnd,
          timezone: tz,
        });
      const filtered = recordsWithOffShiftPunches.filter((r) =>
        r.status !== AttendanceStatus.HOLIDAY &&
        isCompanyWorkingDateKey(r.workDate, tz, workingDayIndexSet),
      );
      const existingRecordsForDerivation =
        status && status !== "all"
          ? await prisma.attendance.findMany({
              where: baseWhereWithoutStatus,
              select: { employeeId: true, workDate: true },
            })
          : filtered;
      const derivedAbsents = shouldIncludeDerivedAbsents
        ? await this.buildDerivedAbsentRows({
            tenantId,
            startDate: rangeStart,
            endDate: rangeEnd,
            timezone: tz,
            workingDayIndexSet,
            existingRecords: existingRecordsForDerivation,
            employeeId: normalizedEmployeeId,
            shiftDefaults: shiftLookupDefaults,
          })
        : [];
      const derivedHolidays = shouldIncludeDerivedHolidays
        ? await this.buildDerivedHolidayRows({
            tenantId,
            startDate: rangeStart,
            endDate: rangeEnd,
            timezone: tz,
          })
        : [];
      const combined = this.sortAttendanceRows([
        ...filtered,
        ...derivedAbsents,
        ...derivedHolidays,
      ]);
      const withoutPrematureAbsents = this.filterPrematureAbsentRows(
        combined,
        tz,
        shiftLookupDefaults,
      );
      const visibleCombined = this.filterRowsByInactiveDates(
        withoutPrematureAbsents,
        inactiveDateMap,
      );
      return {
        records: visibleCombined.slice(offset, offset + limit),
        total: visibleCombined.length,
      };
    }

    if (!rangeStart || !rangeEnd) {
      const allRecords = await prisma.attendance.findMany({
        where: baseWhere,
        include,
        orderBy: [{ workDate: "desc" }, { updatedAt: "desc" }],
      });
      const filtered = allRecords.filter((r) =>
        isCompanyWorkingDateKey(r.workDate, tz, workingDayIndexSet),
      );
      const visibleFiltered = this.filterRowsByInactiveDates(
        filtered,
        inactiveDateMap,
      );
      return {
        records: visibleFiltered.slice(offset, offset + limit),
        total: visibleFiltered.length,
      };
    }

    return { records: [], total: 0 };
  }

  /** Employees currently clocked in (check-in, no check-out) for tenant. */
  async getActiveSessions(tenantId: string, timezone = "Asia/Karachi") {
    const rows = await prisma.attendance.findMany({
      where: tenantVisibleAttendance(tenantId, {
        checkIn: { not: null },
        checkOut: null,
        status: { notIn: [AttendanceStatus.ABSENT, AttendanceStatus.HOLIDAY] },
      }),
      include: {
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeId: true,
            overtimeEligible: true,
            shift: {
              select: {
                startTime: true,
                clockInLateMargin: true,
                gracePeriod: true,
              },
            },
          },
        },
        device: { select: { id: true, name: true } },
      },
      orderBy: { updatedAt: "desc" },
      take: 100,
    });
    return rows.map((r) => mapActiveSessionToListItem(r, timezone));
  }

  /** Latest attendance per employee (recent activity feed). */
  async getRecent(tenantId: string, limit = 20) {
    const rows = await prisma.attendance.findMany({
      where: tenantVisibleAttendance(tenantId),
      include: {
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeId: true,
            overtimeEligible: true,
          },
        },
      },
      orderBy: { updatedAt: "desc" },
      take: limit,
    });
    return rows;
  }

  async getAttendanceByEmployee(
    employeeId: string,
    tenantId: string,
    month: any,
    year: any,
    settings?: any,
  ) {
    const tz = settings?.timezone || "Asia/Karachi";
    const workingDayIndexSet = buildWorkingDayIndexSet(
      resolveWorkingDays(settings),
    );

    let dateFilter: { workDate?: { in: string[] } } = {};

    if (month !== undefined && year !== undefined) {
      const formattedMonth = String(month).padStart(2, "0");
      const lastDayNum = new Date(year, month, 0).getDate();
      const rangeStart = `${year}-${formattedMonth}-01`;
      const rangeEnd = `${year}-${formattedMonth}-${String(lastDayNum).padStart(2, "0")}`;
      const workingKeys = listWorkingDateKeysInRange(
        rangeStart,
        rangeEnd,
        tz,
        workingDayIndexSet,
      );
      if (workingKeys.length === 0) return [];
      dateFilter = { workDate: { in: workingKeys } };
    }

    const rows = await prisma.attendance.findMany({
      where: tenantVisibleAttendance(tenantId, {
        employeeId,
        ...dateFilter,
      }),
      orderBy: { workDate: "asc" },
    });

    const inactiveDateMap = await getEmployeeInactiveDateMap(
      tenantId,
      tz,
      employeeId,
    );
    const visibleRows = this.filterRowsByInactiveDates(rows, inactiveDateMap);

    if (!dateFilter.workDate) {
      return visibleRows.filter((r) =>
        isCompanyWorkingDateKey(r.workDate, tz, workingDayIndexSet),
      );
    }

    return visibleRows;
  }

  async processRawPunch(punch: any, settings?: any) {
    const result = await withEmployeeLock(
      punch.tenantId,
      punch.employeeId,
      () =>
        processRawPunchForPrisma(
          {
            id: punch.id,
            employeeId: punch.employeeId,
            timestamp: new Date(punch.timestamp),
            tenantId: punch.tenantId,
            deviceName: punch.deviceName,
            deviceId: punch.deviceId,
          },
          settings,
        ),
    );

    if (result.success) {
      await onPunchProcessed({
        tenantId: punch.tenantId,
        deviceId: punch.deviceId,
        deviceUserId: punch.deviceUserId,
        employeeId: punch.employeeId,
        timestamp: new Date(punch.timestamp),
        action: result.action as "CLOCK_IN" | "CLOCK_OUT",
        deviceName: punch.deviceName,
        source: "device_sync",
      });

      attendanceEvents.emit({
        type: "attendance.updated",
        tenantId: punch.tenantId,
        employeeId: punch.employeeId,
        workDate: result.workDate,
        action: result.action as "CLOCK_IN" | "CLOCK_OUT",
      });
    }

    return result;
  }

  async getSummary(tenantId: string, timezone: string, date?: Date) {
    return getAttendanceSummary(tenantId, timezone, date);
  }

  async getRange(
    tenantId: string,
    startDate: string,
    endDate: string,
    settings?: any,
  ) {
    const tz = settings?.timezone || "Asia/Karachi";
    const workingDayIndexSet = buildWorkingDayIndexSet(
      resolveWorkingDays(settings),
    );
    const workingKeys = listWorkingDateKeysInRange(
      startDate,
      endDate,
      tz,
      workingDayIndexSet,
    );
    if (workingKeys.length === 0) {
      return { records: [], total: 0 };
    }

    const records = await prisma.attendance.findMany({
      where: tenantVisibleAttendance(tenantId, {
        workDate: { in: workingKeys },
      }),
      include: {
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeId: true,
            overtimeEligible: true,
          },
        },
        device: { select: { id: true, name: true } },
      },
      orderBy: [{ workDate: "desc" }, { updatedAt: "desc" }],
    });
    return { records, total: records.length };
  }

  async getSyncStatus(tenantId: string) {
    const [pendingPunches, lastDevice] = await Promise.all([
      prisma.rawPunch.count({
        where: { tenantId, isProcessed: false },
      }),
      prisma.device.findFirst({
        where: { tenantId, isActive: true },
        orderBy: { lastOnline: "desc" },
        select: { lastOnline: true },
      }),
    ]);
    return {
      lastSyncAt: lastDevice?.lastOnline ?? null,
      pendingPunches,
      syncHealth: pendingPunches > 100 ? "degraded" : "healthy",
    };
  }

  async clearAll(tenantId: string) {
    const deleted = await prisma.attendance.deleteMany({ where: { tenantId } });
    return { deletedCount: deleted.count };
  }

  async clockOut(
    tenantId: string,
    attendanceId: string,
    adminId: string,
    timezone: string,
    reason?: string,
  ) {
    const existing = await prisma.attendance.findFirst({
      where: tenantVisibleAttendance(tenantId, { id: attendanceId }),
      include: { employee: { include: { shift: true } } },
    });
    if (!existing) throw new Error("Attendance record not found");

    const nowLocal = formatInTimeZone(new Date(), timezone, "yyyy-MM-dd HH:mm:ss");
    return this.updateManualById(
      tenantId,
      attendanceId,
      {
        clockOut: nowLocal,
        attendanceStatus: existing.status,
        overrideReason: reason ?? "Manual clock-out",
        workDate: existing.workDate,
        employeeId: existing.employeeId,
      },
      adminId,
      timezone,
    );
  }

  async finalizeDay(tenantId: string, settings?: any) {
    await this.generateAbsents(tenantId, settings);
    return { success: true, message: "Daily finalization complete" };
  }

  async buildPdfReport(tenantId: string, startDate: string, endDate: string) {
    return buildRichAttendancePdf(tenantId, startDate, endDate);
  }

  mapRecordsForList(records: any[], timezone: string) {
    return records.map((r) => mapAttendanceRecordToListItem(r, timezone));
  }

  private calculateAttendanceStatus(
    punchTimeLocal: Date,
    shift: any,
  ): AttendanceStatus {
    // 1. Basic Safety Check
    if (!shift || !shift.startTime) return AttendanceStatus.PRESENT;

    try {
      // 2. Extract HH:mm:ss from the punch for comparison
      const punchTimeStr = format(punchTimeLocal, "HH:mm:ss");

      // 3. Define the reference date (Today) to parse the shift string correctly
      const todayStr = format(new Date(), "yyyy-MM-dd");

      // Parse using "HH:mm:ss" as per your Prisma Model
      const shiftStart = parse(
        `${todayStr} ${shift.startTime}`,
        "yyyy-MM-dd HH:mm:ss",
        new Date(),
      );

      // 4. Validate parsed date
      if (isNaN(shiftStart.getTime())) {
        logger.error(
          `Invalid shift startTime format: ${shift.startTime}. Expected HH:mm:ss`,
        );
        return AttendanceStatus.PRESENT;
      }

      // 5. Use clockInLateMargin (or fallback to gracePeriod) for late logic
      const marginInMinutes = shift.clockInLateMargin ?? shift.gracePeriod ?? 0;
      const lateThreshold = new Date(
        shiftStart.getTime() + marginInMinutes * 60000,
      );

      const lateThresholdStr = format(lateThreshold, "HH:mm:ss");

      // 6. Final Comparison
      return punchTimeStr > lateThresholdStr
        ? AttendanceStatus.LATE
        : AttendanceStatus.PRESENT;
    } catch (error) {
      logger.error("Error in calculateAttendanceStatus logic:", error);
      // Fallback to PRESENT so the sync continues for other employees
      return AttendanceStatus.PRESENT;
    }
  }

  private findHolidayForDate(
    workDateStr: string,
    holidays: { startDate: Date; endDate: Date | null; name?: string }[],
  ) {
    return holidays.find((h) => {
      const hStartStr = h.startDate.toISOString().split("T")[0];
      const hEndStr = h.endDate
        ? h.endDate.toISOString().split("T")[0]
        : hStartStr;
      return workDateStr >= hStartStr && workDateStr <= hEndStr;
    });
  }

  private isDateInHolidayRange(
    workDateStr: string,
    holidays: { startDate: Date; endDate: Date | null }[],
  ): boolean {
    return !!this.findHolidayForDate(workDateStr, holidays);
  }

  /** Re-evaluate attendance after a holiday is removed from the calendar. */
  async revertHolidayAttendance(
    tenantId: string,
    startDate: Date,
    endDate: Date,
    settings?: any,
  ) {
    const tz = settings?.timezone || "Asia/Karachi";
    const shiftDefaults = {
      startTime: settings?.defaultShiftStartTime,
      endTime: settings?.defaultShiftEndTime,
    };
    const now = toZonedTime(new Date(), tz);
    const todayStr = format(now, "yyyy-MM-dd");
    const startStr = format(toZonedTime(startDate, tz), "yyyy-MM-dd");
    const endStr = format(toZonedTime(endDate, tz), "yyyy-MM-dd");

    const rowsToRevert = await prisma.attendance.findMany({
      where: {
        tenantId,
        deletedAt: null,
        workDate: { gte: startStr, lte: endStr },
        status: { in: [AttendanceStatus.HOLIDAY, AttendanceStatus.PRESENT] },
        source: "system",
      },
      include: { employee: { include: { shift: true } } },
    });

    for (const row of rowsToRevert) {
      if (row.checkIn) {
        const punchLocal = parse(row.checkIn, "yyyy-MM-dd HH:mm:ss", new Date());
        const newStatus = row.employee?.shift
          ? this.calculateAttendanceStatus(punchLocal, row.employee.shift)
          : AttendanceStatus.PRESENT;
        await prisma.attendance.update({
          where: { id: row.id },
          data: { status: newStatus },
        });
        continue;
      }

      const shift = row.employee?.shift;
      if (shift) {
        const shiftWindow = getShiftWindowForPunch(
          fromZonedTime(`${row.workDate}T12:00:00`, tz),
          shift,
          tz,
          shiftDefaults,
        );
        const pendingPunch = await prisma.rawPunch.findFirst({
          where: {
            tenantId,
            employeeId: row.employeeId,
            isValid: true,
            timestamp: {
              gte: shiftWindow.shiftStart,
              lte: shiftWindow.shiftEnd,
            },
          },
        });
        if (pendingPunch) continue;
      }

      if (row.workDate === todayStr && shift) {
        const shiftStart = parse(
          `${todayStr} ${shift.startTime}`,
          "yyyy-MM-dd HH:mm:ss",
          new Date(),
        );
        if (now < shiftStart) {
          await prisma.attendance.delete({ where: { id: row.id } });
          continue;
        }
      }

      await prisma.attendance.update({
        where: { id: row.id },
        data: { status: AttendanceStatus.ABSENT, source: "system" },
      });
    }

    const dateRange = eachDayOfInterval({
      start: toZonedTime(startDate, tz),
      end: toZonedTime(endDate, tz),
    });
    for (const date of dateRange) {
      await this.generateAbsents(tenantId, settings, date);
    }

    attendanceEvents.emit({ type: "attendance.updated", tenantId });
  }

  private filterPrematureAbsentRows(
    records: any[],
    tz: string,
    shiftDefaults?: { startTime?: string; endTime?: string },
  ) {
    const nowUtc = new Date();
    const todayKey = formatInTimeZone(nowUtc, tz, "yyyy-MM-dd");

    return records.filter((record) => {
      if (record.status !== AttendanceStatus.ABSENT) return true;
      if (record.checkIn) return true;
      if (record.source !== "system") return true;
      if (record.isManualEdit) return true;
      if (record.workDate > todayKey) return false;

      const shift = record.employee?.shift
        ? this.resolveEffectiveShift(record.employee.shift, shiftDefaults)
        : null;
      if (!shift?.startTime || !shift?.endTime) return true;

      return isWorkDateAbsentEligible(
        record.workDate,
        nowUtc,
        shift,
        tz,
        shiftDefaults,
      );
    });
  }

  private async removePrematureAbsentRecords(
    tenantId: string,
    tz: string,
    shiftDefaults?: { startTime?: string; endTime?: string },
  ) {
    const nowUtc = new Date();
    const todayKey = formatInTimeZone(nowUtc, tz, "yyyy-MM-dd");
    const shiftLookupDefaults = {
      startTime: shiftDefaults?.startTime,
      endTime: shiftDefaults?.endTime,
    };

    const deletedFuture = await prisma.attendance.deleteMany({
      where: {
        tenantId,
        deletedAt: null,
        status: AttendanceStatus.ABSENT,
        source: "system",
        checkIn: null,
        isManualEdit: false,
        workDate: { gt: todayKey },
      },
    });
    if (deletedFuture.count > 0) {
      logger.info(
        `Removed ${deletedFuture.count} future absent record(s) for tenant ${tenantId}`,
      );
    }

    const absents = await prisma.attendance.findMany({
      where: {
        tenantId,
        deletedAt: null,
        status: AttendanceStatus.ABSENT,
        source: "system",
        checkIn: null,
        isManualEdit: false,
        workDate: { gte: todayKey },
      },
      include: { employee: { include: { shift: true } } },
    });

    for (const row of absents) {
      const shift = this.resolveEffectiveShift(
        row.employee?.shift,
        shiftLookupDefaults,
      );

      if (
        isWorkDateAbsentEligible(
          row.workDate,
          nowUtc,
          shift,
          tz,
          shiftLookupDefaults,
        )
      ) {
        continue;
      }

      await prisma.attendance.delete({ where: { id: row.id } });
      logger.info(
        `Removed premature absent for employee ${row.employeeId} on ${row.workDate}`,
      );
    }
  }

  private collectWorkDatesForAbsentEvaluation(
    targetDate: Date,
    nowUtc: Date,
    tz: string,
    shift: { startTime: string; endTime: string; crossesMidnight?: boolean },
    shiftDefaults: { startTime?: string; endTime?: string },
  ): Set<string> {
    const todayKey = formatInTimeZone(nowUtc, tz, "yyyy-MM-dd");
    const targetKey = formatInTimeZone(targetDate, tz, "yyyy-MM-dd");
    const calendarDates = new Set<string>();

    const isLiveRun =
      Math.abs(targetDate.getTime() - nowUtc.getTime()) < 5 * 60_000;

    if (isLiveRun) {
      calendarDates.add(todayKey);
      calendarDates.add(previousDateStr(todayKey, tz));
    } else if (targetKey <= todayKey) {
      calendarDates.add(targetKey);
      calendarDates.add(previousDateStr(targetKey, tz));
    }

    const workDates = new Set<string>();
    for (const calendarDate of calendarDates) {
      const shiftWindow = getShiftWindowForPunch(
        fromZonedTime(`${calendarDate}T12:00:00`, tz),
        shift,
        tz,
        shiftDefaults,
      );
      workDates.add(shiftWindow.workDateKey);
    }

    return workDates;
  }

  async generateAbsents(
    tenantId: string,
    settings?: any,
    targetDate: Date = new Date(),
  ) {
    const tz = settings?.timezone || "Asia/Karachi";
    const shiftLookupDefaults = {
      startTime: settings?.defaultShiftStartTime,
      endTime: settings?.defaultShiftEndTime,
    };
    const workingDayIndexSet = buildWorkingDayIndexSet(
      resolveWorkingDays(settings),
    );
    const holidays = await prisma.holiday.findMany({ where: { tenantId } });
    const nowUtc = new Date();

    await this.removePrematureAbsentRecords(tenantId, tz, shiftLookupDefaults);

    const activeEmployees = await prisma.employee.findMany({
      where: {
        tenantId,
        status: "active",
        deletedAt: null,
      },
      include: { shift: true },
    });

    for (const employee of activeEmployees) {
      const effectiveShift = this.resolveEffectiveShift(
        employee.shift,
        shiftLookupDefaults,
      );

      const workDates = this.collectWorkDatesForAbsentEvaluation(
        targetDate,
        nowUtc,
        tz,
        effectiveShift,
        shiftLookupDefaults,
      );

      for (const workDateStr of workDates) {
        if (
          !isCompanyWorkingDateKey(workDateStr, tz, workingDayIndexSet) ||
          !isEmployeeExpectedWorkDay(
            workDateStr,
            tz,
            workingDayIndexSet,
            effectiveShift.daysOfWeek,
          )
        ) {
          continue;
        }

        if (this.isDateInHolidayRange(workDateStr, holidays)) {
          continue;
        }

        if (
          !isWorkDateAbsentEligible(
            workDateStr,
            nowUtc,
            effectiveShift,
            tz,
            shiftLookupDefaults,
          )
        ) {
          continue;
        }

        const existing = await prisma.attendance.findUnique({
          where: {
            employeeId_workDate: {
              employeeId: employee.id,
              workDate: workDateStr,
            },
          },
        });

        if (existing) continue;

        const shiftWindow = getShiftWindowForPunch(
          fromZonedTime(`${workDateStr}T12:00:00`, tz),
          effectiveShift,
          tz,
          shiftLookupDefaults,
        );

        const pendingPunch = await prisma.rawPunch.findFirst({
          where: {
            tenantId,
            employeeId: employee.id,
            isValid: true,
            timestamp: {
              gte: shiftWindow.shiftStart,
              lte: shiftWindow.shiftEnd,
            },
          },
        });
        if (pendingPunch) continue;

        await prisma.attendance.create({
          data: {
            employeeId: employee.id,
            shiftId: employee.shiftId,
            workDate: workDateStr,
            tenantId,
            status: AttendanceStatus.ABSENT,
            totalHours: new Decimal(0),
            source: "system",
          },
        });

        logger.info(
          `Marked Employee ${employee.id} as ABSENT for ${workDateStr}`,
        );
      }
    }
  }

  async backfillAbsents(
    employees: any[],
    startDate: Date,
    endDate: Date,
    tenantId: string,
    settings: any,
  ) {
    const dateRange = eachDayOfInterval({ start: startDate, end: endDate });
    const tz = settings?.timezone || "Asia/Karachi";
    const now = toZonedTime(new Date(), tz);
    const todayStr = format(now, "yyyy-MM-dd");

    // 1. Fetch holidays once for the tenant
    const holidays = await prisma.holiday.findMany({ where: { tenantId } });

    const workingDayIndexSet = buildWorkingDayIndexSet(
      resolveWorkingDays(settings),
    );

    for (const date of dateRange) {
      const localTime = toZonedTime(date, tz);
      const workDateStr = format(localTime, "yyyy-MM-dd");

      if (!isCompanyWorkingDateKey(workDateStr, tz, workingDayIndexSet)) {
        continue;
      }

      const holidayMatch = this.findHolidayForDate(workDateStr, holidays);

      // console.log(holidays, holidayMatch, workDateStr);

      for (const employee of employees) {
        if (
          !isEmployeeExpectedWorkDay(
            workDateStr,
            tz,
            workingDayIndexSet,
            employee.shift?.daysOfWeek,
          )
        ) {
          continue;
        }
        if (holidayMatch) {
          logger.info(
            `Backfill: Found holiday "${holidayMatch.name}" on ${workDateStr}, marking Employee ${employee.id} as HOLIDAY if no record exists.`,
          );
        }

        const shiftWindow = getShiftWindowForPunch(
          fromZonedTime(`${workDateStr}T12:00:00`, tz),
          employee.shift,
          tz,
          {
            startTime: settings?.defaultShiftStartTime,
            endTime: settings?.defaultShiftEndTime,
          },
        );
        const employeeWorkDate = shiftWindow.workDateKey;

        const pendingPunch = await prisma.rawPunch.findFirst({
          where: {
            tenantId,
            employeeId: employee.id,
            isValid: true,
            timestamp: {
              gte: shiftWindow.shiftStart,
              lte: shiftWindow.shiftEnd,
            },
          },
        });

        if (pendingPunch) {
          if (holidayMatch) {
            await prisma.attendance.updateMany({
              where: {
                employeeId: employee.id,
                workDate: employeeWorkDate,
                tenantId,
              },
              data: { status: AttendanceStatus.HOLIDAY },
            });
          }
          continue;
        }

        const existing = await prisma.attendance.findUnique({
          where: {
            employeeId_workDate: {
              employeeId: employee.id,
              workDate: employeeWorkDate,
            },
          },
        });

        if (holidayMatch) {
          await prisma.attendance.upsert({
            where: {
              employeeId_workDate: {
                employeeId: employee.id,
                workDate: employeeWorkDate,
              },
            },
            update: { status: AttendanceStatus.HOLIDAY },
            create: {
              employeeId: employee.id,
              shiftId: employee.shiftId!,
              workDate: employeeWorkDate,
              tenantId,
              status: AttendanceStatus.HOLIDAY,
              totalHours: new Decimal(0),
              source: "system",
            },
          });
          continue;
        }

        if (
          existing &&
          !existing.checkIn &&
          !holidayMatch &&
          (existing.status === AttendanceStatus.HOLIDAY ||
            existing.status === AttendanceStatus.PRESENT)
        ) {
          if (workDateStr === todayStr) {
            const shiftStart = parse(
              `${todayStr} ${employee.shift.startTime}`,
              "yyyy-MM-dd HH:mm:ss",
              new Date(),
            );
            if (now < shiftStart) {
              await prisma.attendance.delete({ where: { id: existing.id } });
              continue;
            }
          }
          await prisma.attendance.update({
            where: { id: existing.id },
            data: { status: AttendanceStatus.ABSENT, source: "system" },
          });
          continue;
        }

        if (existing) continue;

        await prisma.attendance.create({
          data: {
            employeeId: employee.id,
            shiftId: employee.shiftId!,
            workDate: employeeWorkDate,
            tenantId,
            status: AttendanceStatus.ABSENT,
            totalHours: new Decimal(0),
            source: "system",
          },
        });
      }
    }
  }

  private normalizeHHmm(raw?: string | null, fallback = "09:00"): string {
    if (!raw) return fallback;
    const trimmed = raw.trim();
    const match = trimmed.match(/^(\d{1,2}):(\d{2})/);
    if (match) {
      return `${match[1].padStart(2, "0")}:${match[2]}`;
    }
    return fallback;
  }

  private extractTimePart(raw?: string | null): string | null {
    if (!raw) return null;
    if (raw.includes(" ")) {
      return raw.split(" ")[1]?.substring(0, 5) ?? null;
    }
    return raw.substring(0, 5);
  }

  private addMinutesToHHmm(hhmm: string, minutes: number): string {
    const [h, m] = hhmm.split(":").map(Number);
    const total = h * 60 + m + minutes;
    const normalized = ((total % (24 * 60)) + 24 * 60) % (24 * 60);
    const nh = Math.floor(normalized / 60);
    const nm = normalized % 60;
    return `${String(nh).padStart(2, "0")}:${String(nm).padStart(2, "0")}`;
  }

  private computeTotalHours(
    checkInStr: string | null,
    checkOutStr: string | null,
  ): Decimal {
    return new Decimal(this.computeTotalMinutes(checkInStr, checkOutStr) / 60)
      .toDecimalPlaces(2);
  }

  private computeTotalMinutes(
    checkInStr: string | null,
    checkOutStr: string | null,
  ): number {
    const inPart = this.extractTimePart(checkInStr);
    const outPart = this.extractTimePart(checkOutStr);
    if (!inPart || !outPart) return 0;
    const [inH, inM] = inPart.split(":").map(Number);
    const [outH, outM] = outPart.split(":").map(Number);
    if ([inH, inM, outH, outM].some((n) => Number.isNaN(n))) return 0;
    let minutes = outH * 60 + outM - (inH * 60 + inM);
    if (minutes < 0) minutes += 24 * 60;
    return Math.max(0, minutes);
  }

  private minutesFromHHmm(raw?: string | null): number | null {
    const part = this.extractTimePart(raw);
    if (!part) return null;
    const [h, m] = part.split(":").map(Number);
    if (Number.isNaN(h) || Number.isNaN(m)) return null;
    return h * 60 + m;
  }

  private buildUpsertArgs(
    tenantId: string,
    update: {
      employeeId: string;
      workDate: string;
      status: string;
      checkIn?: string | null;
      checkOut?: string | null;
      overrideReason?: string;
      waiveLate?: boolean;
      existingFlags?: Record<string, unknown>;
    },
    adminId: string,
    employee?: {
      id: string;
      shiftId: string;
      policyId?: string | null;
      policy?: {
        id: string;
        gracePeriodMinutes?: number;
        lateThresholdMinutes?: number;
        earlyOutThresholdMinutes?: number;
        halfDayThresholdMinutes?: number;
        presentThresholdMinutes?: number;
        otThresholdMinutes?: number;
        defaultBreakMinutes?: number;
        requireOtApproval?: boolean;
      } | null;
      department?: {
        policy?: {
          id: string;
          gracePeriodMinutes?: number;
          lateThresholdMinutes?: number;
          earlyOutThresholdMinutes?: number;
          halfDayThresholdMinutes?: number;
          presentThresholdMinutes?: number;
          otThresholdMinutes?: number;
          defaultBreakMinutes?: number;
          requireOtApproval?: boolean;
        } | null;
      } | null;
      shift: {
        startTime: string;
        endTime: string;
        clockInLateMargin?: number;
        gracePeriod?: number;
        halfDayLimit?: number;
      } | null;
    },
  ) {
    const { employeeId, workDate, status, checkIn, checkOut, overrideReason, waiveLate, existingFlags } =
      update;

    if (!employeeId || !workDate) {
      throw new Error("Missing employeeId or workDate for an update record.");
    }

    const normalizedStatus = status.toUpperCase() as AttendanceStatus;
    const shift = employee?.shift;
    const policy = employee?.policy ?? employee?.department?.policy ?? null;
    const startDefault = this.normalizeHHmm(shift?.startTime, "09:00");
    const endDefault = this.normalizeHHmm(shift?.endTime, "17:00");
    const halfDayEndDefault = this.addMinutesToHHmm(
      startDefault,
      shift?.halfDayLimit ?? 240,
    );

    const checkInPart = this.extractTimePart(checkIn);
    const checkOutPart = this.extractTimePart(checkOut);

    const noTimeStatuses: AttendanceStatus[] = [
      AttendanceStatus.ABSENT,
      AttendanceStatus.PAID_LEAVE,
      AttendanceStatus.LEAVE,
    ];

    let checkInStr: string | null = null;
    let checkOutStr: string | null = null;

    if (!noTimeStatuses.includes(normalizedStatus)) {
      if (normalizedStatus === AttendanceStatus.HALF_DAY) {
        checkInStr = checkInPart
          ? `${workDate} ${checkInPart}:00`
          : `${workDate} ${startDefault}:00`;
        checkOutStr = checkOutPart
          ? `${workDate} ${checkOutPart}:00`
          : `${workDate} ${halfDayEndDefault}:00`;
      } else {
        checkInStr = checkInPart
          ? `${workDate} ${checkInPart}:00`
          : `${workDate} ${startDefault}:00`;
        checkOutStr = checkOutPart
          ? `${workDate} ${checkOutPart}:00`
          : `${workDate} ${endDefault}:00`;
      }
    }

    let finalStatus = normalizedStatus;
    if (
      checkInStr &&
      shift &&
      (finalStatus === AttendanceStatus.PRESENT ||
        finalStatus === AttendanceStatus.LATE)
    ) {
      const punchLocal = parse(checkInStr, "yyyy-MM-dd HH:mm:ss", new Date());
      finalStatus = this.calculateAttendanceStatus(punchLocal, shift);
    }

    const totalWorkedMinutes = this.computeTotalMinutes(checkInStr, checkOutStr);
    const breakMinutes =
      totalWorkedMinutes > (policy?.defaultBreakMinutes ?? 0)
        ? policy?.defaultBreakMinutes ?? 0
        : 0;
    const payableMinutes = Math.max(0, totalWorkedMinutes - breakMinutes);
    const checkInMinutes = this.minutesFromHHmm(checkInStr);
    const checkOutMinutes = this.minutesFromHHmm(checkOutStr);
    const shiftStartMinutes = this.minutesFromHHmm(startDefault) ?? 9 * 60;
    const shiftEndMinutes = this.minutesFromHHmm(endDefault) ?? 17 * 60;
    const grace = policy?.gracePeriodMinutes ?? shift?.clockInLateMargin ?? shift?.gracePeriod ?? 0;
    const earlyGrace = policy?.earlyOutThresholdMinutes ?? 0;
    const otThreshold = policy?.otThresholdMinutes ?? 8 * 60;
    let lateMinutes =
      checkInMinutes == null
        ? 0
        : Math.max(0, checkInMinutes - shiftStartMinutes - grace);
    const earlyOutMinutes =
      checkOutMinutes == null
        ? 0
        : Math.max(0, shiftEndMinutes - checkOutMinutes - earlyGrace);
    const overtimeMinutes = Math.max(0, payableMinutes - otThreshold);
    const approvedOvertimeMinutes = policy?.requireOtApproval ? 0 : overtimeMinutes;
    const totalHours = new Decimal(Math.max(0, payableMinutes / 60)).toDecimalPlaces(2);

    const baseFlags =
      existingFlags && typeof existingFlags === "object" ? { ...existingFlags } : {};
    const flags: Record<string, unknown> = { ...baseFlags };
    const shouldWaiveLate = waiveLate === true || flags.LATE_WAIVED === true;

    if (shouldWaiveLate) {
      if (waiveLate === true) {
        flags.LATE = false;
        flags.LATE_WAIVED = true;
        flags.LATE_WAIVED_AT = new Date().toISOString();
        flags.LATE_WAIVED_BY = adminId;
      }
      lateMinutes = 0;
      if (finalStatus === AttendanceStatus.LATE) {
        finalStatus = AttendanceStatus.PRESENT;
      }
    } else if (lateMinutes > 0) {
      flags.LATE = true;
      delete flags.LATE_WAIVED;
      delete flags.LATE_WAIVED_AT;
      delete flags.LATE_WAIVED_BY;
    }

    let statusReason =
      lateMinutes > 0
        ? `Late by ${lateMinutes} minute(s)`
        : earlyOutMinutes > 0
          ? `Early out by ${earlyOutMinutes} minute(s)`
          : null;

    return {
      where: {
        employeeId_workDate: {
          employeeId,
          workDate,
        },
      },
      update: {
        status: finalStatus,
        checkIn: checkInStr,
        checkOut: checkOutStr,
        shiftId: employee?.shiftId ?? null,
        policyId: policy?.id ?? employee?.policyId ?? null,
        totalHours,
        breakMinutes,
        lateMinutes,
        earlyOutMinutes,
        overtimeMinutes,
        approvedOvertimeMinutes,
        totalWorkedMinutes,
        payableMinutes,
        statusReason,
        flags,
        method: "MANUAL",
        isManualEdit: true,
        updatedBy: adminId,
        overrideReason,
        source: "manual",
        isOverride: true,
        isOverridden: true,
      },
      create: {
        tenantId,
        employeeId,
        workDate,
        status: finalStatus,
        checkIn: checkInStr,
        checkOut: checkOutStr,
        shiftId: employee?.shiftId ?? null,
        policyId: policy?.id ?? employee?.policyId ?? null,
        totalHours,
        breakMinutes,
        lateMinutes,
        earlyOutMinutes,
        overtimeMinutes,
        approvedOvertimeMinutes,
        totalWorkedMinutes,
        payableMinutes,
        statusReason,
        flags,
        method: "MANUAL",
        isManualEdit: true,
        updatedBy: adminId,
        overrideReason,
        source: "manual",
        isOverride: true,
        isOverridden: true,
      },
    };
  }

  private buildUpsertFn() {
    return (
      tenantId: string,
      update: {
        employeeId: string;
        workDate: string;
        status: string;
        checkIn?: string | null;
        checkOut?: string | null;
        overrideReason?: string;
        waiveLate?: boolean;
        existingFlags?: Record<string, unknown>;
      },
      adminId: string,
      employee: any,
    ) => this.buildUpsertArgs(tenantId, update, adminId, employee);
  }

  async upsertSingle(
    tenantId: string,
    update: any,
    adminId: string,
    requestId?: string | null,
  ) {
    return applyManualUpsertWithAudit(
      tenantId,
      update,
      adminId,
      this.buildUpsertFn(),
      requestId,
    );
  }

  async bulkManualUpdate(
    tenantId: string,
    updates: any[],
    adminId: string,
    defaultReason?: string,
    requestId?: string | null,
  ) {
    return applyManualBulkWithAudit(
      tenantId,
      updates,
      adminId,
      this.buildUpsertFn(),
      defaultReason,
      requestId,
    );
  }

  async updateManualById(
    tenantId: string,
    attendanceId: string,
    payload: any,
    adminId: string,
    timezone: string,
    requestId?: string | null,
  ) {
    return applyManualUpdateByIdWithAudit(
      tenantId,
      attendanceId,
      payload,
      adminId,
      timezone,
      this.buildUpsertFn(),
      requestId,
    );
  }

  async deleteManual(
    tenantId: string,
    attendanceId: string,
    adminId: string,
    reason: string | undefined,
    requestId?: string | null,
  ) {
    return applyManualDeleteWithAudit(
      tenantId,
      attendanceId,
      adminId,
      reason,
      requestId,
    );
  }

  async getManualAudits(
    tenantId: string,
    filters?: { employeeId?: string; workDate?: string; limit?: number },
  ) {
    return listAttendanceManualAudits(tenantId, filters);
  }


  // modules/attendance/attendance.service.ts

async repairAttendanceTimezone(tenantId: string, hourOffset: number) {
  const offsetString = `${hourOffset} hours`;

  return await prisma.$executeRaw`
    UPDATE "Attendance"
    SET 
      "checkIn" = TO_CHAR("checkIn"::timestamp + ${offsetString}::interval, 'YYYY-MM-DD"T"HH24:MI:SS'),
      "checkOut" = CASE 
        WHEN "checkOut" IS NOT NULL 
        THEN TO_CHAR("checkOut"::timestamp + ${offsetString}::interval, 'YYYY-MM-DD"T"HH24:MI:SS')
        ELSE NULL 
      END
    WHERE "tenantId" = ${tenantId}
  `;
}


  // modules/attendance/attendance.service.ts
  async getHeatmapData(
    tenantId: string,
    filters: {
      employeeId?: string;
      startDate: Date;
      endDate: Date;
    },
    settings?: any,
  ) {
    const tz = settings?.timezone || "Asia/Karachi";
    const workingDayIndexSet = buildWorkingDayIndexSet(
      resolveWorkingDays(settings),
    );
    const startString = filters.startDate.toISOString().split("T")[0];
    const endString = filters.endDate.toISOString().split("T")[0];
    const workingKeys = listWorkingDateKeysInRange(
      startString,
      endString,
      tz,
      workingDayIndexSet,
    );

    const records = await prisma.attendance.findMany({
      where: tenantVisibleAttendance(tenantId, {
        ...(filters.employeeId ? { employeeId: filters.employeeId } : {}),
        ...(workingKeys.length > 0
          ? { workDate: { in: workingKeys } }
          : { workDate: { gte: startString, lte: endString } }),
      }),
      select: {
        employeeId: true,
        checkIn: true,
        checkOut: true,
        totalHours: true,
        status: true, // Used to determine "late"
      },
    });

    const inactiveDateMap = await getEmployeeInactiveDateMap(
      tenantId,
      tz,
      filters.employeeId,
    );

    return records
      .filter((record) => {
        const inactiveDateKey = inactiveDateMap.get(record.employeeId) ?? null;
        const workDate = record.checkIn?.split(" ")[0] ?? "";
        return !isWorkDateAfterInactive(workDate, inactiveDateKey);
      })
      .map((record) => {
      const hours = Number(record.totalHours || 0);

      // Determine status for UI colors
      const isLate = record.status === "LATE";
      const isOvertime = hours > 9;

      // Calculate score for the getScoreColor function
      let score = 100;
      if (isLate) score -= 20;
      if (hours < 4) score -= 30;

      return {
        employeeId: record.employeeId,
        // CRITICAL: Extract only YYYY-MM-DD to match frontend dataMap.set(point.date, point)
        date: record.checkIn?.split(" ")[0],
        checkIn: record.checkIn,
        checkOut: record.checkOut,
        workedHours: hours,
        score: score,
        late: isLate,
        earlyLeave: false, // Defaulting as field was missing in your DB
        overtime: isOvertime,
      };
    });
  }
}
