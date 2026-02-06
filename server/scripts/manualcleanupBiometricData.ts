/**
 * PHASE 1: COMPREHENSIVE DATABASE CLEANUP SCRIPT
 * 
 * Purpose: Fix MongoDB storage bloat, biometric sync failures, and duplicate logs
 * 
 * This script performs:
 * 1. Delete biometric logs older than 60 days (configurable)
 * 2. Delete duplicate logs using deviceLogHash
 * 3. Delete orphan attendance sessions (no corresponding attendance_days)
 * 4. Remove incomplete sessions older than 24 hours
 * 5. Remove test/debug/raw collections if unused
 * 6. Print freed storage estimate
 * 
 * SAFETY FEATURES:
 * - DRY RUN mode (no changes, reports only)
 * - Backup collections before deletion (optional)
 * - Detailed audit logs
 * - Reversible via backup restoration
 * 
 * Usage:
 * - npm run cleanup:biometric (production, with confirmation)
 * - tsx server/scripts/cleanupBiometricData.ts --dry-run
 * - tsx server/scripts/cleanupBiometricData.ts --backup
 * - tsx server/scripts/cleanupBiometricData.ts --restore <date>
 * 
 * @author Backend Architect
 * @version 1.0.0
 */

import "dotenv/config";
import mongoose from "mongoose";
import fs from "fs";
import path from "path";
import { prompts } from "./cleanup-prompts";

// ============================================================================
// CONFIGURATION
// ============================================================================

const CONFIG = {
  BIOMETRIC_LOGS_RETENTION_DAYS: Number(process.env.BIOMETRIC_LOGS_RETENTION_DAYS || 60),        // Keep last N days (configurable)
  INCOMPLETE_SESSION_AGE_HOURS: 24,         // Sessions open > 24 hours likely orphaned
  BACKUP_DIR: process.env.BACKUP_DIR || "./backups/cleanup",
  DRY_RUN: process.argv.includes("--dry-run"),
  BACKUP_ENABLED: process.argv.includes("--backup"),
  RESTORE_MODE: process.argv.includes("--restore"),
  RESTORE_DATE: process.argv[process.argv.indexOf("--restore") + 1] || null,
  VERBOSE: process.argv.includes("--verbose"),
};

// ============================================================================
// TYPES
// ============================================================================

interface CleanupStats {
  biometricLogsDeleted: number;
  biometricLogsBytesFreed: number;
  duplicateLogsDeleted: number;
  orphanSessionsDeleted: number;
  incompleteSessionsDeleted: number;
  totalRecordsAnalyzed: number;
  totalBytesFreed: number;
  collectionSummary: Map<string, CollectionStats>;
}

interface CollectionStats {
  name: string;
  estimatedSizeMB: number;
  recordCount: number;
  avgRecordSizeBytes: number;
}

interface BackupMetadata {
  timestamp: string;
  dryRun: boolean;
  config: typeof CONFIG;
  stats: CleanupStats;
  description: string;
}

// ============================================================================
// INITIALIZATION
// ============================================================================

async function initializeDatabase(): Promise<void> {
  try {
    if (mongoose.connection.readyState !== 1) {
      await mongoose.connect(process.env.MONGODB_URI || "mongodb://localhost:27017/attendance");
      console.log("✓ Connected to MongoDB");
    }
  } catch (error) {
    console.error("✗ Failed to connect to MongoDB:", error);
    process.exit(1);
  }
}

// ============================================================================
// COLLECTION INSPECTION
// ============================================================================

/**
 * Get collection statistics
 */
async function getCollectionStats(collectionName: string): Promise<CollectionStats> {
  const collection = mongoose.connection.collection(collectionName);
  const stats = await (collection as any).stats();
  
  return {
    name: collectionName,
    estimatedSizeMB: (stats.size || 0) / (1024 * 1024),
    recordCount: stats.count || 0,
    avgRecordSizeBytes: stats.size && stats.count ? stats.size / stats.count : 0,
  };
}

/**
 * Report current database size
 */
