/**
 * Payroll Rule Engine
 * Pure, deterministic payroll calculation engine
 * 
 * Rules:
 * MONTHLY:
 * - Base salary fixed (basicSalary + allowances)
 * - Deductions from absent days
 * - Overtime optional
 * 
 * HOURLY:
 * - Pay = workHours × hourlyRate
 * - Overtime = overtimeHours × overtimeHourlyRate
 * - No fixed salary
 * 
 * EXEMPT:
 * - Always hourly logic (even if salaryType is MONTHLY)
 * - No late penalties
 * 
 * Engine must be deterministic and pure (no side effects, no mutations).
 */

import type { Employee } from '@shared/schema';
import type { PayrollSnapshot } from './payroll-snapshot-builder';

export interface PayrollCalculation {
  employeeId: number;
  periodStart: Date;
  periodEnd: Date;
  
  // Salary components
  baseSalary: number; // Fixed base salary (MONTHLY) or 0 (HOURLY)
  regularPay: number; // Pay from regular hours (HOURLY) or 0 (MONTHLY)
  overtimePay: number; // Pay from overtime hours
  
  // Allowances (MONTHLY only)
  medicalAllowance: number;
  transportationAllowance: number;
  
  // Deductions
  absentDeduction: number; // Deduction for absent days (MONTHLY only)
  
  // Totals
  grossPay: number; // Base salary + regular pay + overtime pay + allowances - absent deduction
  currency: string;
  
  // Metadata
  calculationType: 'MONTHLY' | 'HOURLY' | 'EXEMPT';
  appliedRules: string[]; // List of rules applied
}

export interface PayrollRuleEngineInput {
  snapshot: PayrollSnapshot;
  employee: Employee;
}

class PayrollRuleEngine {
  /**
   * Calculate payroll for an employee based on snapshot and employee data
   * Pure function: deterministic, no side effects
   *
   * @param input Snapshot and employee data
   * @returns Calculated payroll
   */
  // calculate(input: PayrollRuleEngineInput): PayrollCalculation {
  //   const { snapshot, employee } = input;

  //   // Normalize salary type to uppercase
  //   const salaryType = (employee.salaryType || 'MONTHLY').toUpperCase() as 'MONTHLY' | 'HOURLY';
  //   const isExempt = employee.isExemptEmployee === true;

  //   // Determine calculation type
  //   let calculationType: 'MONTHLY' | 'HOURLY' | 'EXEMPT';
  //   if (isExempt) {
  //     calculationType = 'EXEMPT';
  //   } else {
  //     calculationType = salaryType;
  //   }

  //   const appliedRules: string[] = [];

  //   // Convert numeric fields to numbers (handle string/number from DB)
  //   const basicSalary = this.toNumber(employee.basicSalary) || 0;
  //   const hourlyRate = this.toNumber(employee.hourlyRate) || 0;
  //   const overtimeHourlyRate = this.toNumber(employee.overtimeHourlyRate) || 0;
  //   const overtimeRate = this.toNumber(employee.overtimeRate) || 1.5; // Default 1.5x
  //   const currency = employee.currency || 'PKR';

  //   let baseSalary = 0;
  //   let regularPay = 0;
  //   let overtimePay = 0;
  //   let absentDeduction = 0;
  //   let medicalAllowance = 0;
  //   let transportationAllowance = 0;

  //   // Apply rules based on calculation type
  //   if (calculationType === 'EXEMPT') {
  //     // EXEMPT: Always use hourly logic (even if salaryType is MONTHLY)
  //     appliedRules.push('EXEMPT: Using hourly calculation logic');
  //     appliedRules.push('EXEMPT: No late penalties applied');

  //     // Regular pay from work hours
  //     if (hourlyRate > 0) {
  //       regularPay = snapshot.workHours * hourlyRate;
  //       appliedRules.push(`EXEMPT: Regular pay = ${snapshot.workHours} hours × ${hourlyRate} rate`);
  //     } else {
  //       appliedRules.push('EXEMPT: No hourly rate set, regular pay = 0');
  //     }

