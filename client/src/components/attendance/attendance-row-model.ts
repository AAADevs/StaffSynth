import { format } from "date-fns";
import type { AttendanceWithEmployee } from "@/types";
import { formatInCompanyTimezone } from "@/lib/timezone";
import { formatNaiveDateTimeTime, formatServerDisplayTime } from "@/lib/shift-times";

export function safeFormatTime(
  value?: string | Date | null,
  timezone?: string,
  fallback = "—",
  serverDisplay?: string | null,
): string {
  const fromServer = formatServerDisplayTime(serverDisplay);
  if (fromServer) return fromServer;

  if (!value) return fallback;
  try {
    if (typeof value === "string") {
      const naiveTime = formatNaiveDateTimeTime(value);
      if (naiveTime) return naiveTime;
    }
    const date = value instanceof Date ? value : new Date(value);
    if (isNaN(date.getTime())) return fallback;
    return timezone ? formatInCompanyTimezone(date, "hh:mm a", timezone) : format(date, "hh:mm a");
  } catch {
    return fallback;
  }
}

export function resolveClockInDisplay(record: any, timezone?: string, fallback = "—"): string {
  return safeFormatTime(
    record?.clockIn ?? record?.checkIn,
    timezone,
    fallback,
    record?.clockInDisplay,
  );
}

export function resolveClockOutDisplay(record: any, timezone?: string, fallback = "—"): string {
  return safeFormatTime(
    record?.clockOut ?? record?.checkOut,
    timezone,
    fallback,
    record?.clockOutDisplay,
  );
}

export function resolveWorkDate(
  record: AttendanceWithEmployee,
  timezone?: string,
): string | null {
  const rec = record as unknown as {
    workDate?: string | null;
    clockIn?: string | Date | null;
    checkIn?: string | null;
  };
  if (rec.workDate) return String(rec.workDate).slice(0, 10);

  const clockInRaw = rec.clockIn ?? rec.checkIn;
  if (!clockInRaw) return null;

  if (typeof clockInRaw === "string") {
    const datePart = clockInRaw.slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return datePart;
    const spaceMatch = clockInRaw.match(/^(\d{4}-\d{2}-\d{2})\s/);
    if (spaceMatch) return spaceMatch[1];
  }

  try {
    const parsed = clockInRaw instanceof Date ? clockInRaw : new Date(clockInRaw);
    if (!isNaN(parsed.getTime())) {
      return timezone
        ? formatInCompanyTimezone(parsed, "yyyy-MM-dd", timezone)
        : format(parsed, "yyyy-MM-dd");
    }
  } catch {
    // ignore
  }
  return null;
}

export function formatWorkDateDisplay(value?: string | Date | null, fallback = "—"): string {
  if (!value) return fallback;
  try {
    if (typeof value === "string") {
      const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (match) {
        const [, year, month, day] = match;
        return `${month}/${day}/${year}`;
      }
    }
    const date = value instanceof Date ? value : new Date(value);
    if (isNaN(date.getTime())) return fallback;
    const year = date.getUTCFullYear();
    const month = String(date.getUTCMonth() + 1).padStart(2, "0");
    const day = String(date.getUTCDate()).padStart(2, "0");
    return `${month}/${day}/${year}`;
  } catch {
    return fallback;
  }
}

export function calculateDuration(clockIn: Date | string, clockOut: Date | string | null): string | null {
  if (!clockOut) return null;
  try {
    const start = clockIn instanceof Date ? clockIn : new Date(clockIn);
    const end = clockOut instanceof Date ? clockOut : new Date(clockOut);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) return null;
    const diff = Math.abs(end.getTime() - start.getTime());
    const cappedDiff = Math.min(diff, 24 * 60 * 60 * 1000);
    const hours = Math.floor(cappedDiff / (1000 * 60 * 60));
    const minutes = Math.floor((cappedDiff % (1000 * 60 * 60)) / (1000 * 60));
    return `${hours}h ${minutes}m`;
  } catch {
    return null;
  }
}

export function isManualAttendanceRecord(record: any): boolean {
  const source = String(record?.source ?? "").toLowerCase();
  return record?.isManual === true || record?.isManualEdit === true || source === "manual";
}

export function getDeviceTooltip(record: any, deviceMap: Map<string | number, string>): string {
  if (isManualAttendanceRecord(record)) return "Manual attendance";
  const deviceId = record?.deviceId?.toString();
  const deviceName =
    (deviceId ? deviceMap.get(deviceId) : null) ||
    record?.device ||
    record?.deviceName ||
    record?.deviceModel ||
    deviceId;
  return deviceName ? String(deviceName) : "Biometric device";
}