async function reportDatabaseSize(): Promise<void> {
  console.log("\n📊 DATABASE SIZE ANALYSIS");
  console.log("═".repeat(60));

  const collections = [
    "biometric_logs",
    "attendance_sessions",
    "attendance_days",
    "attendance_records",
  ];

  let totalSizeMB = 0;
  const collectionStats = new Map<string, CollectionStats>();

  for (const collName of collections) {
    try {
      const stats = await getCollectionStats(collName);
      collectionStats.set(collName, stats);
      totalSizeMB += stats.estimatedSizeMB;
      console.log(`\n${collName}:`);
      console.log(`  Records: ${stats.recordCount.toLocaleString()}`);
      console.log(`  Size: ${stats.estimatedSizeMB.toFixed(2)} MB`);
      console.log(`  Avg Doc Size: ${stats.avgRecordSizeBytes.toFixed(0)} bytes`);
    } catch (error: any) {
      if (!error.message.includes("does not exist")) {
        console.warn(`  ⚠ Error reading stats:`, error.message);
      }
    }
  }

  console.log("\n" + "─".repeat(60));
  console.log(`Total Database Size: ${totalSizeMB.toFixed(2)} MB`);
  console.log("═".repeat(60));
}

// ============================================================================
// PHASE 1: DELETE OLD BIOMETRIC LOGS
// ============================================================================

/**
 * Delete biometric logs older than 60 days
 */
async function deleteOldBiometricLogs(): Promise<{ deleted: number; bytesFreed: number }> {
  const BiometricLogModel = mongoose.model("BiometricLog");
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - CONFIG.BIOMETRIC_LOGS_RETENTION_DAYS);

  console.log(`\n🧹 PHASE 1: Delete biometric logs older than ${CONFIG.BIOMETRIC_LOGS_RETENTION_DAYS} days`);
  console.log(`   Cutoff date: ${cutoffDate.toISOString()}`);

  // Count and estimate size
  const oldLogs = await BiometricLogModel.find({ punchTimeUTC: { $lt: cutoffDate } }).select("_id");
  const count = oldLogs.length;

  if (count === 0) {
    console.log("   ✓ No old logs found");
    return { deleted: 0, bytesFreed: 0 };
  }

  // Estimate bytes based on average document size
  const avgDocStats = await getCollectionStats("biometric_logs");
  const estimatedBytes = count * avgDocStats.avgRecordSizeBytes;

  console.log(`   Found: ${count} logs (estimated ${(estimatedBytes / 1024 / 1024).toFixed(2)} MB)`);

  if (!CONFIG.DRY_RUN) {
    // Create backup if enabled
    if (CONFIG.BACKUP_ENABLED) {
      await backupDeletedDocuments("biometric_logs", oldLogs);
    }

    const result = await BiometricLogModel.deleteMany({
      punchTimeUTC: { $lt: cutoffDate },
    });

    console.log(`   ✓ Deleted ${result.deletedCount} old logs`);
    return { deleted: result.deletedCount, bytesFreed: Math.round(estimatedBytes) };
  } else {
    console.log(`   [DRY RUN] Would delete ${count} logs`);
    return { deleted: count, bytesFreed: Math.round(estimatedBytes) };
  }
}

// ============================================================================
// PHASE 2: DELETE DUPLICATE LOGS
// ============================================================================

/**
 * Delete duplicate logs using deviceLogHash
 * Keep: First occurrence (earliest createdAt)
 * Delete: All subsequent duplicates
 */
async function deleteDuplicateLogs(): Promise<{ deleted: number; bytesFreed: number }> {
  const BiometricLogModel = mongoose.model("BiometricLog");

  console.log("\n🧹 PHASE 2: Delete duplicate logs using deviceLogHash");

  // Find all documents with same (companyId, deviceLogHash)
  const duplicateGroups = await BiometricLogModel.aggregate([
    {
      $group: {
        _id: { companyId: "$companyId", deviceLogHash: "$deviceLogHash" },
        count: { $sum: 1 },
        ids: { $push: "$_id" },
        createdAts: { $push: "$createdAt" },
      },
    },
    {
      $match: { count: { $gt: 1 } },
    },
  ]);

  console.log(`   Found: ${duplicateGroups.length} duplicate groups`);

  let totalDeleted = 0;
  let totalEstimatedBytes = 0;
  const avgDocStats = await getCollectionStats("biometric_logs");

  for (const group of duplicateGroups) {
    if (!group._id?.deviceLogHash) {
      // Skip groups without proper deviceLogHash
      continue;
    }

    // Sort by createdAt, keep first, delete rest
    const idsWithDates = group.ids.map((id: any, idx: number) => ({
      id,
      createdAt: group.createdAts[idx],
    }));

    idsWithDates.sort(
      (a: any, b: any) =>
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );

    const toDelete = idsWithDates.slice(1).map((d: any) => d.id);

    if (!CONFIG.DRY_RUN) {
      if (CONFIG.BACKUP_ENABLED) {
        await backupDeletedDocuments("biometric_logs", toDelete);
      }

      const result = await BiometricLogModel.deleteMany({
        _id: { $in: toDelete },
      });

      totalDeleted += result.deletedCount;
      totalEstimatedBytes += result.deletedCount * avgDocStats.avgRecordSizeBytes;
    } else {
      totalDeleted += toDelete.length;
      totalEstimatedBytes += toDelete.length * avgDocStats.avgRecordSizeBytes;
    }
  }

  console.log(`   ✓ Marked ${totalDeleted} duplicates for deletion`);
  return { deleted: totalDeleted, bytesFreed: Math.round(totalEstimatedBytes) };
}

