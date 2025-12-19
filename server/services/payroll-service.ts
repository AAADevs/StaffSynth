// Payroll Calculation Service
// Calculates salaries based on hours worked from attendance records

import { storage } from "../storage";
import type { Employee, AttendanceRecord, Shift, InsertPayrollRecord } from "@shared/schema";

export interface HoursCalculation {
  regularHours: number;
  overtimeHours: number;
  totalHours: number;
}

export interface PayrollCalculation {
  regularHours: number;
  overtimeHours: number;
  totalHours: number;
  // Salary components
  basicSalary: number;
  medicalAllowance: number;
  transportationAllowance: number;
  // Hours-based pay
  regularPay: number;
  overtimePay: number;
  // Calculated totals
  grossSalary: number; // Basic + Allowances + Hours pay
  taxDeduction: number;
  loanDeduction: number; // Loan repayment deduction
  advanceDeduction: number; // Advance salary deduction
  netSalary: number; // Gross - Tax - Loan - Advance
  totalPay: number; // Deprecated - same as netSalary
  currency: string; // Currency code (USD, PKR, AED, EUR)
}

export class PayrollService {
  /**
   * Check if a date is a weekend (Saturday or Sunday)
   * @deprecated Use policyResolverService.isDayOff() instead
   */
  private isWeekend(date: Date): boolean {
    const day = date.getDay();
    return day === 0 || day === 6; // 0 = Sunday, 6 = Saturday
  }

  /**
   * Check if a date is a day-off using company policy
   */
  private async isDayOff(companyId: string, date: Date): Promise<boolean> {
    try {
      const { policyResolverService } = await import('./policy-resolver-service');
      return await policyResolverService.isDayOff(companyId, date);
    } catch (error) {
      // Fallback to weekend check if policy resolver fails
      return this.isWeekend(date);
    }
  }

  /**
   * Calculate hours worked from attendance records for a given period
   * @param calculationMethod "hours" = by actual hours worked, "attendance" = by present days
   * @param companyId Company ID for policy resolution
   */
  async calculateHoursWorked(
    attendanceRecords: AttendanceRecord[],
    shift?: Shift,
    calculationMethod: "hours" | "attendance" = "hours",
    companyId?: string
  ): Promise<HoursCalculation> {
    let totalHours = 0;
    let regularHours = 0;
    let overtimeHours = 0;

    // Calculate expected hours per day from shift
    const shiftDailyHours = shift ? this.calculateShiftHours(shift) : 8; // Default 8 hours

    // Group records by shift window (instead of calendar date)
    const recordsByWindow = new Map<string, AttendanceRecord[]>();
    
    for (const record of attendanceRecords) {
      if (!record.clockOut) continue; // Skip incomplete records

      const clockInDate = new Date(record.clockIn);
      
      // Exclude day-offs using company policy
      if (companyId) {
        const isOff = await this.isDayOff(companyId, clockInDate);
        if (isOff) {
          continue; // Skip day-off records
        }
      } else {
        // Fallback to weekend check if no companyId
        if (this.isWeekend(clockInDate)) {
          continue; // Skip weekend records
        }
      }
      
      // Get shift window key for grouping
      // Use employee's shift if available, otherwise use default shift from policy
      const employee = await storage.getEmployee(record.employeeId, companyId);
      const employeeShift = employee?.shiftId ? await storage.getShift(employee.shiftId) : null;
      
      const windowKey = await shiftWindowService.getShiftWindowKey(
        record.clockIn,
        employeeShift || shift || null,
        companyId || '',
        record.employeeId
      );
      
      if (!recordsByWindow.has(windowKey)) {
        recordsByWindow.set(windowKey, []);
      }
      recordsByWindow.get(windowKey)!.push(record);
    }

    // Process each shift window's records
    for (const [windowKey, windowRecords] of Array.from(recordsByWindow.entries())) {
      // Get the clock-in date from the first record in the window for day-off check
      const firstRecord = windowRecords[0];
      if (!firstRecord) continue;
      
      const clockInDate = new Date(firstRecord.clockIn);
      
      // Skip day-offs (shouldn't happen due to filtering above, but double-check)
      if (companyId) {
        const isOff = await this.isDayOff(companyId, clockInDate);
        if (isOff) {
          continue;
        }
      } else {
        // Fallback to weekend check if no companyId
        if (this.isWeekend(clockInDate)) {
          continue;
        }
      }
      
      let windowHours = 0;
      let hasPresentRecord = false;
      
      // Check attendance status for each record in the window
      for (const record of windowRecords) {
        const attendanceStatus = (record as any).attendanceStatus || "present";
        
        // Skip paid leave and absent days
        if (attendanceStatus === "paid_leave" || attendanceStatus === "absent") {
          continue; // No hours counted for paid leave or absent
        }
        
        hasPresentRecord = true;
        
        if (calculationMethod === "attendance") {
          // By attendance: count full day hours if present (regardless of actual hours)
          if (attendanceStatus === "half_day") {
            windowHours += 4.5; // Half day = 4.5 hours
          } else {
            windowHours += shiftDailyHours; // Full day = expected shift hours
          }
        } else {
          // By hours: count actual hours worked
          // For half-day, count 4.5 hours (or actual hours if less)
          if (attendanceStatus === "half_day") {
            const actualHours = this.calculateRecordHours(record);
            windowHours += Math.min(actualHours, 4.5); // Cap at 4.5 hours for half-day
          } else {
            // For present, count actual hours
            windowHours += this.calculateRecordHours(record);
          }
        }
      }
      
      // Only count windows with present records
      if (hasPresentRecord) {
        totalHours += windowHours;
        
        // Apply overtime threshold once per window
        if (windowHours > shiftDailyHours) {
          regularHours += shiftDailyHours;
          overtimeHours += windowHours - shiftDailyHours;
        } else {
          regularHours += windowHours;
        }
      }
    }

    return {
      regularHours: Math.round(regularHours * 100) / 100,
      overtimeHours: Math.round(overtimeHours * 100) / 100,
      totalHours: Math.round(totalHours * 100) / 100,
    };
  }

