import type { DateKey, EntityId, NaiveDateTime, Uuid } from "./common";
import type { Employee } from "./employee";

export type AttendanceSeverity = "red" | "yellow";

export interface AttendanceFlag {
  severity: AttendanceSeverity;
  code?: string;
  label: string;
}

/**
 * Mapped attendance row from list endpoints (`/api/attendance`, `/api/attendance/recent`, etc.).
 * Aligns with `AttendanceListItem` in backend attendance-list-mapper.service.ts.
 */
export interface AttendanceListItem {
  id: EntityId;
  employeeId: EntityId;
  employeeName?: string;
  workDate: DateKey;
  clockIn: NaiveDateTime | string | null;
  clockOut: NaiveDateTime | string | null;
  clockInDisplay?: string | null;
  clockOutDisplay?: string | null;
  workHours?: number;
  status: string;
  attendanceStatus?: string;
  source?: string;
  isManual?: boolean;
  isOverride?: boolean;
  isOvertime?: boolean;
  overtimeEligible?: boolean;
  overtimeMinutes?: number;
  device?: string | null;
  deviceId?: Uuid | string | null;
  recordType?: string;
  holidayId?: Uuid;
  holidayName?: string;
  biometricStatus?: string | null;
  deviceLogHash?: string | null;
  hasOverride?: boolean;
  overrideReason?: string | null;
  attendanceFlag?: AttendanceFlag | null;
  overriddenWorkHours?: string | number | null;
  flags?: Record<string, boolean>;
}

/** Attendance row with optional nested employee (dashboard / HR views). */
export interface AttendanceWithEmployee extends AttendanceListItem {
  employee?: Employee | null;
  /** Legacy aliases still returned by some endpoints. */
  checkIn?: NaiveDateTime | string | null;
  checkOut?: NaiveDateTime | string | null;
}

/** @deprecated Prefer `AttendanceListItem`. Alias for bulk-calendar and legacy imports. */
export type AttendanceRecord = AttendanceListItem;