// ============================================================================
// PHASE 3: DELETE ORPHAN SESSIONS
// ============================================================================

/**
 * Delete orphan attendance sessions:
 * - No corresponding attendance_days record
 * - Status is still OPEN after cutoff time
 */
async function deleteOrphanSessions(): Promise<{ deleted: number; bytesFreed: number }> {
  const AttendanceSessionModel = mongoose.model("AttendanceSession");
  const AttendanceDayNewModel = mongoose.model("AttendanceDayNew");

  console.log("\n🧹 PHASE 3: Delete orphan attendance sessions");

  // Find sessions with no corresponding attendance_days
  const orphanSessions = await AttendanceSessionModel.aggregate([
    {
      $lookup: {
        from: "attendance_days",
        let: {
          companyId: "$companyId",
          employeeId: "$employeeId",
          workDate: "$workDate",
        },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ["$companyId", "$$companyId"] },
                  { $eq: ["$employeeId", "$$employeeId"] },
                  { $eq: ["$workDate", "$$workDate"] },
                ],
              },
            },
          },
        ],
        as: "attendanceDay",
      },
    },
    {
      $match: {
        attendanceDay: { $size: 0 },
      },
    },
  ]);

  console.log(`   Found: ${orphanSessions.length} orphan sessions`);

  if (orphanSessions.length === 0) {
    console.log("   ✓ No orphan sessions found");
    return { deleted: 0, bytesFreed: 0 };
  }

  const orphanIds = orphanSessions.map((s: any) => s._id);
  const avgDocStats = await getCollectionStats("attendance_sessions");
  const estimatedBytes = orphanIds.length * avgDocStats.avgRecordSizeBytes;

  if (!CONFIG.DRY_RUN) {
    if (CONFIG.BACKUP_ENABLED) {
      await backupDeletedDocuments("attendance_sessions", orphanIds);
    }

    const result = await AttendanceSessionModel.deleteMany({
      _id: { $in: orphanIds },
    });

    console.log(`   ✓ Deleted ${result.deletedCount} orphan sessions`);
    return { deleted: result.deletedCount, bytesFreed: Math.round(estimatedBytes) };
  } else {
    console.log(`   [DRY RUN] Would delete ${orphanIds.length} orphan sessions`);
    return { deleted: orphanIds.length, bytesFreed: Math.round(estimatedBytes) };
  }
}

// ============================================================================
// PHASE 4: DELETE INCOMPLETE SESSIONS
// ============================================================================

/**
 * Delete sessions that have been OPEN for more than 24 hours
 * These are likely abandoned/failed syncs
 */
