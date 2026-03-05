/**
 * Leave Accrual Cron Service
 * 
 * Runs daily to process leave accruals for all companies.
 * Uses setInterval pattern consistent with existing cron jobs in the codebase.
 * 
 * Runs at midnight (checking each company's timezone) to:
 * 1. Process accrual for policies with methodType === 'accrual'
 * 2. Initialize front-loaded balances on Jan 1st for front_load policies
 * 3. Process carry-over on Jan 1st for the previous year
 * 
 * @module services/leave-accrual-cron
 */

import { leaveAccrualEngine, AccrualRunResult } from './leave-accrual-engine';
import { leaveBalanceService } from './leave-balance-service';
import { storage } from '../storage';

// ============================================================================
// TYPES
// ============================================================================

export interface AccrualCronResult {
  runDate: Date;
  companiesProcessed: number;
  totalEmployeesAccrued: number;
  totalAccrualAmount: number;
  carryOverProcessed: boolean;
  errors: string[];
}

// ============================================================================
// ACCRUAL CRON PROCESSOR
// ============================================================================

/**
 * Process leave accruals for a single company.
 */
export async function processLeaveAccruals(companyId: string): Promise<AccrualRunResult[]> {
  const today = new Date();
  
  console.log(`[LEAVE-ACCRUAL] Processing accruals for company ${companyId}...`);
  
  const results = await leaveAccrualEngine.runAccrualForCompany(companyId, today);
  
  for (const result of results) {
    console.log(
      `[LEAVE-ACCRUAL] Policy ${result.policyName}: ` +
      `processed=${result.employeesProcessed} ` +
      `accrued=${result.employeesAccrued} ` +
      `skipped=${result.employeesSkipped} ` +
      `total=${result.totalAccrualAmount.toFixed(2)} days`
    );
    if (result.errors.length > 0) {
      console.error(`[LEAVE-ACCRUAL] Errors:`, result.errors);
    }
  }
  
  return results;
}

/**
 * Process year-end operations: carry-over and front-load initialization.
 * Should be called on Jan 1st of each year.
 */
export async function processYearEndOperations(companyId: string): Promise<void> {
  const today = new Date();
  const currentYear = today.getFullYear();
  const previousYear = currentYear - 1;
  
  // Only run on Jan 1st
  if (today.getMonth() !== 0 || today.getDate() !== 1) {
    return;
  }
  
  console.log(`[LEAVE-ACCRUAL] Processing year-end operations for company ${companyId}...`);
  
  try {
    // Process carry-over from previous year
    const carryOverResult = await leaveBalanceService.processCarryOver(
      companyId, previousYear, currentYear
    );
    console.log(
      `[LEAVE-ACCRUAL] Carry-over: ` +
      `processed=${carryOverResult.processed} ` +
      `carried=${carryOverResult.carried.toFixed(2)} ` +
      `forfeited=${carryOverResult.forfeited.toFixed(2)}`
    );
    
    // Initialize front-loaded balances for new year
    await leaveAccrualEngine.initializeFrontLoadForYear(companyId, currentYear);
    console.log(`[LEAVE-ACCRUAL] Front-loaded balances initialized for ${currentYear}`);
  } catch (err: any) {
    console.error(`[LEAVE-ACCRUAL] Year-end error for ${companyId}:`, err.message);
  }
}

/**
 * Main cron processor - iterates all companies and processes accruals.
 */
export async function runLeaveAccrualCron(): Promise<AccrualCronResult> {
  const result: AccrualCronResult = {
    runDate: new Date(),
    companiesProcessed: 0,
    totalEmployeesAccrued: 0,
    totalAccrualAmount: 0,
    carryOverProcessed: false,
    errors: [],
  };
  
  try {
    // Get all unique company IDs
    const allEmployees = await storage.getEmployees();
    const companyIds = new Set<string>();
    allEmployees.forEach(emp => {
      if (emp.companyId) companyIds.add(emp.companyId);
    });
    
    for (const companyId of companyIds) {
      try {
        // Process year-end operations (carry-over + front-loading) on Jan 1st
        await processYearEndOperations(companyId);
        
        // Process daily accruals
        const accrualResults = await processLeaveAccruals(companyId);
        
        result.companiesProcessed++;
        for (const r of accrualResults) {
          result.totalEmployeesAccrued += r.employeesAccrued;
          result.totalAccrualAmount += r.totalAccrualAmount;
          result.errors.push(...r.errors);
        }
      } catch (companyError: any) {
        const msg = `Company ${companyId}: ${companyError.message}`;
        console.error(`[LEAVE-ACCRUAL] Error:`, msg);
        result.errors.push(msg);
      }
    }
  } catch (err: any) {
    console.error(`[LEAVE-ACCRUAL] Fatal error:`, err.message);
    result.errors.push(`Fatal: ${err.message}`);
  }
  
  console.log(
    `[LEAVE-ACCRUAL] Cron complete: ` +
    `companies=${result.companiesProcessed} ` +
    `accrued=${result.totalEmployeesAccrued} ` +
    `total=${result.totalAccrualAmount.toFixed(2)} days ` +
    `errors=${result.errors.length}`
  );
  
  return result;
}

/**
 * Start the leave accrual cron with setInterval.
 * Runs every hour to catch midnight in different company timezones.
 */
export function startLeaveAccrualCron(): void {
  const ACCRUAL_INTERVAL_MS = 60 * 60 * 1000; // 1 hour
  
  console.log('[LEAVE-ACCRUAL] Starting leave accrual cron (hourly interval)');
  
  // Run immediately on startup then at interval
  setTimeout(() => {
    runLeaveAccrualCron().catch(err => {
      console.error('[LEAVE-ACCRUAL] Initial run failed:', err.message);
    });
  }, 30_000); // 30s delay to let DB initialize
  
  setInterval(async () => {
    try {
      await runLeaveAccrualCron();
    } catch (err: any) {
      console.error('[LEAVE-ACCRUAL] Cron interval error:', err.message);
    }
  }, ACCRUAL_INTERVAL_MS);
}
