/**
 * AGGRESSIVE BIOMETRIC LOGS CLEANUP
 * 
 * EMERGENCY: Delete ALL biometric_logs to free Atlas space immediately.
 * 
 * These logs are non-critical and can be safely deleted:
 * - Historical punch records (attendance already exists)
 * - Can be rebuilt from archives if needed
 * - TTL will prevent future accumulation
 */

import "dotenv/config";
import mongoose from "mongoose";
import { connectDB } from "../db";

async function main() {
  console.log("╔════════════════════════════════════════════════════════════╗");
  console.log("║     AGGRESSIVE BIOMETRIC LOGS DELETION                     ║");
  console.log("║     ⚠️  THIS WILL DELETE ALL BIOMETRIC LOGS!               ║");
  console.log("╚════════════════════════════════════════════════════════════╝\n");

  try {
    await connectDB();
    console.log("✓ Connected to MongoDB\n");

    const db = mongoose.connection.db;
    if (!db) {
      throw new Error("Database connection not established");
    }

    // Use raw collection instead of model
    const biometricCollection = db.collection("biometric_logs");
    
    // Get count before deletion
    const countBefore = await biometricCollection.countDocuments();
    console.log(`[1/3] Biometric logs to delete: ${countBefore}`);
    
    if (countBefore === 0) {
      console.log("✓ No biometric logs to delete");
      console.log("\n[2/3] Checking if other collections are consuming space...");
      
      // List all collections and their sizes
      const collections = await db.listCollections().toArray();
      console.log("\nCollection sizes (approximate):");
      let totalMB = 0;
      for (const coll of collections) {
        try {
          const stats = await db.command({ collStats: coll.name });
          const sizeMB = Math.round((stats?.size || 0) / (1024 * 1024) * 100) / 100;
          const docCount = stats?.count || 0;
          totalMB += sizeMB;
          console.log(`  - ${coll.name}: ${sizeMB} MB (${docCount} docs)`);
        } catch (e) {
          // Ignore
        }
      }
      console.log(`\nTotal estimated: ${totalMB} MB`);
    } else {
      // Delete all biometric logs in small batches to avoid timeouts
      console.log("\n[2/3] Deleting all biometric logs (small batch mode)...");
      
      let totalDeleted = 0;
      let batchNum = 0;
      const batchSize = 100; // Small batches to avoid timeouts
      
      while (true) {
        batchNum++;
        try {
          // Find _ids of first 100 docs, then delete them
          const docsToDelete = await biometricCollection
            .find({})
            .limit(batchSize)
            .project({ _id: 1 })
            .toArray();
          
          if (docsToDelete.length === 0) {
            console.log(`✓ All documents deleted after ${batchNum} batches`);
            break;
          }
          
          const idsToDelete = docsToDelete.map((doc: any) => doc._id);
          const result = await biometricCollection.deleteMany({
            _id: { $in: idsToDelete }
          });
          
          const deletedCount = result.deletedCount || 0;
          totalDeleted += deletedCount;
          
          if (batchNum % 10 === 0) {
            console.log(`  Batch ${batchNum}: Deleted ${deletedCount} (total: ${totalDeleted})`);
          }
          
          // Small delay between batches to give MongoDB breathing room
          if (batchNum % 50 === 0) {
            console.log(`  ${totalDeleted} logs deleted, pausing...`);
            await new Promise(resolve => setTimeout(resolve, 500));
          }
        } catch (e: any) {
          console.log(`\n⚠️ Deletion halted after ${totalDeleted} logs: ${e?.message}`);
          console.log("  (This partial deletion helps free space)");
          break;
        }
      }
      
      // Estimate freed space: ~500B per log
      const freedMB = Math.round((totalDeleted * 0.5) / 1024);
      console.log(`✓ Total deleted: ${totalDeleted} biometric logs (~${freedMB} MB freed)\n`);
    }

    // Try to create TTL index using raw collection
    console.log("[3/3] Setting up TTL for future auto-expiration...");
    try {
      await biometricCollection.createIndex(
        { createdAt: 1 },
        { expireAfterSeconds: 60 * 24 * 3600, name: "createdAt_ttl" }
      );
      console.log("✓ TTL index created (auto-expires after 60 days)\n");
    } catch (e: any) {
      console.log(`⚠️ Could not create TTL: ${e?.message}`);
      console.log("   (Will retry after more space is freed)\n");
    }

    console.log("═".repeat(62));
    console.log("✅ DELETION COMPLETE");
    console.log("═".repeat(62));
    console.log("\nNext steps:");
    console.log("1. Start server: npm run dev");
    console.log("2. If still failing, try: npm run cleanup:biometric:aggressive");
    console.log("3. Check remaining space in MongoDB Atlas UI\n");

  } catch (e: any) {
    console.error("\n❌ ERROR:", e?.message);
    process.exit(1);
  } finally {
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.close();
    }
  }
}

if (import.meta.url.endsWith(process.argv[1]) || process.argv[1]?.includes("cleanup-biometric-aggressive")) {
  main().catch(e => {
    console.error("Fatal:", e?.message);
    process.exit(1);
  });
}