  //     // Overtime pay (exempt employees don't get overtime, but we calculate it for transparency)
  //     // Note: In snapshot builder, exempt employees have overtimeHours = 0, so this will be 0
  //     if (snapshot.overtimeHours > 0) {
  //       const effectiveOvertimeRate = overtimeHourlyRate > 0 ? overtimeHourlyRate : (hourlyRate * overtimeRate);
  //       overtimePay = snapshot.overtimeHours * effectiveOvertimeRate;
  //       appliedRules.push(`EXEMPT: Overtime pay = ${snapshot.overtimeHours} hours × ${effectiveOvertimeRate} rate`);
  //     }

  //     // No base salary, no absent deductions for exempt
  //     baseSalary = 0;
  //     absentDeduction = 0;

  //   } else if (calculationType === 'MONTHLY') {
  //     // MONTHLY: Fixed base salary with absent deductions
  //     appliedRules.push('MONTHLY: Fixed base salary calculation');

  //     // Base salary = basicSalary + allowances
  //     baseSalary = basicSalary;
  //     medicalAllowance = this.toNumber(employee.medicalAllowance) || 0;
  //     transportationAllowance = this.toNumber(employee.transportationAllowance) || 0;
  //     appliedRules.push(`MONTHLY: Base salary = ${basicSalary}`);
  //     appliedRules.push(`MONTHLY: Medical allowance = ${medicalAllowance}`);
  //     appliedRules.push(`MONTHLY: Transportation allowance = ${transportationAllowance}`);

  //     // Calculate absent deduction
  //     if (snapshot.absentDays > 0 && snapshot.totalDays > 0) {
  //       // Daily salary = (baseSalary + allowances) / totalDays
  //       const dailySalary = (basicSalary + medicalAllowance + transportationAllowance) / snapshot.totalDays;
  //       absentDeduction = snapshot.absentDays * dailySalary;
  //       appliedRules.push(`MONTHLY: Absent deduction = ${snapshot.absentDays} days × ${dailySalary.toFixed(2)} daily salary = ${absentDeduction.toFixed(2)}`);
  //     } else {
  //       appliedRules.push('MONTHLY: No absent days, no deduction');
  //     }

  //     // Overtime is optional for monthly employees
  //     if (snapshot.overtimeHours > 0) {
  //       // Use overtimeHourlyRate if set, otherwise calculate from hourlyRate or basicSalary
  //       let effectiveOvertimeRate = 0;
  //       if (overtimeHourlyRate > 0) {
  //         effectiveOvertimeRate = overtimeHourlyRate;
  //         appliedRules.push(`MONTHLY: Using overtimeHourlyRate = ${overtimeHourlyRate}`);
  //       } else if (hourlyRate > 0) {
  //         effectiveOvertimeRate = hourlyRate * overtimeRate;
  //         appliedRules.push(`MONTHLY: Using hourlyRate × overtimeRate = ${hourlyRate} × ${overtimeRate} = ${effectiveOvertimeRate}`);
  //       } else if (basicSalary > 0 && snapshot.totalDays > 0) {
  //         // Calculate hourly rate from monthly salary
  //         // Assume 8 hours per day, 22 working days per month
  //         const workingDaysPerMonth = snapshot.totalDays;
  //         const hoursPerDay = 8;
  //         const monthlyHours = workingDaysPerMonth * hoursPerDay;
  //         const calculatedHourlyRate = basicSalary / monthlyHours;
  //         effectiveOvertimeRate = calculatedHourlyRate * overtimeRate;
  //         appliedRules.push(`MONTHLY: Calculated hourly rate from salary = ${calculatedHourlyRate.toFixed(2)}, overtime rate = ${effectiveOvertimeRate.toFixed(2)}`);
  //       }

  //       if (effectiveOvertimeRate > 0) {
  //         overtimePay = snapshot.overtimeHours * effectiveOvertimeRate;
  //         appliedRules.push(`MONTHLY: Overtime pay = ${snapshot.overtimeHours} hours × ${effectiveOvertimeRate.toFixed(2)} rate = ${overtimePay.toFixed(2)}`);
  //       } else {
  //         appliedRules.push('MONTHLY: No overtime rate available, overtime pay = 0');
  //       }
  //     } else {
  //       appliedRules.push('MONTHLY: No overtime hours, overtime pay = 0');
  //     }

