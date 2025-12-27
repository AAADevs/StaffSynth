/**
 * One-Time Cleanup Script: Remove Ghost Active Sessions
 * 
 * This script finds and auto-closes stale attendance records that have:
 * - clockIn IS NOT NULL
 * - clockOut IS NULL
 * - workDate < today (in company timezone)
 * 
 * For each record, it:
 * - Sets clockOut = end of workDate (23:59:59 in company timezone)
 * - Sets biometricStatus = 'auto_closed'
 * - Sets attendanceStatus = 'completed'
 * - Adds auditMetadata.reason = 'auto_closed_stale_session'
 * 
 * This script is idempotent - safe to run multiple times.
 * 
 * Usage: npx tsx server/scripts/cleanup-stale-sessions.ts
 */

import "dotenv/config";
import mongoose from 'mongoose';
import { connectDB } from '../db';
import { storage } from '../storage';
import { toZonedTime, fromZonedTime } from 'date-fns-tz';

// Loose type for MongoDB document access (one-time script)
interface AttendanceRecordLoose {
  _id: any;
  id: number;
  employeeId: number;
  companyId: string;
  clockIn: Date;
  clockOut?: Date | null;
  workDate?: Date | string;
  biometricStatus?: string;
  attendanceStatus?: string;
  auditMetadata?: any;
  [key: string]: any;
}

/**
 * Get today's workDate in company timezone
 */
async function getTodayWorkDate(companyId: string): Promise<Date> {
  const companySettings = await storage.getCompanySettings(companyId);
  const timezone = companySettings?.timezone || 'UTC';
  const now = new Date();
  const zonedNow = toZonedTime(now, timezone);
  const todayWorkDate = new Date(Date.UTC(
    zonedNow.getFullYear(),
    zonedNow.getMonth(),
    zonedNow.getDate(),
    0, 0, 0, 0
  ));
  return todayWorkDate;
}

/**
 * Get end of workDate (23:59:59) in company timezone
 * workDate is stored as UTC representing start of day in company timezone
 * We need to convert it to end of day in company timezone, then back to UTC
 */
function getEndOfWorkDate(workDate: Date, timezone: string): Date {
  // Convert workDate (UTC) to company timezone to get the actual date components
  const zonedDate = toZonedTime(workDate, timezone);
  
  // Create end of day (23:59:59.999) in company timezone as a Date object
  const endOfDayZoned = new Date(
    zonedDate.getFullYear(),
    zonedDate.getMonth(),
    zonedDate.getDate(),
    23, 59, 59, 999
  );
  
  // Convert back to UTC
  const endOfDayUTC = fromZonedTime(endOfDayZoned, timezone);
  
  return endOfDayUTC;
}

/**
 * Main cleanup function
 */
