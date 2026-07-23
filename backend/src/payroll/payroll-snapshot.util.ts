import { AttendanceStatus } from "@prisma/client";

export type HolidayDateRange = {
  startDate: Date;
  endDate: Date | null;
};

export type LeaveDateRange = {
  startDate: Date;
  endDate: Date;
  /** Defaults to paid when omitted. */
  isPaid?: boolean;
};

export type AttendanceRowLike = {
  workDate: string;
  status: AttendanceStatus;
  totalHours?: unknown;
  overtimeMinutes?: number | null;
  approvedOvertimeMinutes?: number | null;
};

export function isDateKeyOnHoliday(
  dateKey: string,
  holidays: HolidayDateRange[],
): boolean {
  return holidays.some((holiday) => {
    const startStr = holiday.startDate.toISOString().split("T")[0];
    const endStr = holiday.endDate
      ? holiday.endDate.toISOString().split("T")[0]
      : startStr;
    return dateKey >= startStr && dateKey <= endStr;
  });
}

function isLeavePaid(leave: LeaveDateRange): boolean {
  return leave.isPaid !== false;
}

function isDateInLeaveRange(dateKey: string, leave: LeaveDateRange): boolean {
  const startStr = leave.startDate.toISOString().split("T")[0];
  const endStr = leave.endDate.toISOString().split("T")[0];
  return dateKey >= startStr && dateKey <= endStr;
}

export function isDateOnApprovedLeave(
  dateKey: string,
  leaveRanges: LeaveDateRange[],
): boolean {
  return leaveRanges.some((leave) => isDateInLeaveRange(dateKey, leave));
}

export function isDateOnPaidLeave(
  dateKey: string,
  leaveRanges: LeaveDateRange[],
): boolean {
  return leaveRanges.some(
    (leave) => isLeavePaid(leave) && isDateInLeaveRange(dateKey, leave),
  );
}

export function isDateOnUnpaidLeave(
  dateKey: string,
  leaveRanges: LeaveDateRange[],
): boolean {
  return leaveRanges.some(
    (leave) => !isLeavePaid(leave) && isDateInLeaveRange(dateKey, leave),
  );
}

export type DayClassification =
  | "before_hire"
  | "after_inactive"
  | "holiday"
  | "leave"
  | "unpaid_leave"
  | "absent"
  | "present";

export function classifyPayrollWorkDay(input: {
  dateKey: string;
  hireDateKey?: string | null;
  inactiveDateKey?: string | null;
  holidays: HolidayDateRange[];
  leaveRanges: LeaveDateRange[];
  attendance?: AttendanceRowLike | null;
}): DayClassification {
  const { dateKey, hireDateKey, inactiveDateKey, holidays, leaveRanges, attendance } = input;

  if (hireDateKey && dateKey < hireDateKey) {
    return "before_hire";
  }

  if (inactiveDateKey && dateKey > inactiveDateKey) {
    return "after_inactive";
  }

  if (attendance?.status === AttendanceStatus.HOLIDAY) {
    return "holiday";
  }
  if (isDateKeyOnHoliday(dateKey, holidays)) {
    return "holiday";
  }

  // Unpaid leave deducts like absence (check before treating attendance leave as paid).
  if (isDateOnUnpaidLeave(dateKey, leaveRanges)) {
    return "unpaid_leave";
  }

  if (attendance?.status === AttendanceStatus.PAID_LEAVE) {
    return "leave";
  }

  if (attendance?.status === AttendanceStatus.LEAVE) {
    return "leave";
  }

  if (
    attendance?.status === AttendanceStatus.PRESENT ||
    attendance?.status === AttendanceStatus.LATE ||
    attendance?.status === AttendanceStatus.HALF_DAY
  ) {
    return "present";
  }

  if (attendance?.status === AttendanceStatus.ABSENT) {
    return "absent";
  }

  if (isDateOnPaidLeave(dateKey, leaveRanges)) {
    return "leave";
  }

  if (isDateOnApprovedLeave(dateKey, leaveRanges)) {
    return "leave";
  }

  return "absent";
}

const REGULAR_SHIFT_HOURS = 8;

export function accumulateAttendanceHours(input: {
  row: AttendanceRowLike;
  requireOtApproval: boolean;
  canEarnOvertime: boolean;
  isExempt: boolean;
}): { workHours: number; overtimeHours: number } {
  const { row, requireOtApproval, canEarnOvertime, isExempt } = input;
  const workedHours = Number(row.totalHours || 0);

  if (isExempt || !canEarnOvertime || workedHours <= 0) {
    return { workHours: workedHours, overtimeHours: 0 };
  }

  const approvedOtHours = Number(row.approvedOvertimeMinutes || 0) / 60;
  const storedOtHours = Number(row.overtimeMinutes || 0) / 60;

  if (requireOtApproval) {
    const regularHours = Math.max(0, workedHours - approvedOtHours);
    return {
      workHours: regularHours,
      overtimeHours: approvedOtHours,
    };
  }

  if (storedOtHours > 0) {
    return {
      workHours: Math.max(0, workedHours - storedOtHours),
      overtimeHours: storedOtHours,
    };
  }

  if (workedHours > REGULAR_SHIFT_HOURS) {
    return {
      workHours: REGULAR_SHIFT_HOURS,
      overtimeHours: workedHours - REGULAR_SHIFT_HOURS,
    };
  }

  return { workHours: workedHours, overtimeHours: 0 };
}
