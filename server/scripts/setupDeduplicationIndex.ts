/**
 * PHASE 7: UNIQUE DEDUPLICATION INDEX
 * 
 * Purpose: Enforce unique constraint at database level to prevent duplicate logs
 * 
 * Index Strategy:
 * - Collection: biometric_logs
 * - Fields: deviceLogHash (unique), companyId (sparse)
 * - Effect: Any attempt to insert duplicate hash raises E11000 error
 * - Ingestion pipeline handles E11000 errors gracefully
 * 
 * Execution:
 * npm run db:index:dedup
 * 
 * This script:
 * 1. Creates unique index on (deviceLogHash, companyId)
 * 2. Validates no existing duplicates
 * 3. Reports on index status
 * 4. Provides rollback instructions
 * 
 * @author Backend Architect
 * @version 1.0.0
 */

import "dotenv/config";
import mongoose from "mongoose";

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
// INDEX MANAGEMENT
// ============================================================================

/**
 * Get current indexes on biometric_logs collection
 */
async function getCurrentIndexes(): Promise<any> {
  const collection = mongoose.connection.collection("biometric_logs");
  try {
    return await collection.getIndexes();
  } catch (error) {
    console.warn("⚠ Could not read indexes:", error);
    return {};
  }
}

/**
 * Check for existing duplicates by deviceLogHash
 */
async function findDuplicates(): Promise<number> {
  const BiometricLogModel = mongoose.model("BiometricLog");

  const duplicates = await BiometricLogModel.aggregate([
    {
      $group: {
        _id: { companyId: "$companyId", deviceLogHash: "$deviceLogHash" },
        count: { $sum: 1 },
      },
    },
    {
      $match: { count: { $gt: 1 } },
    },
  ]);

  return duplicates.length;
}

/**
 * Create unique deduplication index
 */
async function createDeduplicationIndex(): Promise<boolean> {
  console.log("\n🔧 CREATING DEDUPLICATION INDEX");
  console.log("═".repeat(60));

  try {
    const BiometricLogModel = mongoose.model("BiometricLog");
    const collection = mongoose.connection.collection("biometric_logs");

    // Check for existing index
    const indexes = await getCurrentIndexes();
    const dedupIndexExists = Object.values(indexes).some((idx: any) => {
      return (
        idx.key?.deviceLogHash === 1 &&
        idx.key?.companyId === 1 &&
        idx.unique === true
      );
    });

    if (dedupIndexExists) {
      console.log("✓ Deduplication index already exists");
      return true;
    }

    // Check for duplicates before creating unique index
    console.log("\nChecking for existing duplicates...");
    const duplicateCount = await findDuplicates();

    if (duplicateCount > 0) {
      console.warn(
        `⚠ WARNING: Found ${duplicateCount} duplicate groups by (companyId, deviceLogHash)`
      );
      console.warn(
        "  Action: Run cleanup script first to remove duplicates"
      );
      console.warn(
        "  Command: npm run cleanup:biometric"
      );
      return false;
    }

    console.log("✓ No duplicates found - safe to create index\n");

    // Create unique sparse index
    console.log(
      "Creating unique index on (deviceLogHash, companyId)..."
    );

    await BiometricLogModel.collection.createIndex(
      {
        deviceLogHash: 1,
        companyId: 1,
      },
      {
        unique: true,
        sparse: true, // Allows multiple null values
        name: "deviceLogHash_companyId_unique",
      }
    );

    console.log(
      "✓ Unique index created: deviceLogHash_companyId_unique\n"
    );

    // Verify index was created
    const updatedIndexes = await getCurrentIndexes();
    const newIndex = Object.values(updatedIndexes).find((idx: any) => {
      return idx.key?.deviceLogHash === 1 && idx.unique === true;
    });

    if (newIndex) {
      console.log("✓ Index verification: SUCCESS");
      return true;
    } else {
      console.warn("⚠ Index verification: FAILED - index not found");
      return false;
    }
  } catch (error: any) {
    console.error("✗ Failed to create index:", error.message);
    return false;
  }
}

// ============================================================================
// INDEX VALIDATION
// ============================================================================

/**
 * Validate the deduplication index
 */
