/**
 * Attendance List Service
 *
 * Returns the attendance list for a date range, derived from raw biometric
 * punches (the single source of truth) and classified by shift configuration.
 *
 * PHASE 1 ARCHITECTURE:
 *   1. raw_attendance_logs is the source of truth — every punch lives here
 *   2. For each (employee, workDate), we group all punches and apply the
 *      shift-based classifier to identify the earliest CLOCK_IN and the
 *      latest CLOCK_OUT
 *   3. Status is computed from workMinutes + company policy thresholds
 *   4. Manually-entered records (from attendance_days with source="manual")
 *      take precedence over computed records — admin truth wins over device
 *   5. All timestamps are stored in UTC and converted to company TZ at the
 *      response boundary
 */

import { fromZonedTime, formatInTimeZone, toZonedTime } from "date-fns-tz";

import { storage, RawAttendanceLogModel } from "../storage";
import { AttendanceDayModel } from "../models/attendance-engine";
import {
  classifyPunch,
  buildShiftConfig,
  type ShiftConfig,
} from "./shift-punch-classifier";
import { resolveLogicalWorkDateKey } from "./shift-window-service";

/* ======================================================
   TYPES
====================================================== */

export type AttendanceListStatus =
  | "Present"
  | "Absent"
  | "Half Day"
  | "Paid Leave"
  | "Active"
  | "Manual"
  | "Overridden";

export interface AttendanceListItem {
  id: string;
  employeeId: string;
  employeeName: string;
  workDate: string;
  clockIn: string | null;          // ISO UTC
  clockOut: string | null;         // ISO UTC
  clockInDisplay: string | null;   // "HH:mm" in company TZ
  clockOutDisplay: string | null;  // "HH:mm" in company TZ
  workHours: number;
  status: AttendanceListStatus;
  source: "biometric" | "manual" | "system";
  isManual: boolean;
  isOverride: boolean;
  isOvertime: boolean;
  overtimeMinutes: number;
  device: string | null;
}

export interface AttendanceListRequest {
  companyId: string;
  employeeId?: number;
  startDate?: string;
  endDate?: string;
  page: number;
  limit: number;
}

export interface AttendanceListResponse {
  records: AttendanceListItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasMore: boolean;
  timezone: string;
}

/* ======================================================
   HELPERS
====================================================== */

function isoOrNull(v: Date | null): string | null {
  return v ? v.toISOString() : null;
}

function formatTimeInTz(v: Date | null, tz: string): string | null {
  return v ? formatInTimeZone(v, tz, "HH:mm") : null;
}

function getNameFromMap(
  employeeId: number,
  employeeMap: Map<number, any>,
): string {
  const emp = employeeMap.get(employeeId);
  if (!emp) return "Unknown Employee";

  const first = String(emp.firstName || "").trim();
  const last = String(emp.lastName || "").trim();
  const full = `${first} ${last}`.trim();

  return full || String(emp.displayName || emp.email || "Employee");
}

function computeStatus(
  workMinutes: number,
  hasClockIn: boolean,
  hasClockOut: boolean,
  workDate: string,
  todayKey: string,
  presentMinMinutes: number,
  halfdayMinMinutes: number,
  manualStatus?: string,
): AttendanceListStatus {
  // Manual status from attendance_days takes precedence
  const m = String(manualStatus || "").toLowerCase().replace(/_/g, "");
  if (m === "paidleave") return "Paid Leave";
  if (m === "absent") return "Absent";
  if (m === "halfday") return "Half Day";
  if (m === "present") return "Present";

  // Active: today, has clock-in but no clock-out
  if (workDate === todayKey && hasClockIn && !hasClockOut) {
    return "Active";
  }

  // Both punches present — compute by minutes
  if (hasClockIn && hasClockOut) {
    if (workMinutes >= presentMinMinutes) return "Present";
    if (workMinutes >= halfdayMinMinutes) return "Half Day";
    return "Present"; // very short shift, treat as present
  }

  // Only clock-in for past day = treat as Present (forgot to clock out)
  if (hasClockIn && !hasClockOut && workDate !== todayKey) {
    return "Present";
  }

  return "Absent";
}