async function runCleanup(): Promise<void> {
  console.log('[CleanupStaleSessions] Starting cleanup of ghost active sessions...');
  
  // Connect to database
  await connectDB();
  console.log('[CleanupStaleSessions] Connected to MongoDB');
  
  const AttendanceRecordModel = mongoose.model('AttendanceRecord');
  
  // Get all companies
  const allEmployees = await storage.getEmployees();
  const companyIds = new Set<string>();
  allEmployees.forEach(emp => {
    if (emp.companyId) {
      companyIds.add(emp.companyId);
    }
  });
  
  if (companyIds.size === 0) {
    console.log('[CleanupStaleSessions] No companies found. Exiting.');
    return;
  }
  
  console.log(`[CleanupStaleSessions] Processing ${companyIds.size} company(ies)...`);
  
  let totalProcessed = 0;
  let totalClosed = 0;
  let totalSkipped = 0;
  let totalErrors = 0;
  
  // Process each company
  for (const companyId of companyIds) {
    try {
      console.log(`[CleanupStaleSessions] Processing company: ${companyId}`);
      
      // Get company timezone
      const companySettings = await storage.getCompanySettings(companyId);
      const timezone = companySettings?.timezone || 'UTC';
      
      // Get today's workDate in company timezone
      const todayWorkDate = await getTodayWorkDate(companyId);
      console.log(`[CleanupStaleSessions] Today's workDate (${timezone}): ${todayWorkDate.toISOString().split('T')[0]}`);
      
      // Find stale sessions: clockIn IS NOT NULL, clockOut IS NULL, workDate < today
      const staleSessions = await AttendanceRecordModel.find({
        companyId,
        clockIn: { $ne: null, $exists: true }, // clockIn IS NOT NULL
        $or: [
          { clockOut: null },
          { clockOut: { $exists: false } }
        ], // clockOut IS NULL
        workDate: { $lt: todayWorkDate }, // workDate < today (company timezone)
        payrollLocked: { $ne: true } // Don't touch payroll-locked records
      });
      
      console.log(`[CleanupStaleSessions] Found ${staleSessions.length} stale session(s) for company ${companyId}`);
      
      // Process each stale session
      for (const session of staleSessions) {
        totalProcessed++;
        const record = session as unknown as AttendanceRecordLoose;
        
        try {
          // Check if already closed (idempotency check)
          if (record.clockOut && record.clockOut !== null) {
            console.log(`[CleanupStaleSessions] SKIP: Record ${record.id} already has clockOut. Skipping.`);
            totalSkipped++;
            continue;
          }
          
          // Check if already auto-closed (idempotency check)
          if (record.biometricStatus === 'auto_closed' && record.attendanceStatus === 'completed') {
            console.log(`[CleanupStaleSessions] SKIP: Record ${record.id} already auto-closed. Skipping.`);
            totalSkipped++;
            continue;
          }
          
          // Get workDate
          const workDate = record.workDate ? new Date(record.workDate) : null;
          if (!workDate) {
            console.log(`[CleanupStaleSessions] SKIP: Record ${record.id} has no workDate. Skipping.`);
            totalSkipped++;
            continue;
          }
          
          // Calculate end of workDate (23:59:59) in company timezone
          const clockOutTime = getEndOfWorkDate(workDate, timezone);
          
          // Prepare update
          const updateData: any = {
            clockOut: clockOutTime,
            biometricStatus: 'auto_closed',
            attendanceStatus: 'completed',
            updatedAt: new Date()
          };
          
          // Update auditMetadata
          const existingAudit = record.auditMetadata || {};
          updateData.auditMetadata = {
            ...existingAudit,
            reason: 'auto_closed_stale_session',
            autoClosedStaleSession: {
              timestamp: new Date().toISOString(),
              originalWorkDate: workDate.toISOString().split('T')[0],
              closedAt: clockOutTime.toISOString()
            }
          };
          
          // Update the record
          await AttendanceRecordModel.updateOne(
            { id: record.id, companyId },
            { $set: updateData }
          );
          
          totalClosed++;
          console.log(
            `[CleanupStaleSessions] ✓ Auto-closed record ${record.id} ` +
            `(employeeId: ${record.employeeId}, workDate: ${workDate.toISOString().split('T')[0]}, ` +
            `clockOut: ${clockOutTime.toISOString()})`
          );
        } catch (recordError: unknown) {
          totalErrors++;
          const errorMsg = recordError instanceof Error ? recordError.message : String(recordError);
          console.error(
            `[CleanupStaleSessions] ✗ Error processing record ${record.id}: ${errorMsg}`
          );
          // Continue with next record
        }
      }
    } catch (companyError: unknown) {
      totalErrors++;
      const errorMsg = companyError instanceof Error ? companyError.message : String(companyError);
      console.error(
        `[CleanupStaleSessions] ✗ Error processing company ${companyId}: ${errorMsg}`
      );
      // Continue with next company
    }
  }
  
  // Summary
  console.log('\n[CleanupStaleSessions] ===== CLEANUP SUMMARY =====');
  console.log(`Total records processed: ${totalProcessed}`);
  console.log(`Total records closed: ${totalClosed}`);
  console.log(`Total records skipped: ${totalSkipped}`);
  console.log(`Total errors: ${totalErrors}`);
  console.log('[CleanupStaleSessions] ============================\n');
}

// ESM-safe execution check
const isDirectRun = process.argv[1]?.includes("cleanup-stale-sessions");

if (isDirectRun) {
  runCleanup()
    .then(() => {
      console.log("✓ Stale sessions cleanup completed");
      process.exit(0);
    })
    .catch((err: unknown) => {
      console.error("✗ Stale sessions cleanup failed:", err);
      process.exit(1);
    });
}