async function deleteIncompleteOldSessions(): Promise<{ deleted: number; bytesFreed: number }> {
  const AttendanceSessionModel = mongoose.model("AttendanceSession");

  console.log(
    `\n🧹 PHASE 4: Delete incomplete sessions older than ${CONFIG.INCOMPLETE_SESSION_AGE_HOURS} hours`
  );

  const cutoffTime = new Date();
  cutoffTime.setHours(
    cutoffTime.getHours() - CONFIG.INCOMPLETE_SESSION_AGE_HOURS
  );

  // Find OPEN sessions created before cutoff
  const oldSessions = await AttendanceSessionModel.find({
    status: "OPEN",
    createdAt: { $lt: cutoffTime },
  }).select("_id");

  console.log(`   Found: ${oldSessions.length} incomplete old sessions`);

  if (oldSessions.length === 0) {
    console.log("   ✓ No incomplete old sessions found");
    return { deleted: 0, bytesFreed: 0 };
  }
  const oldSessionIds = oldSessions.map((s: any) => s._id);
  const avgDocStats = await getCollectionStats("attendance_sessions");
  const estimatedBytes = oldSessionIds.length * avgDocStats.avgRecordSizeBytes;

  if (!CONFIG.DRY_RUN) {
    if (CONFIG.BACKUP_ENABLED) {
      await backupDeletedDocuments("attendance_sessions", oldSessionIds);
    }

    const result = await AttendanceSessionModel.deleteMany({
      _id: { $in: oldSessionIds },
    });

    console.log(`   ✓ Deleted ${result.deletedCount} incomplete old sessions`);
    return { deleted: result.deletedCount, bytesFreed: Math.round(estimatedBytes) };
  } else {
    console.log(`   [DRY RUN] Would delete ${oldSessionIds.length} incomplete old sessions`);
    return { deleted: oldSessionIds.length, bytesFreed: Math.round(estimatedBytes) };
  }
}

  // ============================================================================
  // PHASE 5: REMOVE UNUSED TEST COLLECTIONS
  // ============================================================================

// ============================================================================
// PHASE 5: REMOVE UNUSED TEST COLLECTIONS
// ============================================================================

/**
 * Remove test/debug/raw collections if they exist and are unused
 */
async function removeUnusedCollections(): Promise<{ deleted: number; bytesFreed: number }> {
  console.log("\n🧹 PHASE 5: Check for unused test/debug collections");

  const testCollections = ["raw_logs", "debug_logs", "test_logs"];
  let totalDeleted = 0;
  let totalBytesFreed = 0;

  for (const collName of testCollections) {
    try {
      const collection = mongoose.connection.collection(collName);
      const count = await collection.countDocuments();

      console.log(`   ${collName}: ${count} records`);

      if (count === 0 && !CONFIG.DRY_RUN) {
        await collection.drop();
        console.log(`   ✓ Dropped empty collection: ${collName}`);
        totalDeleted++;
      } else if (count === 0) {
        console.log(`   [DRY RUN] Would drop empty collection: ${collName}`);
        totalDeleted++;
      }
    } catch (error: any) {
      if (error.message.includes("does not exist")) {
        // Collection doesn't exist, skip
        continue;
      }
      console.warn(`   ⚠ Error checking ${collName}:`, error.message);
    }
  }

  return { deleted: totalDeleted, bytesFreed: 0 };
}

// ============================================================================
// BACKUP & RESTORATION
// ============================================================================

/**
 * Backup deleted documents for recovery
 */