import type { AttendanceFlag } from "@/types";

export function getAttendanceFlag(record: any): AttendanceFlag | null {
  if (record?.attendanceFlag) {
    return {
      severity: record.attendanceFlag.severity === "red" ? "red" : "yellow",
      label: record.attendanceFlag.label || "Attendance timing warning",
    };
  }
  const flags = record?.flags && typeof record.flags === "object" ? record.flags : {};
  if (flags.OFF_SHIFT_PUNCH || record?.biometricStatus === "off_shift") {
    return { severity: "red", label: "Biometric punch outside assigned shift" };
  }
  if (flags.SESSION_CONFLICT) {
    return { severity: "red", label: "Punch sequence conflict" };
  }
  if (flags.LATE_WAIVED) {
    if (flags.EARLY_EXIT || flags.OT) {
      return {
        severity: "yellow",
        label: flags.EARLY_EXIT ? "Early exit punch" : "Overtime punch",
      };
    }
    return null;
  }
  if (flags.LATE || flags.EARLY_EXIT || flags.OT) {
    return {
      severity: "yellow",
      label: flags.LATE ? "Late punch" : flags.EARLY_EXIT ? "Early exit punch" : "Overtime punch",
    };
  }
  return null;
}

export interface AttendanceRowModel {
  rowKey: string;
  record: AttendanceWithEmployee;
  normalizedStatus: string;
  isHoliday: boolean;
  holidayName: string;
  safeEmployeeName: string;
  initials: string;
  clockInValue: string | Date | null | undefined;
  clockOutValue: string | Date | null | undefined;
  isActive: boolean;
  isAbsentOrLeave: boolean;
  duration: string | null;
  workHoursLabel: string;
  workDateForDisplay: string | null;
  attendanceFlag: ReturnType<typeof getAttendanceFlag>;
  isOverride: boolean;
}

export function buildAttendanceRowModel(record: AttendanceWithEmployee): AttendanceRowModel {
  const rawStatus = (record as any).status ?? (record as any).attendanceStatus ?? "Present";
  const normalizedStatus = String(rawStatus).toLowerCase().replace(/\s+/g, "_") || "present";
  const employeeName =
    ((record as any).employeeName as string | undefined) ??
    `${record.employee?.firstName || ""} ${record.employee?.lastName || ""}`.trim();
  const safeEmployeeName =
    employeeName.trim().length > 0 ? employeeName.trim() : `Employee ${record.employeeId}`;
  const initials = safeEmployeeName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("");

  const clockInValue = record.clockIn ?? (record as any).checkIn;
  const clockOutValue = record.clockOut ?? (record as any).checkOut;
  const hasPunchTimes = Boolean(clockInValue || clockOutValue);
  const isActive =
    !clockOutValue ||
    clockOutValue === null ||
    (clockInValue && clockOutValue && String(clockInValue) === String(clockOutValue));
  const isAbsentOrLeave = normalizedStatus === "absent" || normalizedStatus === "paid_leave";
  const duration =
    !isActive && (!isAbsentOrLeave || hasPunchTimes) && clockInValue && clockOutValue
      ? calculateDuration(clockInValue, clockOutValue)
      : null;

  let workHoursLabel = "—";
  if (!isActive && (!isAbsentOrLeave || duration)) {
    const isOverride = (record as any).isOverride === true;
    const overriddenWorkHours = (record as any).overriddenWorkHours;
    if (isOverride && overriddenWorkHours) {
      workHoursLabel = String(overriddenWorkHours);
    } else if (duration) {
      workHoursLabel = duration;
    } else {
      const serverWorkHours = (record as any).workHours;
      if (typeof serverWorkHours === "number" && serverWorkHours > 0) {
        const h = Math.floor(serverWorkHours);
        const m = Math.round((serverWorkHours - h) * 60);
        workHoursLabel = `${h}h ${m}m`;
      }
    }
  }

  const workDateKey = String((record as any).workDate ?? "");
  const rowKey = (record as any)._id ?? `${String(record.id ?? "")}-${workDateKey}`;

  return {
    rowKey,
    record,
    normalizedStatus,
    isHoliday: normalizedStatus === "holiday" || (record as any).recordType === "holiday",
    holidayName: (record as any).holidayName || "HOLIDAY",
    safeEmployeeName,
    initials,
    clockInValue,
    clockOutValue,
    isActive,
    isAbsentOrLeave,
    duration,
    workHoursLabel,
    workDateForDisplay: resolveWorkDate(record),
    attendanceFlag: getAttendanceFlag(record),
    isOverride: (record as any).isOverride === true,
  };
}
