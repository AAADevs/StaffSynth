/**
 * EMERGENCY QUOTA CLEANUP
 * 
 * PURPOSE:
 * - Immediately free up MongoDB Atlas space (currently over 512 MB limit)
 * - Delete non-critical sessions
 * - Archive old biometric_logs to VPS files  
 * - Delete archived logs from Atlas
 * - Enable TTL for auto-expiration
 * 
 * CRITICAL: Run this NOW to restore application functionality.
 * Without space, MongoDB refuses all writes including index creation.
 */

import "dotenv/config";
import fs from "fs";
import path from "path";
import zlib from "zlib";
import crypto from "crypto";
import mongoose from "mongoose";
import { connectDB } from "../db";
import { getStorageConfig } from "../storage";

const BATCH_SIZE = 5000;
const ARCHIVE_ROOT = process.env.ARCHIVE_ROOT || path.join(process.cwd(), "archives");

async function ensureDir(dir: string) {
  await fs.promises.mkdir(dir, { recursive: true });
}

async function deleteOldSessions(): Promise<{ deleted: number; freedMB: number }> {
  console.log("\n[CLEANUP] Step 1: Deleting old sessions (non-critical, auto-recreated)...");
  
  try {
    const SessionModel = mongoose.model("Session");
    
    // Delete sessions older than 7 days (they auto-recreate on login)
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 7);
    
    const result = await SessionModel.deleteMany({ 
      createdAt: { $lt: cutoff }
    });
    
    // Rough estimate: average session ~50KB
    const deletedCount = (result.deletedCount as number) || 0;
    const freedMB = Math.round((deletedCount * 50) / 1024);
    
    console.log(`  ✓ Deleted ${deletedCount} old sessions (~${freedMB} MB freed)`);
    return { deleted: deletedCount, freedMB };
  } catch (e: any) {
    console.log(`  ⚠️ Session model not available or error: ${e?.message}`);
    console.log(`     Skipping session cleanup (not critical).`);
    return { deleted: 0, freedMB: 0 };
  }
}

async function archiveAndDeleteBiometricLogs(): Promise<{ archived: number; deleted: number; freedMB: number; file?: string }> {
  console.log("\n[CLEANUP] Step 2: Archiving old biometric_logs to VPS...");
  
  const BiometricLogModel = mongoose.model("BiometricLog");
  const config = getStorageConfig();
  
  // Archive logs older than retention period (60 days)
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - config.biometricRetentionDays);
  
  console.log(`  Cutoff: ${cutoff.toISOString()}`);
  
  const count = await BiometricLogModel.countDocuments({ createdAt: { $lt: cutoff } });
  console.log(`  Found ${count} logs to archive`);
  
  if (count === 0) {
    console.log("  No old logs to archive.");
    return { archived: 0, deleted: 0, freedMB: 0 };
  }
  
  // Archive in batches
  await ensureDir(ARCHIVE_ROOT);
  const ts = new Date().toISOString().replace(/[:.]/g, "-");
  const archiveFile = path.join(ARCHIVE_ROOT, `emergency_biometric_logs_${ts}.ndjson.gz`);
  
  const ws = fs.createWriteStream(archiveFile);
  const gz = zlib.createGzip({ level: 9 });
  gz.pipe(ws);
  
  let archivedCount = 0;
  let batchStart = 0;
  let hasher = crypto.createHash("sha256");
  
  while (batchStart < count) {
    const batch = await BiometricLogModel.find({ createdAt: { $lt: cutoff } })
      .sort({ _id: 1 })
      .skip(batchStart)
      .limit(BATCH_SIZE)
      .lean();
    
    if (batch.length === 0) break;
    
    for (const doc of batch) {
      const line = JSON.stringify(doc) + "\n";
      gz.write(line);
      hasher.update(line);
      archivedCount++;
    }
    
    batchStart += BATCH_SIZE;
  }
  
  gz.end();
  
  // Wait for compression to complete
  await new Promise((res, rej) => {
    ws.on("finish", res);
    ws.on("error", rej);
  });
  
  const checksum = hasher.digest("hex");
  const stats = fs.statSync(archiveFile);
  const fileSizeMB = Math.round(stats.size / (1024 * 1024) * 100) / 100;
  
  console.log(`  ✓ Archived ${archivedCount} logs to ${path.basename(archiveFile)}`);
  console.log(`    File size: ${fileSizeMB} MB`);
  console.log(`    SHA256: ${checksum}`);
  
  // Write checksum file for verification
  const checksumFile = archiveFile + ".sha256";
  fs.writeFileSync(checksumFile, checksum + "  " + path.basename(archiveFile));
  
  // Now delete the archived logs from Atlas
  console.log(`  Deleting ${archivedCount} logs from Atlas...`);
  const delResult = await BiometricLogModel.deleteMany({ createdAt: { $lt: cutoff } });
  const deletedCount = (delResult.deletedCount as number) || 0;
  
  // Rough estimate: average biometric log ~500B = 0.5K
  const freedMB = Math.round((deletedCount * 0.5) / 1024);
  
  console.log(`  ✓ Deleted ${deletedCount} logs from Atlas (~${freedMB} MB freed)`);
  
  return { archived: archivedCount, deleted: deletedCount, freedMB, file: archiveFile };
}