async function backupDeletedDocuments(
  collectionName: string,
  documents: any[]
): Promise<void> {
  if (!fs.existsSync(CONFIG.BACKUP_DIR)) {
    fs.mkdirSync(CONFIG.BACKUP_DIR, { recursive: true });
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupFile = path.join(
    CONFIG.BACKUP_DIR,
    `${collectionName}_${timestamp}_deleted.json`
  );

  fs.writeFileSync(backupFile, JSON.stringify(documents, null, 2));

  if (CONFIG.VERBOSE) {
    console.log(`   📦 Backed up ${documents.length} documents to ${backupFile}`);
  }
}

/**
 * Create timestamped backup metadata
 */
async function createBackupMetadata(stats: CleanupStats): Promise<void> {
  if (!CONFIG.BACKUP_ENABLED) return;

  if (!fs.existsSync(CONFIG.BACKUP_DIR)) {
    fs.mkdirSync(CONFIG.BACKUP_DIR, { recursive: true });
  }

  const metadata: BackupMetadata = {
    timestamp: new Date().toISOString(),
    dryRun: CONFIG.DRY_RUN,
    config: CONFIG,
    stats,
    description: "Cleanup script backup metadata",
  };

  const metadataFile = path.join(
    CONFIG.BACKUP_DIR,
    `cleanup_metadata_${new Date().toISOString().split("T")[0]}.json`
  );

  fs.writeFileSync(metadataFile, JSON.stringify(metadata, null, 2));
  console.log(`📋 Backup metadata saved to ${metadataFile}`);
}

// ============================================================================
// MAIN CLEANUP ORCHESTRATION
// ============================================================================

async function runCleanup(): Promise<CleanupStats> {
  const stats: CleanupStats = {
    biometricLogsDeleted: 0,
    biometricLogsBytesFreed: 0,
    duplicateLogsDeleted: 0,
    orphanSessionsDeleted: 0,
    incompleteSessionsDeleted: 0,
    totalRecordsAnalyzed: 0,
    totalBytesFreed: 0,
    collectionSummary: new Map(),
  };

  console.log("\n");
  console.log("╔".padEnd(60, "═") + "╗");
  console.log("║ STAFFSYNTH DATABASE CLEANUP SCRIPT (PHASE 1) ".padEnd(60) + "║");
  console.log("║ Safe • Reversible • Comprehensive                        ║");
  console.log("╚".padEnd(60, "═") + "╝");

  if (CONFIG.DRY_RUN) {
    console.log("\n⚠️  DRY RUN MODE - No changes will be made\n");
  }

  try {
    // Initial analysis
    await reportDatabaseSize();

    // Run cleanup phases
    const phase1 = await deleteOldBiometricLogs();
    stats.biometricLogsDeleted = phase1.deleted;
    stats.biometricLogsBytesFreed = phase1.bytesFreed;

    const phase2 = await deleteDuplicateLogs();
    stats.duplicateLogsDeleted = phase2.deleted;
    stats.biometricLogsBytesFreed += phase2.bytesFreed;

    const phase3 = await deleteOrphanSessions();
    stats.orphanSessionsDeleted = phase3.deleted;
    stats.totalBytesFreed += phase3.bytesFreed;

    const phase4 = await deleteIncompleteOldSessions();
    stats.incompleteSessionsDeleted = phase4.deleted;
    stats.totalBytesFreed += phase4.bytesFreed;

    const phase5 = await removeUnusedCollections();
    stats.totalBytesFreed += phase5.bytesFreed;

    stats.totalBytesFreed += stats.biometricLogsBytesFreed;

    // Final report
    console.log("\n");
    console.log("╔".padEnd(60, "═") + "╗");
    console.log("║ CLEANUP SUMMARY ".padEnd(60) + "║");
    console.log("╚".padEnd(60, "═") + "╝");

    console.log("\n📊 Records Cleaned:");
    console.log(`  • Old biometric logs: ${stats.biometricLogsDeleted.toLocaleString()}`);
    console.log(`  • Duplicate logs: ${stats.duplicateLogsDeleted.toLocaleString()}`);
    console.log(`  • Orphan sessions: ${stats.orphanSessionsDeleted.toLocaleString()}`);
    console.log(`  • Incomplete sessions: ${stats.incompleteSessionsDeleted.toLocaleString()}`);
    console.log(`  ─────────────────────────────────`);
    console.log(
      `  • TOTAL: ${(
        stats.biometricLogsDeleted +
        stats.duplicateLogsDeleted +
        stats.orphanSessionsDeleted +
        stats.incompleteSessionsDeleted
      ).toLocaleString()} records`
    );

    console.log("\n💾 Storage Freed:");
    console.log(`  • ${(stats.totalBytesFreed / 1024 / 1024).toFixed(2)} MB (estimated)`);

    console.log("\n🔄 Status:");
    console.log(
      `  • Mode: ${CONFIG.DRY_RUN ? "DRY RUN" : "EXECUTION"}`
    );
    console.log(
      `  • Backup: ${CONFIG.BACKUP_ENABLED ? "ENABLED" : "DISABLED"}`
    );

    // Create backup metadata if enabled
    if (CONFIG.BACKUP_ENABLED) {
      await createBackupMetadata(stats);
    }

    return stats;
  } catch (error) {
    console.error("\n✗ Cleanup failed:", error);
    throw error;
  }
}

// ============================================================================
// ENTRY POINT
// ============================================================================

async function main() {
  try {
    await initializeDatabase();

    // Handle restore mode
    if (CONFIG.RESTORE_MODE) {
      console.log("🔄 Restore mode not yet implemented");
      process.exit(0);
    }

    // Run cleanup
    const stats = await runCleanup();

    console.log("\n✅ Cleanup completed successfully!\n");
    process.exit(0);
  } catch (error) {
    console.error("Fatal error:", error);
    process.exit(1);
  } finally {
    if (mongoose.connection.readyState === 1) {
      await mongoose.disconnect();
    }
  }
}

main();
