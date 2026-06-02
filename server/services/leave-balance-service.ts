/**
 * Leave Balance Service
 *
 * Manages leave balance validation, calculations, and checking before leave
 * requests are submitted, approved, or rejected.
 *
 * PHASE 1 FIX:
 *   - calculateWorkingDays() no longer hardcodes Mon-Fri.
 *   - Reads workingDays from company settings via storage.getCompanySettings().
 *   - Handles BOTH legacy formats: nested object (MongoDB) and flat fields (PostgreSQL).
 *   - Holiday date comparison is now done in company timezone, not server local time.
 *
 * @module services/leave-balance-service
 */

import { storage } from "../storage";
import type { LeaveBalance, LeavePolicy, EmployeeLeave } from "../storage";
import { formatInTimeZone } from "date-fns-tz";

// ============================================================================
// TYPES
// ============================================================================

export interface BalanceCheckResult {
  hasBalance: boolean;
  available: number;
  requested: number;
  shortfall: number;
  allowNegative: boolean;
  negativeLimit: number;
}

export interface LeaveDaysCalculation {
  totalDays: number;
  workingDays: number;
  weekendDays: number;
  holidayDays: number;
  isHalfDay: boolean;
}

interface WorkingDaysFlags {
  monday: boolean;
  tuesday: boolean;
  wednesday: boolean;
  thursday: boolean;
  friday: boolean;
  saturday: boolean;
  sunday: boolean;
}

// ============================================================================
// HELPERS
// ============================================================================

/**
 * JavaScript Date.getDay() day-of-week mapping:
 *   0 = Sunday, 1 = Monday, 2 = Tuesday, ..., 6 = Saturday
 */
const DAY_INDEX_TO_NAME: Record<number, keyof WorkingDaysFlags> = {
  0: "sunday",
  1: "monday",
  2: "tuesday",
  3: "wednesday",
  4: "thursday",
  5: "friday",
  6: "saturday",
};

/**
 * Resolves the company's workingDays configuration into a flag object.
 * Handles BOTH storage formats:
 *   - Nested object (MongoDB):   settings.workingDays = { monday: true, ... }
 *   - Flat fields (PostgreSQL):  settings.workingDaysMonday = true, ...
 *
 * Falls back to Mon-Fri only if no configuration exists at all.
 */
function resolveWorkingDays(settings: any): WorkingDaysFlags {
  // Format 1: Nested object (preferred)
  if (
    settings?.workingDays &&
    typeof settings.workingDays === "object" &&
    !Array.isArray(settings.workingDays)
  ) {
    return {
      monday: settings.workingDays.monday ?? true,
      tuesday: settings.workingDays.tuesday ?? true,
      wednesday: settings.workingDays.wednesday ?? true,
      thursday: settings.workingDays.thursday ?? true,
      friday: settings.workingDays.friday ?? true,
      saturday: settings.workingDays.saturday ?? false,
      sunday: settings.workingDays.sunday ?? false,
    };
  }

  // Format 2: Flat fields (PostgreSQL legacy)
  if (
    settings?.workingDaysMonday !== undefined ||
    settings?.workingDaysSunday !== undefined
  ) {
    return {
      monday: settings.workingDaysMonday ?? true,
      tuesday: settings.workingDaysTuesday ?? true,
      wednesday: settings.workingDaysWednesday ?? true,
      thursday: settings.workingDaysThursday ?? true,
      friday: settings.workingDaysFriday ?? true,
      saturday: settings.workingDaysSaturday ?? false,
      sunday: settings.workingDaysSunday ?? false,
    };
  }

  // Format 3: No configuration — fall back to Mon-Fri (logged as warning)
  console.warn(
    "[LeaveBalanceService] No workingDays configuration found in company settings. " +
      "Falling back to Mon-Fri. Configure settings.workingDays to fix this.",
  );
  return {
    monday: true,
    tuesday: true,
    wednesday: true,
    thursday: true,
    friday: true,
    saturday: false,
    sunday: false,
  };
}

/**
 * Builds a Set of day-of-week INDICES (0-6) for which the company is open.
 * Pass this to calculateWorkingDays for fast lookup.
 */
function buildWorkingDayIndexSet(flags: WorkingDaysFlags): Set<number> {
  const set = new Set<number>();
  for (const [dayIndex, dayName] of Object.entries(DAY_INDEX_TO_NAME)) {
    if (flags[dayName]) {
      set.add(parseInt(dayIndex, 10));
    }
  }
  return set;
}

/**
 * Builds a Set of holiday date keys in COMPANY TIMEZONE (yyyy-MM-dd format).
 * This avoids the timezone bug where a "Dec 25" holiday in PKT (UTC+5) would
 * be compared against "Dec 24" in server UTC time.
 */
function buildHolidayDateSet(
  holidays: Array<{ date: Date | string }>,
  timezone: string,
): Set<string> {
  return new Set(
    holidays.map((h) => {
      const date = h.date instanceof Date ? h.date : new Date(h.date);
      return formatInTimeZone(date, timezone, "yyyy-MM-dd");
    }),
  );
}

// ============================================================================
// LEAVE BALANCE SERVICE
// ============================================================================

