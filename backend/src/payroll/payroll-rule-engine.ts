/**
 * Payroll Rule Engine — pure, deterministic payroll calculation.
 */

import type { PayrollSnapshot } from "./payroll-snapshot-builder.service";

export interface PayrollEmployeeInput {
  id: string;
  salaryType?: string | null;
  basicSalary?: unknown;
  medicalAllowance?: unknown;
  transportationAllowance?: unknown;
  houseAllowance?: unknown;
  otherAllowances?: unknown;
  hourlyRate?: unknown;
  overtimeHourlyRate?: unknown;
  overtimeRate?: unknown;
  overtimeEligible?: boolean | null;
  currency?: string | null;
  isExemptEmployee?: boolean | null;
}

export interface PayrollCalculation {
  employeeId: string;
  periodStart: Date;
  periodEnd: Date;
  baseSalary: number;
  regularPay: number;
  overtimePay: number;
  medicalAllowance: number;
  transportationAllowance: number;
  houseAllowance: number;
  otherAllowances: number;
  absentDeduction: number;
  grossPay: number;
  currency: string;
  calculationType: "MONTHLY" | "HOURLY" | "EXEMPT";
  appliedRules: string[];
}

export interface PayrollRuleEngineInput {
  snapshot: PayrollSnapshot;
  employee: PayrollEmployeeInput;
}

class PayrollRuleEngine {
  calculate(input: PayrollRuleEngineInput): PayrollCalculation {
    const { snapshot, employee } = input;

    const salaryType = (employee.salaryType || "MONTHLY").toUpperCase();
    const isExempt = employee.isExemptEmployee === true;
    const canEarnOvertime = employee.overtimeEligible === true && !isExempt;
    const calculationType = (
      isExempt ? "EXEMPT" : salaryType
    ) as PayrollCalculation["calculationType"];

    const basicSalary = Number(employee.basicSalary || 0);
    const medical = Number(employee.medicalAllowance || 0);
    const transport = Number(employee.transportationAllowance || 0);
    const house = Number(employee.houseAllowance || 0);
    const other = Number(employee.otherAllowances || 0);
    const hourlyRate = Number(employee.hourlyRate || 0);
    const overtimeHourlyRate = Number(employee.overtimeHourlyRate || 0);
    const overtimeRate = Number(employee.overtimeRate || 1.5);

    let regularPay = 0;
    let overtimePay = 0;
    let absentDeduction = 0;
    let baseSalary = 0;
    let medicalAllowance = 0;
    let transportationAllowance = 0;
    let houseAllowance = 0;
    let otherAllowances = 0;

    if (calculationType === "EXEMPT" || calculationType === "HOURLY") {
      regularPay = snapshot.workHours * hourlyRate;

      if (canEarnOvertime && snapshot.overtimeHours > 0) {
        const effectiveOT =
          overtimeHourlyRate > 0
            ? overtimeHourlyRate
            : hourlyRate * overtimeRate;
        overtimePay = snapshot.overtimeHours * effectiveOT;
      }
    } else if (calculationType === "MONTHLY") {
      const fullPeriodWorkingDays =
        snapshot.fullPeriodWorkingDays ?? snapshot.totalDays;
      const prorationFactor =
        fullPeriodWorkingDays > 0 && snapshot.totalDays < fullPeriodWorkingDays
          ? snapshot.totalDays / fullPeriodWorkingDays
          : 1;

      baseSalary = basicSalary * prorationFactor;
      medicalAllowance = medical * prorationFactor;
      transportationAllowance = transport * prorationFactor;
      houseAllowance = house * prorationFactor;
      otherAllowances = other * prorationFactor;
      const totalMonthlyGross =
        baseSalary +
        medicalAllowance +
        transportationAllowance +
        houseAllowance +
        otherAllowances;

      if (snapshot.absentDays > 0 && snapshot.totalDays > 0) {
        const dailySalary = totalMonthlyGross / snapshot.totalDays;
        absentDeduction = snapshot.absentDays * dailySalary;
      }

      if (canEarnOvertime && snapshot.overtimeHours > 0) {
        let effectiveOT = 0;
        if (overtimeHourlyRate > 0) {
          effectiveOT = overtimeHourlyRate;
        } else if (hourlyRate > 0) {
          effectiveOT = hourlyRate * overtimeRate;
        } else if (basicSalary > 0 && snapshot.totalDays > 0) {
          effectiveOT = (basicSalary / (snapshot.totalDays * 8)) * overtimeRate;
        }
        overtimePay = snapshot.overtimeHours * effectiveOT;
      }
    }

    const grossPay =
      baseSalary +
      regularPay +
      overtimePay +
      medicalAllowance +
      transportationAllowance +
      houseAllowance +
      otherAllowances -
      absentDeduction;

    return {
      employeeId: snapshot.employeeId,
      periodStart: snapshot.periodStart,
      periodEnd: snapshot.periodEnd,
      baseSalary: Math.round(baseSalary),
      regularPay: Math.round(regularPay),
      overtimePay: Math.round(overtimePay),
      medicalAllowance: Math.round(medicalAllowance),
      transportationAllowance: Math.round(transportationAllowance),
      houseAllowance: Math.round(houseAllowance),
      otherAllowances: Math.round(otherAllowances),
      absentDeduction: Math.round(absentDeduction),
      grossPay: Math.round(grossPay),
      currency: employee.currency || "PKR",
      calculationType,
      appliedRules: [
        `CALC_TYPE_${calculationType}`,
        ...(calculationType === "MONTHLY" &&
        (snapshot.fullPeriodWorkingDays ?? snapshot.totalDays) > 0 &&
        snapshot.totalDays <
          (snapshot.fullPeriodWorkingDays ?? snapshot.totalDays)
          ? ["PRORATED_PARTIAL_PERIOD"]
          : []),
      ],
    };
  }

  calculateBatch(inputs: PayrollRuleEngineInput[]): PayrollCalculation[] {
    return inputs.map((input) => this.calculate(input));
  }
}

export const payrollRuleEngine = new PayrollRuleEngine();
