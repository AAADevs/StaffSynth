/**
 * Migration script to backfill workDate for existing attendance records
 * 
 * This script derives workDate from clockIn using company timezone for all records
 * that don't have workDate set. workDate = date(clockIn in company timezone)
 * 
 * Run this script once after deploying the canonical workDate feature.
 * 
 * Usage (from server directory):
 *   npx ts-node migrations/backfill-work-date.ts [companyId]
 * 
 * If companyId is provided, only records for that company will be updated.
 */

import { connectDB } from "../db";
import { storage } from "../storage";

async function backfillWorkDate(companyId?: string) {
  console.log("[Migration] Starting workDate backfill...");
  if (companyId) {
    console.log(`[Migration] Company filter: ${companyId}`);
  }

  try {
    // Connect to database
    await connectDB();
    console.log("[Migration] Connected to database");

    // Run backfill
    const result = await storage.backfillWorkDate(companyId);

    console.log(`[Migration] Backfill completed!`);
    console.log(`[Migration]   Updated: ${result.updated}`);
    console.log(`[Migration]   Skipped: ${result.skipped}`);
    console.log(`[Migration]   Errors: ${result.errors}`);
  } catch (error: any) {
    console.error("[Migration] Fatal error:", error);
    throw error;
  }
}

// Run migration if called directly
if (require.main === module) {
  const companyId = process.argv[2]; // Optional companyId argument
  
  backfillWorkDate(companyId)
    .then(() => {
      console.log("[Migration] Migration completed successfully");
      process.exit(0);
    })
    .catch((error) => {
      console.error("[Migration] Migration failed:", error);
      process.exit(1);
    });
}

export { backfillWorkDate };

