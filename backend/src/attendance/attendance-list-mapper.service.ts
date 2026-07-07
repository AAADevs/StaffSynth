/**
 * Rich attendance list response — parity with staffsynth-front attendance-list-service
 */

import { formatInTimeZone, fromZonedTime } from "date-fns-tz";

export interface AttendanceListItem {
  id: string;
  employeeId: string;
  employeeName: string;
  workDate: string;
  clockIn: string | null;
  clockOut: string | null;
  clockInDisplay: string | null;
  clockOutDisplay: string | null;
  workHours: number;
  status: string;
  attendanceStatus: string;
  source: string;
  isManual: boolean;
  isOverride: boolean;
  isOvertime: boolean;
  overtimeEligible?: boolean;
  overtimeMinutes: number;
  device: string | null;
  deviceId: string | null;
  recordType?: string;
  holidayId?: string;
  holidayName?: string;
  biometricStatus?: string | null;
  deviceLogHash?: string | null;
  hasOverride?: boolean;
  attendanceFlag?: {
    severity: "red" | "yellow";
    code: string;
    label: string;
  } | null;
}

function mapStatusLabel(status: string): string {
  const s = status.toUpperCase();
  const map: Record<string, string> = {
    PRESENT: "Present",
    ABSENT: "Absent",
    LATE: "Present",
    HALF_DAY: "Half Day",
    PAID_LEAVE: "Paid Leave",
    LEAVE: "Leave",
    HOLIDAY: "Holiday",
  };
  return map[s] ?? status;
}

function toDisplayTime(
  value: string | null | undefined,
  timezone: string,
): string | null {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(value)) {
    return value.slice(11, 16);
  }
  try {
    const d = value.includes("T")
      ? new Date(value)
      : fromZonedTime(value.replace(" ", "T"), timezone);
    if (isNaN(d.getTime())) return null;
    return formatInTimeZone(d, timezone, "HH:mm");
  } catch {
    return value.length >= 16 ? value.slice(11, 16) : null;
  }
}

const NAIVE_LOCAL_DATETIME = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/;

/** Pass naive company-local DB times through; only convert true UTC/ISO values. */
function toApiClockValue(
  value: string | null | undefined,
  timezone: string,
): string | null {
  if (!value) return null;
  if (NAIVE_LOCAL_DATETIME.test(value)) return value;
  if (value.includes("T") && value.endsWith("Z")) return value;
  try {
    const d = value.includes("T")
      ? new Date(value)
      : fromZonedTime(value.replace(" ", "T"), timezone);
    return isNaN(d.getTime()) ? null : d.toISOString();
  } catch {
    return null;
  }
}

function timeToMinutes(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = value.match(/(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return null;
  return hours * 60 + minutes;
}

function isLateArrival(record: any): boolean {
  if (String(record.status ?? "").toUpperCase() === "LATE") return true;

  const shift = record.employee?.shift;
  const shiftStart = timeToMinutes(shift?.startTime);
  const checkIn = timeToMinutes(record.checkIn);
  if (shiftStart == null || checkIn == null) return false;

  const lateMargin = Number(
    shift?.clockInLateMargin ?? shift?.gracePeriod ?? 0,
  );
  return checkIn > shiftStart + lateMargin;
}

function buildAttendanceFlag(record: any): AttendanceListItem["attendanceFlag"] {
  const flags = record.flags && typeof record.flags === "object" ? record.flags : {};

  if (flags.OFF_SHIFT_PUNCH || record.biometricStatus === "off_shift") {
    return {
      severity: "red",
      code: "OFF_SHIFT_PUNCH",
      label: "Biometric punch outside assigned shift",
    };
  }

  if (flags.SESSION_CONFLICT) {
    return {
      severity: "red",
      code: "SESSION_CONFLICT",
      label: "Punch sequence conflict",
    };
  }

  const isLate = !flags.LATE_WAIVED && (flags.LATE || isLateArrival(record));
  if (isLate || flags.EARLY_EXIT || flags.OT) {
    return {
      severity: "yellow",
      code: isLate ? "LATE" : flags.EARLY_EXIT ? "EARLY_EXIT" : "OT",
      label: isLate
        ? "Late punch"
        : flags.EARLY_EXIT
          ? "Early exit punch"
          : "Overtime punch",
    };
  }

  return null;
}

export function mapAttendanceRecordToListItem(
  record: any,
  timezone: string,
): AttendanceListItem {
  const employee = record.employee;
  const employeeName = employee
    ? `${employee.firstName ?? ""} ${employee.lastName ?? ""}`.trim()
    : record.employeeName ?? "";

  const workHours = Number(record.totalHours ?? 0);

  const rawCheckIn = record.checkIn as string | null | undefined;
  let rawCheckOut = record.checkOut as string | null | undefined;
  if (rawCheckOut && rawCheckIn && rawCheckOut === rawCheckIn) {
    rawCheckOut = null;
  }

  const hasOpenSession = Boolean(rawCheckIn && !rawCheckOut);
  const canShowOvertime = employee?.overtimeEligible === true;
  const overtimeMinutes = hasOpenSession || !canShowOvertime
    ? 0
    : Number(record.overtimeMinutes ?? Math.max(0, Math.round((workHours - 8) * 60)));
  const source = record.source ?? (record.isManualEdit ? "manual" : "biometric");
  const isOverride = record.isOverride ?? record.isOverridden ?? false;

  const statusLabel = mapStatusLabel(record.status ?? "PRESENT");

  return {
    id: record.id,
    employeeId: record.employeeId,
    employeeName,
    workDate: record.workDate,
    clockIn: toApiClockValue(rawCheckIn, timezone),
    clockOut: toApiClockValue(rawCheckOut, timezone),
    clockInDisplay: toDisplayTime(rawCheckIn, timezone),
    clockOutDisplay: toDisplayTime(rawCheckOut, timezone),
    workHours: hasOpenSession ? 0 : workHours,
    status: hasOpenSession ? "Active" : statusLabel,
    attendanceStatus: hasOpenSession
      ? "active"
      : (record.status ?? "PRESENT").toLowerCase(),
    source,
    isManual: source === "manual" || record.isManualEdit === true,
    isOverride,
    hasOverride: isOverride,
    isOvertime: overtimeMinutes > 0,
    overtimeEligible: canShowOvertime,
    overtimeMinutes,
    device: record.device?.name ?? record.deviceName ?? null,
    deviceId: record.deviceId ?? null,
    recordType: record.recordType,
    holidayId: record.holidayId,
    holidayName: record.holidayName,
    biometricStatus:
      record.biometricStatus ??
      (source === "biometric" && record.deviceId ? "success" : null),
    deviceLogHash: record.deviceLogHash ?? null,
    attendanceFlag: buildAttendanceFlag(record),
  };
}

export function mapActiveSessionToListItem(
  record: any,
  timezone: string,
): AttendanceListItem {
  const item = mapAttendanceRecordToListItem(record, timezone);
  return {
    ...item,
    recordType: "session",
    attendanceStatus: "active",
    status: "Active",
  };
}
