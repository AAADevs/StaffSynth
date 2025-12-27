/**
 * One-time maintenance script to clean duplicate attendance records
 * 
 * This script:
 * - Groups attendance by companyId, employeeId, workDate
 * - Keeps ONE record per group using priority rules
 * - Deletes all duplicate records with detailed logging
 * 
 * IMPORTANT: This is a MANUAL script - it does NOT run automatically.
 * Execute with: npx tsx server/scripts/cleanup-duplicate-attendance.ts
 * 
 * DO NOT modify attendance logic - ONLY clean existing data.
 */

import "dotenv/config";
import mongoose from "mongoose";
import { storage } from "../storage";

// Loose type for one-time maintenance script (no strict domain types)
interface AttendanceRecordLoose {
  id: any;
  _id?: any;
  employeeId: any;
  companyId: any;
  workDate: any;
  clockIn?: any;
  clockOut?: any;
  source?: any;
  attendanceStatus?: any;
  createdAt?: any;
  updatedAt?: any;
}

interface GroupKey {
  companyId: string;
  employeeId: number;
  workDate: string; // ISO date string for grouping
}

interface DeletionLog {
  recordId: number;
  employeeId: number;
  workDate: string;
  reason: string;
}

/**
 * Normalize workDate to ISO date string for consistent grouping
 */
function normalizeWorkDate(workDate: Date | null | undefined): string | null {
  if (!workDate) return null;
  const date = new Date(workDate);
  return date.toISOString().split('T')[0]; // YYYY-MM-DD format
}

/**
 * Determine which record to keep based on priority rules:
 * 1. Has clockIn or clockOut → keep
 * 2. source === "biometric" → keep
 * 3. most recently updated → keep
 */
function selectRecordToKeep(records: AttendanceRecordLoose[]): AttendanceRecordLoose {
  if (records.length === 1) {
    return records[0];
  }

  let filteredRecords: AttendanceRecordLoose[] = records;

  // Priority 1: Has clockIn or clockOut
  const withTimeData = filteredRecords.filter((r: AttendanceRecordLoose) => r.clockIn || r.clockOut);
  if (withTimeData.length > 0) {
    if (withTimeData.length === 1) {
      return withTimeData[0];
    }
    // Multiple records with time data, continue to next priority
    filteredRecords = withTimeData;
  }

  // Priority 2: source === "biometric"
  const biometric = filteredRecords.filter((r: AttendanceRecordLoose) => r.source === "biometric");
  if (biometric.length > 0) {
    if (biometric.length === 1) {
      return biometric[0];
    }
    // Multiple biometric records, continue to next priority
    filteredRecords = biometric;
  }

  // Priority 3: most recently updated
  // Sort by updatedAt descending (most recent first)
  const sorted = [...filteredRecords].sort((a: AttendanceRecordLoose, b: AttendanceRecordLoose) => {
    const aUpdated = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
    const bUpdated = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
    return bUpdated - aUpdated;
  });

  return sorted[0];
}

/**
 * Generate reason for deletion based on why the kept record was chosen
 */
function generateDeletionReason(
  deletedRecord: AttendanceRecordLoose,
  keptRecord: AttendanceRecordLoose
): string {
  // Check if kept record has time data but deleted doesn't
  const keptHasTime = keptRecord.clockIn || keptRecord.clockOut;
  const deletedHasTime = deletedRecord.clockIn || deletedRecord.clockOut;
  if (keptHasTime && !deletedHasTime) {
    return "Kept record has clockIn/clockOut data, deleted record does not";
  }

  // Check if kept record is biometric but deleted is not
  if (keptRecord.source === "biometric" && deletedRecord.source !== "biometric") {
    return `Kept record is biometric (source: ${keptRecord.source}), deleted record is ${deletedRecord.source || "unknown"}`;
  }

  // Check if kept record is more recently updated
  const keptUpdated = keptRecord.updatedAt ? new Date(keptRecord.updatedAt).getTime() : 0;
  const deletedUpdated = deletedRecord.updatedAt ? new Date(deletedRecord.updatedAt).getTime() : 0;
  if (keptUpdated > deletedUpdated) {
    const keptDateStr = keptRecord.updatedAt ? new Date(keptRecord.updatedAt).toISOString() : "unknown";
    const deletedDateStr = deletedRecord.updatedAt ? new Date(deletedRecord.updatedAt).toISOString() : "unknown";
    return `Kept record is more recently updated (${keptDateStr} vs ${deletedDateStr})`;
  }

  return "Kept record selected by priority rules (time data > biometric > most recent)";
}