/* ======================================================
   MAIN SERVICE
====================================================== */

export async function getAttendanceListResponse(
  req: AttendanceListRequest,
): Promise<AttendanceListResponse> {
  const { companyId, employeeId, startDate, endDate, page, limit } = req;

  // ---------------------------------------------------------------
  // 1. Load company settings (timezone + thresholds + working days)
  // ---------------------------------------------------------------
  const settings = await storage.getCompanySettings(companyId);
  const tz: string = (settings as any)?.timezone || "UTC";

  const presentMinMinutes =
    (settings as any)?.minHoursForPresent != null
      ? Math.round((settings as any).minHoursForPresent * 60)
      : 420;
  const halfdayMinMinutes =
    (settings as any)?.minHoursForHalfDay != null
      ? Math.round((settings as any).minHoursForHalfDay * 60)
      : 300;

  // ---------------------------------------------------------------
  // 2. Build the date range (in UTC, derived from company-TZ dates)
  // ---------------------------------------------------------------
  const rangeFilter: any = { companyId };

  if (startDate && endDate) {
    rangeFilter.punchTimeUTC = {
      $gte: fromZonedTime(`${startDate}T00:00:00`, tz),
      $lte: fromZonedTime(`${endDate}T23:59:59.999`, tz),
    };
  }

  if (typeof employeeId === "number" && Number.isFinite(employeeId)) {
    rangeFilter.employeeId = employeeId;
  }

  // ---------------------------------------------------------------
  // 3. Load employees (for name + shift)
  // ---------------------------------------------------------------
  const employees = await storage.getEmployees(companyId);
  const employeeMap = new Map<number, any>(
    (employees || []).map((e: any) => [Number(e.id), e]),
  );

  // ---------------------------------------------------------------
  // 4. Load all raw punches in range
  // ---------------------------------------------------------------
  const rawPunches = await RawAttendanceLogModel.find({
    ...rangeFilter,
    isValid: { $ne: false },
  })
    .sort({ punchTimeUTC: 1 })
    .lean()
    .exec();

  // ---------------------------------------------------------------
  // 5. Load any manual / override records from attendance_days
  //    These take precedence over computed punch records.
  // ---------------------------------------------------------------
  const manualDayRecords = await AttendanceDayModel.find({
    companyId,
    ...(typeof employeeId === "number" ? { employeeId } : {}),
    ...(startDate && endDate
      ? {
          workDate: {
            $gte: fromZonedTime(`${startDate}T00:00:00`, tz),
            $lte: fromZonedTime(`${endDate}T23:59:59.999`, tz),
          },
        }
      : {}),
    source: { $in: ["manual"] },
  })
    .lean()
    .exec();

  // Index manual records by (employeeId, workDateKey)
  const manualMap = new Map<string, any>();
  for (const rec of manualDayRecords as any[]) {
    const key = `${rec.employeeId}::${formatInTimeZone(
      rec.workDate,
      tz,
      "yyyy-MM-dd",
    )}`;
    manualMap.set(key, rec);
  }

  // ---------------------------------------------------------------
  // 6. Group raw punches by (employeeId, workDateKey in company TZ)
  // ---------------------------------------------------------------
  type PunchGroupKey = string;
  type PunchGroup = {
    employeeId: number;
    workDateKey: string;
    punches: any[];
  };

  const grouped = new Map<PunchGroupKey, PunchGroup>();

  for (const punch of rawPunches as any[]) {
    const empId = Number(punch.employeeId);
    if (!Number.isFinite(empId)) continue;

    const employee = employeeMap.get(empId);
    const shift = employee?.shift;
    const shiftConfig: ShiftConfig = buildShiftConfig(shift, {
      defaultShiftStartTime: (settings as any)?.defaultShiftStartTime,
      defaultShiftEndTime: (settings as any)?.defaultShiftEndTime,
    });

    const workDateKey = resolveLogicalWorkDateKey(
      new Date(punch.punchTimeUTC),
      tz,
      {
        startTime: shiftConfig.startTime,
        endTime: shiftConfig.endTime,
        crossesMidnight: shiftConfig.crossesMidnight,
        earlyClockInBuffer: shiftConfig.earlyClockInBuffer,
        lateClockOutBuffer: shiftConfig.lateClockOutBuffer,
      },
    );
    const key = `${empId}::${workDateKey}`;

    let group = grouped.get(key);
    if (!group) {
      group = { employeeId: empId, workDateKey, punches: [] };
      grouped.set(key, group);
    }
    group.punches.push(punch);
  }

  // ---------------------------------------------------------------
  // 7. For each group, classify punches and build the list item
  // ---------------------------------------------------------------
  const todayKey = formatInTimeZone(new Date(), tz, "yyyy-MM-dd");
  const items: AttendanceListItem[] = [];

  for (const group of grouped.values()) {
    const employee = employeeMap.get(group.employeeId);
    if (!employee) continue; // skip orphan punches

    // Apply shift filter — skip days that aren't shift days for this employee
    const shift = employee.shift;
    if (shift?.daysOfWeek && Array.isArray(shift.daysOfWeek)) {
      const dayName = formatInTimeZone(
        fromZonedTime(`${group.workDateKey}T12:00:00`, tz),
        tz,
        "EEEE",
      ).toLowerCase();
      if (!shift.daysOfWeek.includes(dayName)) {
        continue;
      }
    }

    const shiftConfig: ShiftConfig = buildShiftConfig(shift, {
      defaultShiftStartTime: (settings as any)?.defaultShiftStartTime,
      defaultShiftEndTime: (settings as any)?.defaultShiftEndTime,
    });

    // Classify each punch in chronological order
    let earliestClockIn: Date | null = null;
    let latestClockOut: Date | null = null;
    let device: string | null = null;
    const state = { hasClockIn: false, hasClockOut: false };

    for (const punch of group.punches) {
      const result = classifyPunch(
        punch.punchTimeUTC,
        tz,
        shiftConfig,
        state,
      );

      if (result.classification === "CLOCK_IN") {
        if (!earliestClockIn || punch.punchTimeUTC < earliestClockIn) {
          earliestClockIn = new Date(punch.punchTimeUTC);
        }
        state.hasClockIn = true;
        device = punch.deviceId || device;
      } else if (result.classification === "CLOCK_OUT") {
        if (!latestClockOut || punch.punchTimeUTC > latestClockOut) {
          latestClockOut = new Date(punch.punchTimeUTC);
        }
        state.hasClockOut = true;
        device = punch.deviceId || device;
      }
      // UNCLASSIFIED punches are silently skipped — they show up in the
      // raw-logs view for admins but don't affect attendance computation
    }

    // Check if a manual record overrides this day
    const manualKey = `${group.employeeId}::${group.workDateKey}`;
    const manualRecord = manualMap.get(manualKey);

    let clockIn = earliestClockIn;
    let clockOut = latestClockOut;
    let source: "biometric" | "manual" | "system" = "biometric";
    let manualStatusOverride: string | undefined;
    let isOverride = false;

    if (manualRecord) {
      clockIn = manualRecord.clockIn ?? clockIn;
      clockOut = manualRecord.clockOut ?? clockOut;
      source = "manual";
      manualStatusOverride = manualRecord.status;
      isOverride = manualRecord.isOverridden === true;
    }

    // Compute work minutes
    let workMinutes = 0;
    if (clockIn && clockOut) {
      workMinutes = Math.max(
        0,
        Math.floor((clockOut.getTime() - clockIn.getTime()) / 60000),
      );
    }

    // Detect overtime: work minutes beyond shift end + grace
    let isOvertime = false;
    let overtimeMinutes = 0;
    if (clockOut && shiftConfig.endTime) {
      const shiftEndLocal = formatInTimeZone(clockOut, tz, "HH:mm");
      const [eh, em] = shiftConfig.endTime.split(":").map(Number);
      const [ch, cm] = shiftEndLocal.split(":").map(Number);
      const shiftEndMinutes = eh * 60 + em;
      const clockOutMinutes = ch * 60 + cm;
      const beyond = clockOutMinutes - shiftEndMinutes;
      if (beyond > 30) {
        isOvertime = true;
        overtimeMinutes = beyond;
      }
    }

    const status = computeStatus(
      workMinutes,
      !!clockIn,
      !!clockOut,
      group.workDateKey,
      todayKey,
      presentMinMinutes,
      halfdayMinMinutes,
      manualStatusOverride,
    );

    items.push({
      id: manualRecord
        ? String(manualRecord._id)
        : `${group.employeeId}-${group.workDateKey}`,
      employeeId: String(group.employeeId),
      employeeName: getNameFromMap(group.employeeId, employeeMap),
      workDate: group.workDateKey,
      clockIn: isoOrNull(clockIn),
      clockOut: isoOrNull(clockOut),
      clockInDisplay: formatTimeInTz(clockIn, tz),
      clockOutDisplay: formatTimeInTz(clockOut, tz),
      workHours: Number((Math.min(workMinutes, 1440) / 60).toFixed(2)),
      status,
      source,
      isManual: source === "manual",
      isOverride,
      isOvertime,
      overtimeMinutes,
      device,
    });
  }

  // ---------------------------------------------------------------
  // 8. Append manual-only records that have no raw punches
  //    (e.g. paid leave, absent override, future leave pre-mark)
  // ---------------------------------------------------------------
  for (const [key, manualRecord] of manualMap) {
    if (grouped.has(key)) continue; // already handled above
    const empId = Number(manualRecord.employeeId);
    const employee = employeeMap.get(empId);
    if (!employee) continue;

    const workDateKey = key.split("::")[1];
    const status = computeStatus(
      manualRecord.workMinutes || 0,
      !!manualRecord.clockIn,
      !!manualRecord.clockOut,
      workDateKey,
      todayKey,
      presentMinMinutes,
      halfdayMinMinutes,
      manualRecord.status,
    );

    items.push({
      id: String(manualRecord._id),
      employeeId: String(empId),
      employeeName: getNameFromMap(empId, employeeMap),
      workDate: workDateKey,
      clockIn: isoOrNull(manualRecord.clockIn),
      clockOut: isoOrNull(manualRecord.clockOut),
      clockInDisplay: formatTimeInTz(manualRecord.clockIn, tz),
      clockOutDisplay: formatTimeInTz(manualRecord.clockOut, tz),
      workHours: Number(
        (Math.min(manualRecord.workMinutes || 0, 1440) / 60).toFixed(2),
      ),
      status,
      source: "manual",
      isManual: true,
      isOverride: manualRecord.isOverridden === true,
      isOvertime: false,
      overtimeMinutes: 0,
      device: manualRecord.deviceId || null,
    });
  }

  // ---------------------------------------------------------------
  // 9. Sort newest first, then paginate
  // ---------------------------------------------------------------
  // items.sort((a, b) => {
  //   if (a.workDate !== b.workDate) {
  //     return a.workDate < b.workDate ? 1 : -1;
  //   }
  //   return Number(a.employeeId) - Number(b.employeeId);
  // });

  const total = items.length;
  const safePage = Math.max(1, page);
  const safeLimit = Math.max(1, Math.min(limit, 500));
  const start = (safePage - 1) * safeLimit;
  const paged = items.slice(start, start + safeLimit);
  const totalPages = Math.max(1, Math.ceil(total / safeLimit));

  return {
    records: paged,
    total,
    page: safePage,
    limit: safeLimit,
    totalPages,
    hasMore: safePage < totalPages,
    timezone: tz,
  };
}