async function enableTTLForFutureExpiration(): Promise<void> {
  console.log("\n[CLEANUP] Step 3: Enabling TTL auto-expiration for future logs...");
  
  const BiometricLogModel = mongoose.model("BiometricLog");
  const config = getStorageConfig();
  const ttlSeconds = config.biometricRetentionDays * 24 * 3600;
  
  try {
    // Check if index already exists
    const indexes = await BiometricLogModel.collection.getIndexes();
    const hasCreatedAtTTL = Object.values(indexes).some(idx => 
      (idx as any).expireAfterSeconds === ttlSeconds && (idx as any).key?.createdAt === 1
    );
    
    if (hasCreatedAtTTL) {
      console.log(`  ✓ TTL index already exists (auto-expires after ${config.biometricRetentionDays} days)`);
      return;
    }
    
    // Create TTL index
    await BiometricLogModel.collection.createIndex(
      { createdAt: 1 },
      { expireAfterSeconds: ttlSeconds, name: "createdAt_ttl" }
    );
    
    console.log(`  ✓ TTL index created (auto-expires after ${config.biometricRetentionDays} days)`);
  } catch (e: any) {
    console.error(`  ⚠️ Could not create TTL index: ${e?.message}`);
  }
}

async function reportStatus(): Promise<void> {
  console.log("\n[CLEANUP] Step 4: Checking current storage status...");
  
  try {
    const db = mongoose.connection.db;
    if (!db) {
      console.log("  Unable to fetch storage stats");
      return;
    }
    
    // Get database stats
    const stats = await db.stats();
    if (stats) {
      const usedMB = Math.round((stats.dataSize || 0) / (1024 * 1024) * 100) / 100;
      const indexMB = Math.round(((stats.indexSize || 0)) / (1024 * 1024) * 100) / 100;
      console.log(`  Data size: ${usedMB} MB`);
      console.log(`  Index size: ${indexMB} MB`);
      console.log(`  Total: ${usedMB + indexMB} MB`);
    }
  } catch (e) {
    // Ignore errors - this is best-effort
  }
}

async function main() {
  console.log("╔════════════════════════════════════════════════════════════╗");
  console.log("║     EMERGENCY MongoDB Atlas QUOTA CLEANUP                  ║");
  console.log("║     WARNING: This will delete old sessions and logs!       ║");
  console.log("╚════════════════════════════════════════════════════════════╝");
  
  const startTime = Date.now();
  
  try {
    await connectDB();
    console.log("✓ Connected to MongoDB");
    
    let totalFreedMB = 0;
    const report = { sessions: 0, biometric: 0 };
    
    // Run cleanup steps
    const sessionsResult = await deleteOldSessions();
    totalFreedMB += sessionsResult.freedMB;
    report.sessions = sessionsResult.deleted;
    
    const bioResult = await archiveAndDeleteBiometricLogs();
    totalFreedMB += bioResult.freedMB;
    report.biometric = bioResult.deleted;
    
    await enableTTLForFutureExpiration();
    await reportStatus();
    
    const duration = Math.round((Date.now() - startTime) / 1000);
    
    console.log("\n" + "═".repeat(62));
    console.log("CLEANUP SUMMARY");
    console.log("═".repeat(62));
    console.log(`  Sessions deleted: ${report.sessions}`);
    console.log(`  Biometric logs deleted: ${report.biometric}`);
    console.log(`  Total space freed: ~${totalFreedMB} MB`);
    console.log(`  Duration: ${duration} seconds`);
    
    if (bioResult.file) {
      console.log(`  Backup location: ${bioResult.file}`);
    }
    
    console.log("\n✅ CLEANUP COMPLETE");
    console.log("   The application should now function. Start the server with: npm run dev");
    
  } catch (e: any) {
    console.error("\n❌ CLEANUP FAILED");
    console.error(`   Error: ${e?.message}`);
    process.exit(1);
  } finally {
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.close();
    }
  }
}

if (import.meta.url.endsWith(process.argv[1]) || process.argv[1]?.includes("emergency-cleanup")) {
  main().catch(e => {
    console.error("Fatal:", e?.message || e);
    process.exit(1);
  });
}