  //     // No regular pay for monthly (fixed salary)
  //     regularPay = 0;

  //   } else if (calculationType === 'HOURLY') {
  //     // HOURLY: Pay = workHours × hourlyRate, Overtime = overtimeHours × overtimeHourlyRate
  //     appliedRules.push('HOURLY: Hourly rate calculation');

  //     // Regular pay from work hours
  //     if (hourlyRate > 0) {
  //       regularPay = snapshot.workHours * hourlyRate;
  //       appliedRules.push(`HOURLY: Regular pay = ${snapshot.workHours} hours × ${hourlyRate} rate = ${regularPay.toFixed(2)}`);
  //     } else {
  //       appliedRules.push('HOURLY: No hourly rate set, regular pay = 0');
  //     }

  //     // Overtime pay
  //     if (snapshot.overtimeHours > 0) {
  //       let effectiveOvertimeRate = 0;
  //       if (overtimeHourlyRate > 0) {
  //         effectiveOvertimeRate = overtimeHourlyRate;
  //         appliedRules.push(`HOURLY: Using overtimeHourlyRate = ${overtimeHourlyRate}`);
  //       } else if (hourlyRate > 0) {
  //         effectiveOvertimeRate = hourlyRate * overtimeRate;
  //         appliedRules.push(`HOURLY: Using hourlyRate × overtimeRate = ${hourlyRate} × ${overtimeRate} = ${effectiveOvertimeRate}`);
  //       }

  //       if (effectiveOvertimeRate > 0) {
  //         overtimePay = snapshot.overtimeHours * effectiveOvertimeRate;
  //         appliedRules.push(`HOURLY: Overtime pay = ${snapshot.overtimeHours} hours × ${effectiveOvertimeRate.toFixed(2)} rate = ${overtimePay.toFixed(2)}`);
  //       } else {
  //         appliedRules.push('HOURLY: No overtime rate available, overtime pay = 0');
  //       }
  //     } else {
  //       appliedRules.push('HOURLY: No overtime hours, overtime pay = 0');
  //     }

  //     // No base salary, no absent deductions for hourly
  //     baseSalary = 0;
  //     absentDeduction = 0;
  //     medicalAllowance = 0; // Hourly employees don't get allowances
  //     transportationAllowance = 0;
  //   }

  //   // Calculate gross pay
  //   // Gross = baseSalary + regularPay + overtimePay + allowances - absentDeduction
  //   const grossPay = baseSalary + regularPay + overtimePay + medicalAllowance + transportationAllowance - absentDeduction;

  //   // Round all amounts to 2 decimal places
  //   const roundedBaseSalary = Math.round(baseSalary * 100) / 100;
  //   const roundedRegularPay = Math.round(regularPay * 100) / 100;
  //   const roundedOvertimePay = Math.round(overtimePay * 100) / 100;
  //   const roundedMedicalAllowance = Math.round(medicalAllowance * 100) / 100;
  //   const roundedTransportationAllowance = Math.round(transportationAllowance * 100) / 100;
  //   const roundedAbsentDeduction = Math.round(absentDeduction * 100) / 100;
  //   const roundedGrossPay = Math.round(grossPay * 100) / 100;