  /**
   * Calculate hours for a single attendance record
   * Properly handles timestamps including overnight shifts
   */
  private calculateRecordHours(record: AttendanceRecord): number {
    if (!record.clockOut) return 0;

    const clockIn = new Date(record.clockIn);
    const clockOut = new Date(record.clockOut);
    
    // Calculate difference in milliseconds
    // Since both are timestamps, clockOut should always be after clockIn
    const diffMs = clockOut.getTime() - clockIn.getTime();
    
    // If difference is negative, data is corrupt
    if (diffMs < 0) {
      console.error('Invalid attendance record: clock-out is before clock-in', record);
      return 0;
    }
    
    const hours = diffMs / (1000 * 60 * 60); // Convert milliseconds to hours

    // Sanity check: max 24 hours per attendance record
    return Math.min(hours, 24);
  }

  /**
   * Calculate expected hours per day from shift
   * Handles overnight shifts (e.g., 22:00 to 06:00 = 8 hours)
   */
  private calculateShiftHours(shift: Shift): number {
    // Parse shift times (format: "HH:MM:SS" or "HH:MM")
    const [startHour, startMin] = shift.startTime.split(":").map(Number);
    const [endHour, endMin] = shift.endTime.split(":").map(Number);

    const startMinutes = startHour * 60 + startMin;
    let endMinutes = endHour * 60 + endMin;

    // Handle overnight shifts: if end time is before start time, add 24 hours
    if (endMinutes <= startMinutes) {
      endMinutes += 24 * 60; // Add 24 hours in minutes
    }

    const diffMinutes = endMinutes - startMinutes;
    const hours = diffMinutes / 60;

    return hours;
  }

