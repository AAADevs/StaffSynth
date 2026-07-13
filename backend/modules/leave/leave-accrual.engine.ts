import {
  addMonths,
  differenceInCalendarDays,
  endOfMonth,
  endOfYear,
  getDaysInMonth,
  isAfter,
  isBefore,
  max as maxDate,
  min as minDate,
  startOfMonth,
  startOfYear,
} from "date-fns";
import type {
  AccrualComputationResult,
  AccrualEmployeeInput,
  AccrualPolicyInput,
} from "./leave-accrual.types";

export function roundLeaveDays(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Count fractional months of accrual earned between accrualStart and accrualEnd (inclusive). */
export function computeMonthlyAccruedDays(
  policy: Pick<AccrualPolicyInput, "accrualPerMonth" | "maxDaysPerYear">,
  employee: AccrualEmployeeInput,
  year: number,
  asOf: Date = new Date(),
): number {
  const rate = Number(policy.accrualPerMonth || 0);
  if (rate <= 0) return 0;

  const yearStart = startOfYear(new Date(year, 0, 1));
  const yearEnd = endOfYear(new Date(year, 0, 1));

  const hireStart = employee.hireDate
    ? maxDate([yearStart, startOfMonth(employee.hireDate)])
    : yearStart;

  let accrualEnd = minDate([asOf, yearEnd]);
  if (employee.inactiveAt && isBefore(employee.inactiveAt, accrualEnd)) {
    accrualEnd = minDate([accrualEnd, employee.inactiveAt]);
  }

  if (isAfter(hireStart, accrualEnd)) return 0;

  let accrued = 0;
  let cursor = startOfMonth(hireStart);

  while (!isAfter(cursor, accrualEnd)) {
    const periodStart = maxDate([cursor, hireStart]);
    const monthEnd = endOfMonth(cursor);
    const periodEnd = minDate([monthEnd, accrualEnd]);
    const daysInMonth = getDaysInMonth(cursor);
    const employedDays = differenceInCalendarDays(periodEnd, periodStart) + 1;

    if (employedDays > 0 && daysInMonth > 0) {
      accrued += (employedDays / daysInMonth) * rate;
    }

    cursor = addMonths(cursor, 1);
  }

  const annualCap = Number(policy.maxDaysPerYear || 0);
  if (annualCap > 0) {
    accrued = Math.min(accrued, annualCap);
  }

  return roundLeaveDays(accrued);
}

export function computeCarryForwardAmount(
  previousYearAvailable: number,
  carryForwardPercent: number,
  maxDaysPerYear: number,
): { carriedOver: number; forfeited: number } {
  const available = Math.max(0, Number(previousYearAvailable || 0));
  const percent = Math.max(0, Number(carryForwardPercent || 0));

  if (available <= 0 || percent <= 0) {
    return { carriedOver: 0, forfeited: available };
  }

  let carriedOver = roundLeaveDays((available * percent) / 100);
  const annualCap = Number(maxDaysPerYear || 0);
  if (annualCap > 0) {
    carriedOver = Math.min(carriedOver, annualCap);
  }

  const forfeited = roundLeaveDays(Math.max(0, available - carriedOver));
  return { carriedOver, forfeited };
}

export function computeBalanceEntitlement(
  policy: AccrualPolicyInput,
  employee: AccrualEmployeeInput,
  year: number,
  carriedOver: number,
  asOf: Date = new Date(),
): AccrualComputationResult {
  if (policy.isAccrued) {
    const totalAccrued = computeMonthlyAccruedDays(policy, employee, year, asOf);
    const annualCap = Number(policy.maxDaysPerYear || 0);
    const totalEntitlement = roundLeaveDays(totalAccrued + carriedOver);

    return {
      totalAccrued,
      frontLoaded: 0,
      carriedOver,
      adjustment: 0,
      forfeited: 0,
      totalEntitlement,
      accrualCapApplied: annualCap > 0 && totalAccrued >= annualCap,
    };
  }

  if (policy.maxDaysPerYear === 0) {
    return {
      totalAccrued: 0,
      frontLoaded: 0,
      carriedOver: 0,
      adjustment: 0,
      forfeited: 0,
      totalEntitlement: 0,
      accrualCapApplied: false,
    };
  }

  const frontLoaded = Number(policy.maxDaysPerYear);
  return {
    totalAccrued: 0,
    frontLoaded,
    carriedOver,
    adjustment: 0,
    forfeited: 0,
    totalEntitlement: roundLeaveDays(frontLoaded + carriedOver),
    accrualCapApplied: false,
  };
}

export function resolveSyncedAllocation(params: {
  policy: AccrualPolicyInput;
  computation: AccrualComputationResult;
  currentAllocated: number;
  used: number;
}): {
  totalAllocated: number;
  available: number;
  adjustment: number;
} {
  const { policy, computation, used } = params;
  const currentAllocated = Number(params.currentAllocated || 0);
  const targetBase = computation.totalEntitlement;
  const safeUsed = Math.max(0, Number(used || 0));

  let manualAdjustment = Math.max(0, roundLeaveDays(currentAllocated - targetBase));

  if (
    policy.isAccrued &&
    safeUsed === 0 &&
    policy.maxDaysPerYear > 0 &&
    currentAllocated === policy.maxDaysPerYear &&
    targetBase < currentAllocated
  ) {
    manualAdjustment = 0;
  }

  const totalAllocated = roundLeaveDays(
    Math.max(safeUsed, targetBase + manualAdjustment),
  );
  const available = roundLeaveDays(totalAllocated - safeUsed);
  const adjustment = roundLeaveDays(Math.max(0, totalAllocated - targetBase));

  return { totalAllocated, available, adjustment };
}

export function getInitialBalanceForPolicy(policy: AccrualPolicyInput): {
  totalAllocated: number;
  used: number;
  available: number;
} {
  if (policy.isAccrued) {
    return { totalAllocated: 0, used: 0, available: 0 };
  }

  if (policy.maxDaysPerYear === 0) {
    return { totalAllocated: 0, used: 0, available: 0 };
  }

  const entitlement = Number(policy.maxDaysPerYear);
  return {
    totalAllocated: entitlement,
    used: 0,
    available: entitlement,
  };
}