async function runCleanup() {
  console.log("=".repeat(80));
  console.log("ATTENDANCE DUPLICATE CLEANUP SCRIPT");
  console.log("=".repeat(80));
  console.log("");
  console.log("⚠️  WARNING: This script will DELETE duplicate attendance records!");
  console.log("⚠️  Make sure you have a database backup before proceeding.");
  console.log("");

  try {
    // Connect to database
    const mongoUri = process.env.MONGODB_URI || process.env.DATABASE_URL;
    if (!mongoUri) {
      throw new Error("MONGODB_URI must be set in environment variables");
    }

    console.log("Connecting to MongoDB...");
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close();
    }

    await mongoose.connect(mongoUri, {
      serverSelectionTimeoutMS: 30000,
      socketTimeoutMS: 45000,
      maxPoolSize: 10,
      minPoolSize: 1,
    });

    const dbName = mongoose.connection.db?.databaseName || "unknown";
    console.log(`✓ Connected to database: ${dbName}`);
    console.log("");

    // Get all attendance records
    // Note: We need to access the model directly to get updatedAt field
    console.log("Fetching all attendance records...");
    const db = mongoose.connection.db;
    if (!db) {
      throw new Error("Database connection not established");
    }
    
    // Access collection directly to get all fields including updatedAt
    const collection = db.collection('attendancerecords');
    const allRecordsRaw: unknown[] = await collection.find({}).toArray();
    const allRecords: AttendanceRecordLoose[] = allRecordsRaw.map((r: unknown) => {
      const record = r as Record<string, unknown>;
      return {
        id: record.id,
        _id: record._id,
        employeeId: record.employeeId,
        companyId: record.companyId,
        clockIn: record.clockIn,
        clockOut: record.clockOut,
        workDate: record.workDate,
        source: record.source,
        attendanceStatus: record.attendanceStatus,
        updatedAt: record.updatedAt || record.createdAt, // Fallback to createdAt if updatedAt missing
        createdAt: record.createdAt,
      };
    });
    console.log(`✓ Found ${allRecords.length} total attendance records`);
    console.log("");

    // Group records by companyId, employeeId, workDate
    console.log("Grouping records by companyId, employeeId, workDate...");
    const groups = new Map<string, AttendanceRecordLoose[]>();

    for (const record of allRecords) {
      const workDate = normalizeWorkDate(record.workDate);
      if (!workDate) {
        console.warn(`⚠️  Skipping record ${record.id} - missing workDate`);
        continue;
      }

      const key: GroupKey = {
        companyId: String(record.companyId || "unknown"),
        employeeId: Number(record.employeeId),
        workDate: workDate,
      };

      const groupKey = `${key.companyId}|${key.employeeId}|${key.workDate}`;
      
      if (!groups.has(groupKey)) {
        groups.set(groupKey, []);
      }
      const groupRecords = groups.get(groupKey);
      if (groupRecords) {
        groupRecords.push(record);
      }
    }

    console.log(`✓ Grouped into ${groups.size} unique groups`);
    console.log("");

    // Find groups with duplicates
    const duplicateGroups: Array<{ key: string; records: AttendanceRecordLoose[] }> = [];
    for (const [key, records] of groups.entries()) {
      if (records.length > 1) {
        duplicateGroups.push({ key, records });
      }
    }

    console.log(`Found ${duplicateGroups.length} groups with duplicates`);
    console.log("");

    if (duplicateGroups.length === 0) {
      console.log("✓ No duplicates found. Database is clean!");
      await mongoose.connection.close();
      return;
    }

    // Process each duplicate group
    const deletionLogs: DeletionLog[] = [];
    let totalDeleted = 0;

    console.log("Processing duplicate groups...");
    console.log("");

    for (const { key, records } of duplicateGroups) {
      const [companyId, employeeId, workDate] = key.split("|");
      
      console.log(`Processing group: companyId=${companyId}, employeeId=${employeeId}, workDate=${workDate}`);
      console.log(`  Found ${records.length} duplicate records: ${records.map((r: AttendanceRecordLoose) => String(r.id)).join(", ")}`);

      // Select record to keep
      const keptRecord = selectRecordToKeep(records);
      console.log(`  ✓ Keeping record ${keptRecord.id}`);

      // Delete all other records
      for (const record of records) {
        if (record.id === keptRecord.id) {
          continue; // Skip the record we're keeping
        }

        const reason = generateDeletionReason(record, keptRecord);
        
        try {
          await storage.deleteAttendanceRecord(Number(record.id));
          deletionLogs.push({
            recordId: Number(record.id),
            employeeId: parseInt(employeeId, 10),
            workDate: workDate,
            reason: reason,
          });
          totalDeleted++;
          console.log(`  ✗ Deleted record ${record.id}: ${reason}`);
        } catch (error: unknown) {
          const errorMessage = error instanceof Error ? error.message : String(error);
          console.error(`  ❌ Failed to delete record ${record.id}: ${errorMessage}`);
        }
      }
      console.log("");
    }

    // Summary
    console.log("=".repeat(80));
    console.log("CLEANUP SUMMARY");
    console.log("=".repeat(80));
    console.log(`Total records processed: ${allRecords.length}`);
    console.log(`Groups with duplicates: ${duplicateGroups.length}`);
    console.log(`Records deleted: ${totalDeleted}`);
    console.log("");

    if (deletionLogs.length > 0) {
      console.log("DELETION LOG:");
      console.log("-".repeat(80));
      for (const log of deletionLogs) {
        console.log(`Record ID: ${log.recordId}`);
        console.log(`  Employee ID: ${log.employeeId}`);
        console.log(`  Work Date: ${log.workDate}`);
        console.log(`  Reason: ${log.reason}`);
        console.log("");
      }
    }

    console.log("✓ Cleanup completed successfully!");
    console.log("");

  } catch (error: unknown) {
    console.error("❌ Error during cleanup:", error);
    throw error;
  } finally {
    // Close database connection
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close();
      console.log("✓ Database connection closed");
    }
  }
}

// ESM-safe execution
const isDirectRun = process.argv[1]?.includes("cleanup-duplicate-attendance");

if (isDirectRun) {
  runCleanup()
    .then(() => {
      console.log("✓ Attendance cleanup completed");
      process.exit(0);
    })
    .catch((err: unknown) => {
      console.error("✗ Attendance cleanup failed:", err);
      process.exit(1);
    });
}