  /**
   * Calculate salary based on hours worked
   */
  calculatePayroll(
    employee: Employee,
    hoursCalculation: HoursCalculation,
    payPeriodDays?: number, // Optional: number of days in pay period for prorating monthly salary
    loanDeduction?: number, // Optional: loan repayment amount for this period
    advanceDeduction?: number // Optional: advance salary deduction for this period
  ): PayrollCalculation {
    const { regularHours, overtimeHours, totalHours } = hoursCalculation;

    // Get employee's hourly rate and overtime multiplier
    // Salary fields are now numbers in the database, but handle both number and string for safety
    const hourlyRate = employee.hourlyRate ? (typeof employee.hourlyRate === 'number' ? employee.hourlyRate : parseFloat(String(employee.hourlyRate))) : 0;
    const overtimeRate = employee.overtimeRate ? (typeof employee.overtimeRate === 'number' ? employee.overtimeRate : parseFloat(String(employee.overtimeRate))) : 1.5;

    // Calculate hours-based pay
    let regularPay = 0;
    let overtimePay = 0;
    let basicSalary = 0;
    let medicalAllowance = 0;
    let transportationAllowance = 0;

    if (employee.salaryType === "hourly") {
      // For hourly employees, calculate pay based on hours worked
      regularPay = regularHours * hourlyRate;
      overtimePay = overtimeHours * hourlyRate * overtimeRate;
      // Hourly employees don't get fixed salary components
      basicSalary = 0;
      medicalAllowance = 0;
      transportationAllowance = 0;
    } else {
      // For monthly employees, prorate salary based on pay period
      // Salary fields are now numbers in the database, but handle both number and string for safety
      const monthlyBasic = employee.basicSalary ? (typeof employee.basicSalary === 'number' ? employee.basicSalary : parseFloat(String(employee.basicSalary))) : 0;
      const monthlyMedical = employee.medicalAllowance ? (typeof employee.medicalAllowance === 'number' ? employee.medicalAllowance : parseFloat(String(employee.medicalAllowance))) : 0;
      const monthlyTransport = employee.transportationAllowance ? (typeof employee.transportationAllowance === 'number' ? employee.transportationAllowance : parseFloat(String(employee.transportationAllowance))) : 0;
      
      // If payPeriodDays is provided and less than a full month, prorate the monthly salary
      // Otherwise, use full monthly amount (for full month calculations)
      if (payPeriodDays && payPeriodDays > 0) {
        // Prorate based on days in period (assuming 30 days per month for consistency)
        // For periods >= 30 days, use full monthly amount
        const daysInMonth = 30;
        const prorationFactor = Math.min(payPeriodDays / daysInMonth, 1);
        basicSalary = monthlyBasic * prorationFactor;
        medicalAllowance = monthlyMedical * prorationFactor;
        transportationAllowance = monthlyTransport * prorationFactor;
      } else {
        // Full month salary (default)
        basicSalary = monthlyBasic;
        medicalAllowance = monthlyMedical;
        transportationAllowance = monthlyTransport;
      }
    }

    // Calculate gross salary = basic + allowances + hours pay
    const grossSalary = basicSalary + medicalAllowance + transportationAllowance + regularPay + overtimePay;
    
    // Use manual tax deduction from employee record (default to 0 if not set)
    const taxDeduction = (employee.monthlyTaxDeduction !== null && employee.monthlyTaxDeduction !== undefined)
      ? (typeof employee.monthlyTaxDeduction === 'number' 
          ? employee.monthlyTaxDeduction 
          : parseFloat(String(employee.monthlyTaxDeduction)))
      : 0;
    
    // Get loan and advance deductions (default to 0 if not provided)
    const loanDeductionAmount = loanDeduction || 0;
    const advanceDeductionAmount = advanceDeduction || 0;
    
    // Calculate net salary = gross - tax - loan - advance
    const netSalary = grossSalary - taxDeduction - loanDeductionAmount - advanceDeductionAmount;

    return {
      regularHours,
      overtimeHours,
      totalHours,
      basicSalary: Math.round(basicSalary * 100) / 100,
      medicalAllowance: Math.round(medicalAllowance * 100) / 100,
      transportationAllowance: Math.round(transportationAllowance * 100) / 100,
      regularPay: Math.round(regularPay * 100) / 100,
      overtimePay: Math.round(overtimePay * 100) / 100,
      grossSalary: Math.round(grossSalary * 100) / 100,
      taxDeduction: Math.round(taxDeduction * 100) / 100,
      loanDeduction: Math.round(loanDeductionAmount * 100) / 100,
      advanceDeduction: Math.round(advanceDeductionAmount * 100) / 100,
      netSalary: Math.round(netSalary * 100) / 100,
      totalPay: Math.round(netSalary * 100) / 100, // Deprecated - same as netSalary
      currency: employee.currency || "USD", // Get currency from employee
    };
  }


