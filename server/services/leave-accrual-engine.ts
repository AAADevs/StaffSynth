/**
 * Leave Accrual Engine
 * 
 * Handles accrual calculations for leave policies that use the accrual method.
 * Supports multiple accrual frequencies: monthly, bi-weekly, weekly, daily.
 * Also handles front-loading initialization and pro-rata for mid-year hires.
 * 
 * Processing flow:
 * 1. For each company, get active leave policies with methodType === 'accrual'
 * 2. For each policy, get all active employees
 * 3. Calculate accrual amount based on frequency and rate
 * 4. Apply pro-rata if employee is mid-year hire
 * 5. Check accrual cap before adding
 * 6. Update or create balance record
 * 
 * @module services/leave-accrual-engine
 */

import { storage } from '../storage';
import type { LeavePolicy, LeaveBalance } from '../storage';
import { leaveBalanceService } from './leave-balance-service';

// ============================================================================
// TYPES
// ============================================================================

export interface AccrualRunResult {
  companyId: string;
  policyId: number;
  policyName: string;
  employeesProcessed: number;
  employeesAccrued: number;
  employeesSkipped: number;
  totalAccrualAmount: number;
  errors: string[];
}

export interface AccrualBatchResult {
  runDate: Date;
  companiesProcessed: number;
  results: AccrualRunResult[];
  errors: string[];
}

// ============================================================================
// ACCRUAL ENGINE
// ============================================================================

class LeaveAccrualEngine {
  /**
   * Determine if accrual should run for a given policy based on frequency and current date.
   */
  shouldAccrueToday(policy: LeavePolicy, today: Date): boolean {
    const frequency = policy.accrualFrequency || 'monthly';
    const dayOfMonth = today.getDate();
    const dayOfWeek = today.getDay(); // 0=Sun, 1=Mon, ...

    switch (frequency) {
      case 'daily':
        // Accrue every working day (skip weekends)
        return dayOfWeek !== 0 && dayOfWeek !== 6;

      case 'weekly':
        // Accrue every Monday
        return dayOfWeek === 1;

      case 'bi_weekly':
        // Accrue on 1st and 15th
        return dayOfMonth === 1 || dayOfMonth === 15;

      case 'monthly':
        // Accrue on 1st of each month
        return dayOfMonth === 1;

      case 'quarterly':
        // Accrue on 1st of quarter months (Jan, Apr, Jul, Oct)
        const month = today.getMonth(); // 0-indexed
        return dayOfMonth === 1 && [0, 3, 6, 9].includes(month);

      case 'annually':
        // Accrue on Jan 1st
        return dayOfMonth === 1 && today.getMonth() === 0;

      default:
        return false;
    }
  }

  /**
   * Calculate the accrual amount per period based on policy configuration.
   */
  calculateAccrualAmount(policy: LeavePolicy): number {
    if (policy.accrualRate) {
      return policy.accrualRate;
    }

    // Fallback: derive from maxDaysPerYear and frequency
    const maxDays = policy.maxDaysPerYear || 0;
    if (maxDays === 0) return 0;

    const frequency = policy.accrualFrequency || 'monthly';

    switch (frequency) {
      case 'daily':
        return Math.round((maxDays / 260) * 100) / 100; // ~260 working days/year
      case 'weekly':
        return Math.round((maxDays / 52) * 100) / 100;
      case 'bi_weekly':
        return Math.round((maxDays / 24) * 100) / 100;
      case 'monthly':
        return Math.round((maxDays / 12) * 100) / 100;
      case 'quarterly':
        return Math.round((maxDays / 4) * 100) / 100;
      case 'annually':
        return maxDays;
      default:
        return 0;
    }
  }

  /**
   * Calculate pro-rata factor for mid-year hires.
   * Returns a factor between 0 and 1.
   */
  calculateProRataFactor(hireDate: Date, year: number): number {
    const hireYear = hireDate.getFullYear();
    
    if (hireYear < year) return 1.0; // Full year
    if (hireYear > year) return 0; // Not yet hired

    // Same year - calculate remaining months
    const hireMonth = hireDate.getMonth(); // 0-indexed
    const remainingMonths = 12 - hireMonth;
    return Math.round((remainingMonths / 12) * 100) / 100;
  }