  //   return {
  //     employeeId: snapshot.employeeId,
  //     periodStart: snapshot.periodStart,
  //     periodEnd: snapshot.periodEnd,
  //     baseSalary: roundedBaseSalary,
  //     regularPay: roundedRegularPay,
  //     overtimePay: roundedOvertimePay,
  //     medicalAllowance: roundedMedicalAllowance,
  //     transportationAllowance: roundedTransportationAllowance,
  //     absentDeduction: roundedAbsentDeduction,
  //     grossPay: roundedGrossPay,
  //     currency,
  //     calculationType,
  //     appliedRules,
  //   };
  // }
  calculate(input: PayrollRuleEngineInput): PayrollCalculation {
    const { snapshot, employee } = input;

    const salaryType = (employee.salaryType || "MONTHLY").toUpperCase();
    const isExempt = employee.isExemptEmployee === true;
    const calculationType = isExempt ? "EXEMPT" : salaryType;

    // 1. Quick conversion (Standardize to numbers early)
    const basicSalary = Number(employee.basicSalary || 0);
    const medical = Number(employee.medicalAllowance || 0);
    const transport = Number(employee.transportationAllowance || 0);
    const hourlyRate = Number(employee.hourlyRate || 0);
    const overtimeHourlyRate = Number(employee.overtimeHourlyRate || 0);
    const overtimeRate = Number(employee.overtimeRate || 1.5);

    let regularPay = 0;
    let overtimePay = 0;
    let absentDeduction = 0;
    let baseSalary = 0;
    let medicalAllowance = 0;
    let transportationAllowance = 0;

    // 2. Optimized Calculation Logic
    if (calculationType === "EXEMPT" || calculationType === "HOURLY") {
      // Shared Logic: Work hours * rate
      regularPay = snapshot.workHours * hourlyRate;

      if (snapshot.overtimeHours > 0) {
        const effectiveOT =
          overtimeHourlyRate > 0
            ? overtimeHourlyRate
            : hourlyRate * overtimeRate;
        overtimePay = snapshot.overtimeHours * effectiveOT;
      }
    } else if (calculationType === "MONTHLY") {
      baseSalary = basicSalary;
      medicalAllowance = medical;
      transportationAllowance = transport;
      const totalMonthlyGross = basicSalary + medical + transport;

      // Absent Deduction
      if (snapshot.absentDays > 0 && snapshot.totalDays > 0) {
        const dailySalary = totalMonthlyGross / snapshot.totalDays;
        absentDeduction = snapshot.absentDays * dailySalary;
      }

      // Overtime for Monthly
      if (snapshot.overtimeHours > 0) {
        let effectiveOT = 0;
        if (overtimeHourlyRate > 0) {
          effectiveOT = overtimeHourlyRate;
        } else if (hourlyRate > 0) {
          effectiveOT = hourlyRate * overtimeRate;
        } else if (basicSalary > 0 && snapshot.totalDays > 0) {
          // Fallback: Calculate hourly from monthly (Standard 22 days, 8 hours)
          effectiveOT = (basicSalary / (snapshot.totalDays * 8)) * overtimeRate;
        }
        overtimePay = snapshot.overtimeHours * effectiveOT;
      }
    }

    // 3. Final Gross Calculation
    const grossPay =
      baseSalary +
      regularPay +
      overtimePay +
      medicalAllowance +
      transportationAllowance -
      absentDeduction;

    // 4. Return Rounded Result (Round once at the end)
    return {
      baseSalary: Math.round(baseSalary),
      regularPay: Math.round(regularPay),
      overtimePay: Math.round(overtimePay),
      medicalAllowance: Math.round(medicalAllowance),
      transportationAllowance: Math.round(transportationAllowance),
      absentDeduction: Math.round(absentDeduction),
      grossPay: Math.round(grossPay),
      currency: employee.currency || "PKR",
      appliedRules: [`CALC_TYPE_${calculationType}`], // Minimal logging for speed
    };
  }

  /**
   * Convert value to number (handles string/number from DB)
   * Pure function
   */
  private toNumber(value: string | number | null | undefined): number {
    if (value === null || value === undefined || value === "") {
      return 0;
    }
    if (typeof value === "number") {
      return value;
    }
    if (typeof value === "string") {
      const parsed = parseFloat(value);
      return isNaN(parsed) ? 0 : parsed;
    }
    return 0;
  }

  /**
   * Calculate payroll for multiple employees
   * Pure function: deterministic, no side effects
   *
   * @param inputs Array of snapshot and employee data
   * @returns Array of calculated payrolls
   */
  calculateBatch(inputs: PayrollRuleEngineInput[]): PayrollCalculation[] {
    return inputs.map((input) => this.calculate(input));
  }
}

export const payrollRuleEngine = new PayrollRuleEngine();