  /**
   * Get payroll summary for an employee for a specific period
   */
  async getEmployeePayrollSummary(
    employeeId: number,
    startDate: Date,
    endDate: Date,
    loanDeduction?: number,
    advanceDeduction?: number,
    calculationMethod: "hours" | "attendance" = "hours",
    companyId?: string
  ): Promise<PayrollCalculation & { employee: Employee }> {
    // Get employee data - verify it belongs to company if companyId provided
    const employee = await storage.getEmployee(employeeId, companyId);
    if (!employee) {
      throw new Error(`Employee not found: ${employeeId}`);
    }

    // Get attendance records for period
    // Set endDate to end of day to include all records on that date
    const endOfPeriod = new Date(endDate);
    endOfPeriod.setHours(23, 59, 59, 999);
    
    const startOfPeriod = new Date(startDate);
    startOfPeriod.setHours(0, 0, 0, 0);
    
    // Calculate number of days in pay period for prorating monthly salaries
    const payPeriodDays = Math.ceil((endOfPeriod.getTime() - startOfPeriod.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    
    const allRecordsResult = await storage.getAttendanceRecords();
    const allRecords = Array.isArray(allRecordsResult) ? allRecordsResult : allRecordsResult.records;
    const periodRecords = allRecords.filter(
      (record) => {
        const clockInDate = new Date(record.clockIn);
        return (
          record.employeeId === employeeId &&
          clockInDate >= startOfPeriod &&
          clockInDate <= endOfPeriod
        );
      }
    );

    // Calculate hours worked (excludes weekends automatically)
    const hoursCalculation = await this.calculateHoursWorked(periodRecords, employee.shift || undefined, calculationMethod, employee.companyId);

    // Calculate payroll with pay period days for prorating monthly salaries
    const payrollCalculation = this.calculatePayroll(employee, hoursCalculation, payPeriodDays, loanDeduction, advanceDeduction);

    return {
      ...payrollCalculation,
      employee,
    };
  }

  /**
   * Generate payroll records for all employees for a given period
   * @param loanAdvanceMap Optional map of employeeId -> { loanDeduction, advanceDeduction }
   */
  async generatePayrollPeriod(
    startDate: Date,
    endDate: Date,
    loanAdvanceMap?: Map<number, { loanDeduction?: number; advanceDeduction?: number }>,
    calculationMethod: "hours" | "attendance" = "hours",
    companyId?: string
  ): Promise<PayrollCalculation[]> {
    const employees = await storage.getEmployees(companyId);
    const payrollResults: PayrollCalculation[] = [];

    for (const employee of employees) {
      if (employee.status !== "active") continue;

      const deductions = loanAdvanceMap?.get(employee.id);
      const payroll = await this.getEmployeePayrollSummary(
        employee.id, 
        startDate, 
        endDate,
        deductions?.loanDeduction,
        deductions?.advanceDeduction,
        calculationMethod,
        companyId
      );
      payrollResults.push(payroll);
    }

    return payrollResults;
  }

  /**
   * Create payroll record in database
   */
  async createPayrollRecord(
    employeeId: number,
    startDate: Date,
    endDate: Date
  ): Promise<void> {
    const summary = await this.getEmployeePayrollSummary(employeeId, startDate, endDate);

    const payrollRecord: InsertPayrollRecord = {
      employeeId,
      payPeriodStart: startDate.toISOString().split("T")[0],
      payPeriodEnd: endDate.toISOString().split("T")[0],
      regularHours: summary.regularHours.toString(),
      overtimeHours: summary.overtimeHours.toString(),
      totalHours: summary.totalHours.toString(),
      // Salary components
      basicSalary: summary.basicSalary.toString(),
      medicalAllowance: summary.medicalAllowance.toString(),
      transportationAllowance: summary.transportationAllowance.toString(),
      // Hours-based pay
      regularPay: summary.regularPay.toString(),
      overtimePay: summary.overtimePay.toString(),
      // Calculated totals
      grossSalary: summary.grossSalary.toString(),
      taxDeduction: summary.taxDeduction.toString(),
      loanDeduction: summary.loanDeduction.toString(),
      advanceDeduction: summary.advanceDeduction.toString(),
      netSalary: summary.netSalary.toString(),
      totalPay: summary.totalPay.toString(),
      currency: summary.currency,
      status: "pending",
    };

    await storage.createPayrollRecord(payrollRecord);
  }
}

export const payrollService = new PayrollService();
