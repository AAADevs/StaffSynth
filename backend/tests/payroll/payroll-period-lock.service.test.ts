import { describe, it, expect } from "vitest";
import { fromZonedTime } from "date-fns-tz";
import {
  isAttendancePayrollLocked,
  isPeriodClosed,
  isWorkDateInRange,
  periodToWorkDateRange,
} from "../../src/payroll/payroll-period-lock.service";

const TZ = "Asia/Karachi";

describe("payroll-period-lock helpers", () => {
  it("detects closed payroll period statuses", () => {
    expect(isPeriodClosed("approved")).toBe(true);
    expect(isPeriodClosed("locked")).toBe(true);
    expect(isPeriodClosed("draft")).toBe(false);
    expect(isPeriodClosed("processing")).toBe(false);
  });

  it("checks work date inside inclusive period range", () => {
    expect(isWorkDateInRange("2026-06-15", "2026-06-01", "2026-06-30")).toBe(
      true,
    );
    expect(isWorkDateInRange("2026-07-01", "2026-06-01", "2026-06-30")).toBe(
      false,
    );
  });

  it("maps period boundaries to tenant timezone date keys", () => {
    const period = {
      periodStart: fromZonedTime("2026-06-01T00:00:00", TZ),
      periodEnd: fromZonedTime("2026-06-30T23:59:59", TZ),
    };

    const range = periodToWorkDateRange(period, TZ);
    expect(range.startKey).toBe("2026-06-01");
    expect(range.endKey).toBe("2026-06-30");
  });

  it("reads payroll lock flag from attendance flags JSON", () => {
    expect(isAttendancePayrollLocked({ payrollLocked: true })).toBe(true);
    expect(isAttendancePayrollLocked({ payrollLocked: false })).toBe(false);
    expect(isAttendancePayrollLocked(null)).toBe(false);
  });
});