class LeaveBalanceService {
  /**
   * Calculate business/working days between two dates,
   * excluding weekends and company holidays.
   *
   * PHASE 1 FIX: Now uses company workingDays configuration instead of
   * hardcoded Monday-Friday.
   */
  async calculateWorkingDays(
    startDate: Date,
    endDate: Date,
    companyId: string,
    isHalfDay: boolean = false,
  ): Promise<LeaveDaysCalculation> {
    // Get company settings (workingDays + timezone)
    const companySettings = await storage.getCompanySettings(companyId);
    const timezone = (companySettings as any)?.timezone || "UTC";

    // Build working-days set from company configuration
    const workingDaysFlags = resolveWorkingDays(companySettings);
    const workingDayIndexSet = buildWorkingDayIndexSet(workingDaysFlags);

    // Get company holidays and normalise to company-TZ date strings
    const holidays = await storage.getCompanyHolidays(companyId);
    const holidayDates = buildHolidayDateSet(holidays as any, timezone);

    let totalDays = 0;
    let workingDays = 0;
    let weekendDays = 0;
    let holidayDays = 0;

    // Iterate day-by-day in company timezone
    const current = new Date(startDate);
    current.setHours(0, 0, 0, 0);
    const end = new Date(endDate);
    end.setHours(0, 0, 0, 0);

    while (current <= end) {
      totalDays++;

      // Compute day-of-week in COMPANY TIMEZONE
      const dayOfWeekStr = formatInTimeZone(current, timezone, "i"); // ISO weekday 1-7
      // Convert ISO (Mon=1..Sun=7) → JS getDay() (Sun=0..Sat=6)
      const isoDay = parseInt(dayOfWeekStr, 10);
      const jsDay = isoDay === 7 ? 0 : isoDay;

      // Compute date key in COMPANY TIMEZONE
      const dateKey = formatInTimeZone(current, timezone, "yyyy-MM-dd");

      if (!workingDayIndexSet.has(jsDay)) {
        weekendDays++;
      } else if (holidayDates.has(dateKey)) {
        holidayDays++;
      } else {
        workingDays++;
      }

      current.setDate(current.getDate() + 1);
    }

    // Half day = 0.5 working days
    if (isHalfDay && workingDays > 0) {
      workingDays = 0.5;
    }

    return {
      totalDays,
      workingDays,
      weekendDays,
      holidayDays,
      isHalfDay,
    };
  }

  /**
   * Check if an employee has sufficient leave balance for a request.
   */
  async checkBalance(
    employeeId: number,
    companyId: string,
    leaveTypeId: number,
    startDate: Date,
    endDate: Date,
    isHalfDay: boolean = false,
  ): Promise<BalanceCheckResult> {
    const year = startDate.getFullYear();

    // Get leave policy
    const policy = await storage.getLeavePolicy(leaveTypeId, companyId);

    // Get current balance
    const balance = await storage.getLeaveBalanceForEmployee(
      employeeId,
      companyId,
      leaveTypeId,
      year,
    );

    // Calculate working days requested
    const dayCalc = await this.calculateWorkingDays(
      startDate,
      endDate,
      companyId,
      isHalfDay,
    );
    const requestedDays = dayCalc.workingDays;

    // If no balance record exists, check if policy allows it
    const available = balance
      ? balance.totalAccrued +
        balance.frontLoadedAmount +
        balance.carriedOver +
        balance.adjustment -
        balance.used -
        balance.forfeited
      : 0;

    const allowNegative = (policy as any)?.allowNegativeBalance ?? false;
    const negativeLimit = (policy as any)?.negativeBalanceLimit ?? 0;

    const effectiveAvailable = allowNegative
      ? available + negativeLimit
      : available;
    const shortfall = Math.max(0, requestedDays - effectiveAvailable);

    return {
      hasBalance: shortfall === 0,
      available,
      requested: requestedDays,
      shortfall,
      allowNegative,
      negativeLimit,
    };
  }

  /**
   * Adjust balance after leave is approved (decrement available).
   */
  async deductBalance(
    employeeId: number,
    companyId: string,
    leaveTypeId: number,
    days: number,
    year: number,
  ): Promise<void> {
    const balance = await storage.getLeaveBalanceForEmployee(
      employeeId,
      companyId,
      leaveTypeId,
      year,
    );

    if (!balance) {
      // Initialise a balance record if none exists
      await (storage as any).createLeaveBalance({
        employeeId,
        companyId,
        leaveTypeId,
        year,
        totalAccrued: 0,
        frontLoadedAmount: 0,
        carriedOver: 0,
        adjustment: 0,
        used: days,
        forfeited: 0,
      });
      return;
    }

    await (storage as any).updateLeaveBalance(balance.id, {
      used: balance.used + days,
    });
  }

  /**
   * Adjust balance after leave is cancelled or rejected (increment available).
   */
  async restoreBalance(
    employeeId: number,
    companyId: string,
    leaveTypeId: number,
    days: number,
    year: number,
  ): Promise<void> {
    const balance = await storage.getLeaveBalanceForEmployee(
      employeeId,
      companyId,
      leaveTypeId,
      year,
    );

    if (!balance) return;

    const newUsed = Math.max(0, balance.used - days);
    await (storage as any).updateLeaveBalance(balance.id, {
      used: newUsed,
    });
  }
}

export const leaveBalanceService = new LeaveBalanceService();
export default leaveBalanceService;
