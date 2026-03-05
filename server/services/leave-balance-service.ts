/**
 * Leave Balance Service
 * 
 * Manages leave balance validation, calculations, and checking
 * before leave requests are submitted, approved, or rejected.
 * 
 * Key responsibilities:
 * - Check if employee has sufficient balance for a leave request
 * - Calculate total days for a leave request (excluding weekends/holidays)
 * - Front-load balance at start of year or hire
 * - Adjust balances after leave approval/cancellation
 * - Handle carry-over calculations at year-end
 * 
 * @module services/leave-balance-service
 */

import { storage } from '../storage';
import type { LeaveBalance, LeavePolicy, EmployeeLeave } from '../storage';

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

// ============================================================================
// LEAVE BALANCE SERVICE
// ============================================================================

class LeaveBalanceService {
  /**
   * Calculate business/working days between two dates, 
   * excluding weekends and company holidays.
   */
  async calculateWorkingDays(
    startDate: Date,
    endDate: Date,
    companyId: string,
    isHalfDay: boolean = false
  ): Promise<LeaveDaysCalculation> {
    // Get company working days configuration
    const companySettings = await storage.getCompanySettings(companyId);
    
    // Default working days: Mon-Fri (1-5), adjustable per company
    const workingDaysOfWeek = new Set([1, 2, 3, 4, 5]); // Mon=1, Sun=0
    
    // Get company holidays for the date range
    const holidays = await storage.getCompanyHolidays(companyId);
    const holidayDates = new Set(
      holidays.map(h => {
        const d = new Date(h.date);
        return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      })
    );

    let totalDays = 0;
    let workingDays = 0;
    let weekendDays = 0;
    let holidayDays = 0;

    const current = new Date(startDate);
    current.setHours(0, 0, 0, 0);
    const end = new Date(endDate);
    end.setHours(0, 0, 0, 0);

    while (current <= end) {
      totalDays++;
      const dayOfWeek = current.getDay();
      const dateKey = `${current.getFullYear()}-${current.getMonth()}-${current.getDate()}`;

      if (!workingDaysOfWeek.has(dayOfWeek)) {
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
    isHalfDay: boolean = false
  ): Promise<BalanceCheckResult> {
    const year = startDate.getFullYear();

    // Get leave policy
    const policy = await storage.getLeavePolicy(leaveTypeId, companyId);

    // Get current balance
    const balance = await storage.getLeaveBalanceForEmployee(
      employeeId, companyId, leaveTypeId, year
    );

    // Calculate working days requested
    const dayCalc = await this.calculateWorkingDays(startDate, endDate, companyId, isHalfDay);
    const requestedDays = dayCalc.workingDays;

    // If no balance record exists, check if policy allows it
    const available = balance
      ? (balance.totalAccrued + balance.frontLoadedAmount + balance.carriedOver + balance.adjustment) - balance.used - balance.forfeited
      : 0;

    const allowNegative = policy?.allowNegativeBalance ?? false;
    const negativeLimit = policy?.negativeBalanceLimit ?? 0;

    const effectiveAvailable = allowNegative ? available + negativeLimit : available;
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
   * Deduct balance when a leave is approved.
   */
  async deductBalance(
    employeeId: number,
    companyId: string,
    leaveTypeId: number,
    days: number,
    year: number
  ): Promise<LeaveBalance> {
    const balance = await storage.getLeaveBalanceForEmployee(
      employeeId, companyId, leaveTypeId, year
    );

    if (!balance) {
      // Create a new balance with negative usage if allowed
      return await storage.createLeaveBalance({
        employeeId,
        companyId,
        leaveTypeId,
        year,
        totalAccrued: 0,
        frontLoadedAmount: 0,
        used: days,
        carriedOver: 0,
        forfeited: 0,
        adjustment: 0,
        lastAccrualDate: null,
      });
    }

    return await storage.updateLeaveBalance(balance.id, companyId, {
      used: balance.used + days,
    });
  }

  /**
   * Restore balance when a leave is cancelled or rejected after approval.
   */
  async restoreBalance(
    employeeId: number,
    companyId: string,
    leaveTypeId: number,
    days: number,
    year: number
  ): Promise<LeaveBalance> {
    const balance = await storage.getLeaveBalanceForEmployee(
      employeeId, companyId, leaveTypeId, year
    );

    if (!balance) {
      throw new Error(`No leave balance found for employee ${employeeId}, type ${leaveTypeId}, year ${year}`);
    }

    return await storage.updateLeaveBalance(balance.id, companyId, {
      used: Math.max(0, balance.used - days),
    });
  }

  /**
   * Front-load balance for an employee at start of year or hire.
   * Used for front-loading leave allocation method.
   */
  async frontLoadBalance(
    employeeId: number,
    companyId: string,
    leaveTypeId: number,
    year: number,
    totalDays: number,
    proRataFactor: number = 1.0
  ): Promise<LeaveBalance> {
    const amount = Math.round(totalDays * proRataFactor * 100) / 100; // 2 decimal precision

    return await storage.upsertLeaveBalance(
      employeeId, companyId, leaveTypeId, year,
      { frontLoadedAmount: amount }
    );
  }

  /**
   * Add accrual to an employee's balance.
   * Called by the accrual engine/cron.
   */
  async addAccrual(
    employeeId: number,
    companyId: string,
    leaveTypeId: number,
    year: number,
    accrualAmount: number
  ): Promise<LeaveBalance> {
    const balance = await storage.getLeaveBalanceForEmployee(
      employeeId, companyId, leaveTypeId, year
    );

    if (!balance) {
      return await storage.createLeaveBalance({
        employeeId,
        companyId,
        leaveTypeId,
        year,
        totalAccrued: accrualAmount,
        frontLoadedAmount: 0,
        used: 0,
        carriedOver: 0,
        forfeited: 0,
        adjustment: 0,
        lastAccrualDate: new Date(),
      });
    }

    // Check accrual cap
    const policy = await storage.getLeavePolicy(leaveTypeId, companyId);
    let newAccrued = balance.totalAccrued + accrualAmount;
    
    if (policy?.accrualCap && newAccrued > policy.accrualCap) {
      newAccrued = policy.accrualCap;
    }

    return await storage.updateLeaveBalance(balance.id, companyId, {
      totalAccrued: newAccrued,
      lastAccrualDate: new Date(),
    });
  }

  /**
   * Process year-end carry-over for all employees in a company.
   */
  async processCarryOver(
    companyId: string,
    fromYear: number,
    toYear: number
  ): Promise<{ processed: number; carried: number; forfeited: number }> {
    // Get all leave policies
    const policies = await storage.getLeavePolicies(companyId);
    
    let processed = 0;
    let totalCarried = 0;
    let totalForfeited = 0;

    for (const policy of policies) {
      // Get all balances for this policy from the previous year
      const balances = await storage.getLeaveBalances(companyId, {
        leaveTypeId: policy.id,
        year: fromYear,
      });

      for (const balance of balances) {
        const remaining = (balance.totalAccrued + balance.frontLoadedAmount + balance.carriedOver + balance.adjustment) - balance.used - balance.forfeited;
        
        if (remaining <= 0) {
          processed++;
          continue;
        }

        // Calculate carry-over based on policy
        let carryOver = 0;
        let forfeit = 0;

        if (policy.carryOverType === 'unlimited') {
          carryOver = remaining;
        } else if (policy.carryOverType === 'percentage') {
          const pct = Number(policy.carryOverValue) || 0;
          carryOver = Math.round(remaining * (pct / 100) * 100) / 100;
          if (policy.carryOverCap && carryOver > policy.carryOverCap) {
            carryOver = policy.carryOverCap;
          }
        } else if (policy.carryOverType === 'fixed') {
          const fixedVal = Number(policy.carryOverValue) || 0;
          carryOver = Math.min(remaining, fixedVal);
        } else {
          // 'none' - no carry over
          carryOver = 0;
        }

        forfeit = remaining - carryOver;

        // Update old year balance forfeited
        if (forfeit > 0) {
          await storage.updateLeaveBalance(balance.id, companyId, {
            forfeited: balance.forfeited + forfeit,
          });
        }

        // Create or update new year balance with carry-over
        if (carryOver > 0) {
          await storage.upsertLeaveBalance(
            balance.employeeId, companyId, policy.id, toYear,
            { carriedOver: carryOver }
          );
        }

        processed++;
        totalCarried += carryOver;
        totalForfeited += forfeit;
      }
    }

    return { processed, carried: totalCarried, forfeited: totalForfeited };
  }

  /**
   * Get full balance summary for an employee, including all leave types.
   */
  async getEmployeeBalanceSummary(
    employeeId: number,
    companyId: string,
    year: number
  ): Promise<Array<{
    leaveTypeId: number;
    leaveTypeName: string;
    total: number;
    used: number;
    remaining: number;
    carriedOver: number;
    accrued: number;
    frontLoaded: number;
    adjustment: number;
    forfeited: number;
  }>> {
    // Get all leave types for the company
    const leaveTypes = await (storage as any).getLeaveTypes?.(companyId) || [];
    const policies = await storage.getLeavePolicies(companyId);
    const balances = await storage.getLeaveBalances(companyId, { employeeId, year });

    const summary = [];

    for (const lt of leaveTypes) {
      const balance = balances.find((b: LeaveBalance) => b.leaveTypeId === lt.id);
      const total = balance
        ? balance.totalAccrued + balance.frontLoadedAmount + balance.carriedOver + balance.adjustment
        : 0;
      const used = balance?.used || 0;
      const forfeited = balance?.forfeited || 0;

      summary.push({
        leaveTypeId: lt.id,
        leaveTypeName: lt.name,
        total,
        used,
        remaining: total - used - forfeited,
        carriedOver: balance?.carriedOver || 0,
        accrued: balance?.totalAccrued || 0,
        frontLoaded: balance?.frontLoadedAmount || 0,
        adjustment: balance?.adjustment || 0,
        forfeited,
      });
    }

    return summary;
  }
}

export const leaveBalanceService = new LeaveBalanceService();
