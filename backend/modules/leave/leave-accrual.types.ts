export type AccrualFrequency = "monthly";

export interface AccrualPolicyInput {
  isAccrued: boolean;
  accrualPerMonth: number;
  maxDaysPerYear: number;
  carryForwardPercent: number;
}

export interface AccrualEmployeeInput {
  hireDate: Date | null;
  inactiveAt: Date | null;
}

export interface AccrualComputationResult {
  totalAccrued: number;
  frontLoaded: number;
  carriedOver: number;
  adjustment: number;
  forfeited: number;
  totalEntitlement: number;
  accrualCapApplied: boolean;
}

export interface LeaveBalanceView {
  id?: string;
  entitlement: number;
  policyId: string;
  policyName: string;
  remaining: number;
  used: number;
  year: number;
  employeeId: string;
  employeeName: string;
  accrued: number;
  frontLoaded: number;
  carriedOver: number;
  adjustment: number;
  forfeited: number;
}