  /**
   * Run accrual for a single company policy.
   */
  async runAccrualForPolicy(
    companyId: string,
    policy: LeavePolicy,
    today: Date
  ): Promise<AccrualRunResult> {
    const result: AccrualRunResult = {
      companyId,
      policyId: policy.id,
      policyName: policy.name || `Policy ${policy.id}`,
      employeesProcessed: 0,
      employeesAccrued: 0,
      employeesSkipped: 0,
      totalAccrualAmount: 0,
      errors: [],
    };

    try {
      // Get all active employees for this company
      const employees = await storage.getEmployees(companyId);
      const activeEmployees = employees.filter((e: any) => e.status === 'active' || !e.status);

      const accrualAmount = this.calculateAccrualAmount(policy);
      if (accrualAmount === 0) {
        result.employeesSkipped = activeEmployees.length;
        return result;
      }

      const year = today.getFullYear();

      for (const employee of activeEmployees) {
        result.employeesProcessed++;

        try {
          // Check if already accrued for this period
          const balance = await storage.getLeaveBalanceForEmployee(
            employee.id, companyId, policy.id, year
          );

          if (balance?.lastAccrualDate) {
            const lastAccrual = new Date(balance.lastAccrualDate);
            // Skip if already accrued today 
            if (
              lastAccrual.getFullYear() === today.getFullYear() &&
              lastAccrual.getMonth() === today.getMonth() &&
              lastAccrual.getDate() === today.getDate()
            ) {
              result.employeesSkipped++;
              continue;
            }
          }

          // Apply pro-rata for mid-year hires
          let effectiveAccrual = accrualAmount;
          if (policy.proRataEnabled && employee.hireDate) {
            const proRataFactor = this.calculateProRataFactor(new Date(employee.hireDate), year);
            // Only adjust first-time accrual (if no balance exists yet)
            if (!balance) {
              effectiveAccrual = Math.round(accrualAmount * proRataFactor * 100) / 100;
            }
          }

          // Add accrual
          await leaveBalanceService.addAccrual(
            employee.id, companyId, policy.id, year, effectiveAccrual
          );

          result.employeesAccrued++;
          result.totalAccrualAmount += effectiveAccrual;
        } catch (err: any) {
          result.errors.push(`Employee ${employee.id}: ${err.message}`);
        }
      }
    } catch (err: any) {
      result.errors.push(`Policy ${policy.id}: ${err.message}`);
    }

    return result;
  }

  /**
   * Run accrual for all policies in a company.
   */
  async runAccrualForCompany(companyId: string, today: Date = new Date()): Promise<AccrualRunResult[]> {
    const policies = await storage.getLeavePolicies(companyId);
    const accrualPolicies = policies.filter(p => p.methodType === 'accrual' && p.isActive);

    const results: AccrualRunResult[] = [];

    for (const policy of accrualPolicies) {
      if (this.shouldAccrueToday(policy, today)) {
        const result = await this.runAccrualForPolicy(companyId, policy, today);
        results.push(result);
      }
    }

    return results;
  }

  /**
   * Front-load balances for all employees under a front-loading policy.
   * Typically called at year start or when a new employee joins.
   */
  async frontLoadForPolicy(
    companyId: string,
    policy: LeavePolicy,
    year: number,
    employeeIds?: number[]
  ): Promise<{ processed: number; loaded: number; errors: string[] }> {
    const result = { processed: 0, loaded: 0, errors: [] as string[] };

    if (policy.methodType !== 'front_load' || !policy.isActive) {
      return result;
    }

    const employees = employeeIds
      ? await Promise.all(employeeIds.map(id => storage.getEmployee(id, companyId)))
      : await storage.getEmployees(companyId);

    const activeEmployees = employees.filter((e: any) => e && (e.status === 'active' || !e.status));

    for (const employee of activeEmployees) {
      if (!employee) continue;
      result.processed++;

      try {
        let proRataFactor = 1.0;
        if (policy.proRataEnabled && employee.hireDate) {
          proRataFactor = this.calculateProRataFactor(new Date(employee.hireDate), year);
        }

        const totalDays = policy.maxDaysPerYear || 0;
        await leaveBalanceService.frontLoadBalance(
          employee.id, companyId, policy.id, year, totalDays, proRataFactor
        );
        result.loaded++;
      } catch (err: any) {
        result.errors.push(`Employee ${employee.id}: ${err.message}`);
      }
    }

    return result;
  }

  /**
   * Initialize front-loaded balances for all front-load policies in a company.
   * Called at the start of a new year.
   */
  async initializeFrontLoadForYear(companyId: string, year: number): Promise<void> {
    const policies = await storage.getLeavePolicies(companyId);
    const frontLoadPolicies = policies.filter(p => p.methodType === 'front_load' && p.isActive);

    for (const policy of frontLoadPolicies) {
      await this.frontLoadForPolicy(companyId, policy, year);
    }
  }
}

export const leaveAccrualEngine = new LeaveAccrualEngine();