async function validateIndex(): Promise<void> {
  console.log("\n✓ INDEX VALIDATION");
  console.log("═".repeat(60));

  try {
    const collection = mongoose.connection.collection("biometric_logs");
    const indexes = await getCurrentIndexes();

    console.log("\nCurrent indexes on biometric_logs:");

    for (const [name, idx] of Object.entries(indexes)) {
      const idxObj = idx as any;
      console.log(`\n  ${name}:`);
      console.log(`    Fields: ${JSON.stringify(idxObj.key)}`);
      console.log(`    Unique: ${idxObj.unique ? "YES" : "NO"}`);
      console.log(`    Sparse: ${idxObj.sparse ? "YES" : "NO"}`);
    }

    // Test duplicate rejection
    console.log("\n\nTesting duplicate prevention...");
    const BiometricLogModel = mongoose.model("BiometricLog");

    const testHash = `test_${Date.now()}`;
    const testDoc = {
      companyId: "test-company",
      deviceId: "test-device",
      biometricId: "test-bio",
      punchTimeUTC: new Date(),
      workDate: new Date().toISOString().split("T")[0],
      punchType: "IN",
      deviceLogHash: testHash,
    };

    // Insert first doc
    try {
      await BiometricLogModel.create(testDoc);
      console.log("✓ First insert: SUCCESS");
    } catch (error) {
      console.error("✗ First insert: FAILED", error);
      return;
    }

    // Try to insert duplicate (should fail with E11000)
    try {
      await BiometricLogModel.create(testDoc);
      console.warn("⚠ Duplicate insert: SUCCEEDED (should have failed!)");
      console.warn("  Index may not be working correctly");
    } catch (error: any) {
      if (error.code === 11000) {
        console.log("✓ Duplicate insert: REJECTED (E11000)");
        console.log("  ✓ Index is working correctly!");
      } else {
        console.error("✗ Duplicate insert: FAILED with unexpected error", error);
      }
    }

    // Cleanup test doc
    try {
      await BiometricLogModel.deleteOne({
        deviceLogHash: testHash,
      });
      console.log("\n✓ Test cleanup: SUCCESS");
    } catch (error) {
      console.warn("⚠ Test cleanup: FAILED");
    }
  } catch (error: any) {
    console.error("✗ Validation failed:", error.message);
  }
}

// ============================================================================
// INDEX REMOVAL (ROLLBACK)
// ============================================================================

/**
 * Remove the deduplication index (for rollback)
 */
async function removeDeduplicationIndex(): Promise<void> {
  console.log("\n🔄 REMOVING DEDUPLICATION INDEX");
  console.log("═".repeat(60));

  try {
    const collection = mongoose.connection.collection("biometric_logs");

    // Find and drop the index
    const indexes = await getCurrentIndexes();
    const dedupIndexName = Object.keys(indexes).find((name) => {
      const idx = indexes[name] as any;
      return idx.key?.deviceLogHash === 1 && idx.unique === true;
    });

    if (!dedupIndexName) {
      console.log("✓ Deduplication index not found (already removed)");
      return;
    }

    console.log(`Removing index: ${dedupIndexName}`);
    await collection.dropIndex(dedupIndexName);
    console.log("✓ Index removed successfully");
  } catch (error: any) {
    console.error("✗ Failed to remove index:", error.message);
  }
}

// ============================================================================
// REPORTING
// ============================================================================

/**
 * Print index documentation
 */
function printDocumentation(): void {
  console.log(`
╔════════════════════════════════════════════════════════════╗
║ DEDUPLICATION INDEX DOCUMENTATION                          ║
╚════════════════════════════════════════════════════════════╝

INDEX SPECIFICATION:
  - Name: deviceLogHash_companyId_unique
  - Collection: biometric_logs
  - Fields: deviceLogHash (unique), companyId (sparse)
  - Type: Unique Index
  - Purpose: Prevent duplicate device logs

HOW IT WORKS:
  1. Each log is hashed: SHA256(biometricId | timestamp | deviceId)
  2. Index enforces uniqueness of this hash within each company
  3. Any duplicate insert attempt raises MongoDB E11000 error
  4. Ingestion pipeline catches E11000 and skips safely

BENEFITS:
  ✓ Database-level duplicate prevention (more reliable than app logic)
  ✓ No manual deduplication runs needed
  ✓ Automatic dedup as logs arrive
  ✓ Storage space saved from preventing duplicate inserts

INGESTION BEHAVIOR:
  - First occurrence: Inserted successfully
  - Duplicate: E11000 error caught, silently skipped
  - No data loss: Original log is kept

ROLLBACK:
  To remove this index (not recommended):
  npm run db:index:dedup:remove

MAINTENANCE:
  Monitor index usage:
  db.biometric_logs.aggregate([{$indexStats: {}}])

TESTING:
  Verify index works:
  npm run db:index:dedup:validate

`);
}

// ============================================================================
// MAIN ORCHESTRATION
// ============================================================================

async function main() {
  console.log("\n");
  console.log("╔".padEnd(60, "═") + "╗");
  console.log("║ PHASE 7: DEDUPLICATION INDEX SETUP ".padEnd(60) + "║");
  console.log("║ Database-Level Duplicate Prevention              ║");
  console.log("╚".padEnd(60, "═") + "╝");

  try {
    await initializeDatabase();

    // Parse command line arguments
    const command = process.argv[2];

    if (command === "--remove") {
      await removeDeduplicationIndex();
    } else if (command === "--validate") {
      await validateIndex();
    } else {
      // Default: create index
      const success = await createDeduplicationIndex();

      if (success) {
        console.log("\n");
        console.log("╔".padEnd(60, "═") + "╗");
        console.log("║ SETUP COMPLETE ".padEnd(60) + "║");
        console.log("╚".padEnd(60, "═") + "╝");

        await validateIndex();

        console.log("\n✅ Deduplication index is active!");
        console.log(
          "✅ Database will now reject duplicate logs automatically"
        );
      } else {
        console.log("\n⚠️  Setup failed - please resolve issues and try again");
        process.exit(1);
      }
    }

    printDocumentation();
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
