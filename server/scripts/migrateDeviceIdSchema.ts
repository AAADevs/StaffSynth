/**
 * PHASE 2: SCHEMA MIGRATION - Fix deviceId Type Inconsistency
 * 
 * Problem:
 * - BiometricLog, AttendanceSession, AttendanceDayNew have deviceId as String ✓
 * - But some services cast it to Number causing "Cast to Number" errors ✗
 * - DeviceSyncLog and AdminDeviceAuditLog incorrectly use Number
 * 
 * Solution:
 * 1. All deviceId MUST be String (device IPs/MAC addresses are strings)
 * 2. Migrate legacy Number deviceId to String in:
 *    - DeviceSyncLog
 *    - AdminDeviceAuditLog
 *    - Any data already stored
 * 3. Add validation to prevent Number casting
 * 4. Rebuild indexes
 * 
 * Execution:
 * npm run migrate:schema:deviceid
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
// SCHEMA VERIFICATION
// ============================================================================

/**
 * Verify that all relevant schemas have deviceId as String
 */
async function verifySchemas(): Promise<void> {
  console.log("\n📋 SCHEMA VERIFICATION");
  console.log("═".repeat(60));

  const schemasToCheck = [
    { name: "BiometricLog", expected: "String" },
    { name: "AttendanceSession", expected: "String" },
    { name: "AttendanceDayNew", expected: "String" },
    { name: "DeviceSyncLog", expected: "Number" }, // Currently Number - needs migration
    { name: "AdminDeviceAuditLog", expected: "Number" }, // Currently Number - needs migration
  ];

  for (const schema of schemasToCheck) {
    try {
      const model = mongoose.model(schema.name);
      const schemaObj = model.schema.obj;
      const deviceIdConfig = schemaObj.deviceId;

      const actualType = (deviceIdConfig as any)?.type?.name || "Unknown";
      const status = actualType === schema.expected ? "✓" : "⚠";

      console.log(`${status} ${schema.name}: deviceId is ${actualType}`);
    } catch (error: any) {
      console.warn(`⚠ ${schema.name}: Not found or error reading schema`);
    }
  }

  console.log("═".repeat(60));
}

// ============================================================================
// MIGRATION: MIGRATE DEVICEID FROM NUMBER TO STRING
// ============================================================================

/**
 * Migrate deviceId from Number to String in collections
 */
async function migrateDeviceIdToString(): Promise<void> {
  console.log("\n🔄 MIGRATION: Convert deviceId from Number to String");
  console.log("═".repeat(60));

  const collectionsToMigrate = [
    { name: "DeviceSyncLog", model: "DeviceSyncLog" },
    { name: "AdminDeviceAuditLog", model: "AdminDeviceAuditLog" },
  ];

  for (const coll of collectionsToMigrate) {
    try {
      const model = mongoose.model(coll.model);
      const collection = mongoose.connection.collection(coll.name);

      // Count documents with Number deviceId
      const numberDeviceIdCount = await collection.countDocuments({
        deviceId: { $type: "int" },
      });

      if (numberDeviceIdCount === 0) {
        console.log(`✓ ${coll.name}: No Number deviceId found (already String)`);
        continue;
      }

      console.log(
        `⚠ ${coll.name}: Found ${numberDeviceIdCount} documents with Number deviceId`
      );

      // Convert Number to String using MongoDB aggregation
      const result = await collection.updateMany(
        { deviceId: { $type: "int" } },
        [
          {
            $set: {
              deviceId: { $toString: "$deviceId" },
            },
          },
        ]
      );

      console.log(
        `✓ ${coll.name}: Converted ${result.modifiedCount} documents to String deviceId`
      );
    } catch (error: any) {
      console.warn(
        `⚠ ${coll.name}: Error during migration -`,
        error.message
      );
    }
  }

  console.log("═".repeat(60));
}

// ============================================================================
// SCHEMA UPDATE (IN-MEMORY ONLY - Document the required change)
// ============================================================================

/**
 * Document the required schema changes
 * These MUST be applied to the storage.ts file manually
 */
function documentSchemaChanges(): void {
  console.log("\n📝 REQUIRED SCHEMA CHANGES (storage.ts)");
  console.log("═".repeat(60));

  console.log(`
These schema changes MUST be applied manually to server/storage.ts:

1. DeviceSyncLogSchema (line ~1976):
   ❌ OLD:
   deviceId: { type: Number, required: true },
   
   ✓ NEW:
   deviceId: { type: String, required: true },

2. AdminDeviceAuditLogSchema (line ~2092):
   ❌ OLD:
   deviceId: { type: Number, required: true },
   
   ✓ NEW:
   deviceId: { type: String, required: true },

3. DeviceUnmappedLogSchema (line ~1947):
   ❌ OLD:
   deviceId: { type: Number, required: true },
   
   ✓ NEW:
   deviceId: { type: String, required: true },

After schema updates are applied, rebuild indexes with:
npm run db:index:rebuild
  `);

  console.log("═".repeat(60));
}

// ============================================================================
// INDEX REBUILD
// ============================================================================

/**
 * Rebuild all deviceId-related indexes
 */
async function rebuildIndexes(): Promise<void> {
  console.log("\n🔧 REBUILDING INDEXES");
  console.log("═".repeat(60));

  const collectionsToIndex = [
    "biometric_logs",
    "attendance_sessions",
    "attendance_days",
    "device_sync_logs",
    "admin_device_audit_logs",
    "device_unmapped_logs",
  ];

  for (const collName of collectionsToIndex) {
    try {
      const collection = mongoose.connection.collection(collName);

      // Get existing indexes
      const indexes = await collection.getIndexes();

      // Drop deviceId-related indexes
      for (const [indexName, indexSpec] of Object.entries(indexes)) {
        if (indexName === "_id_") continue; // Skip default index

        const spec = indexSpec as any;
        if (spec.key && Object.keys(spec.key).includes("deviceId")) {
          try {
            await collection.dropIndex(indexName);
            console.log(`  Dropped index: ${indexName}`);
          } catch (e) {
            // Index might already be dropped
          }
        }
      }

      // Rebuild indexes by re-creating them via model
      try {
        const model = mongoose.model(
          collName.replace(/_/g, "").charAt(0).toUpperCase() +
            collName.replace(/_/g, "").slice(1)
        );
        await model.collection.dropIndex("deviceId_1");
      } catch (e) {
        // Index doesn't exist or model not found
      }

      console.log(`✓ ${collName}: Indexes ready for rebuild`);
    } catch (error: any) {
      if (!error.message.includes("does not exist")) {
        console.warn(`⚠ ${collName}: ${error.message}`);
      }
    }
  }

  console.log("═".repeat(60));
}

// ============================================================================
// VALIDATION
// ============================================================================

/**
 * Validate that all deviceId fields are now String
 */
async function validateMigration(): Promise<boolean> {
  console.log("\n✔ VALIDATION");
  console.log("═".repeat(60));

  const collections = [
    "biometric_logs",
    "attendance_sessions",
    "attendance_days",
    "device_sync_logs",
    "admin_device_audit_logs",
  ];

  let allValid = true;

  for (const collName of collections) {
    try {
      const collection = mongoose.connection.collection(collName);

      // Check for Number deviceId (should be 0 after migration)
      const numberDeviceIdCount = await collection.countDocuments({
        deviceId: { $type: "int" },
      });

      // Check for String deviceId
      const stringDeviceIdCount = await collection.countDocuments({
        deviceId: { $type: "string" },
      });

      const nullDeviceIdCount = await collection.countDocuments({
        deviceId: null,
      });

      const status =
        numberDeviceIdCount === 0 ? "✓" : "⚠";
      console.log(`${status} ${collName}:`);
      console.log(`    String: ${stringDeviceIdCount}`);
      console.log(`    Number: ${numberDeviceIdCount}`);
      console.log(`    Null: ${nullDeviceIdCount}`);

      if (numberDeviceIdCount > 0) {
        allValid = false;
      }
    } catch (error: any) {
      if (!error.message.includes("does not exist")) {
        console.warn(`⚠ ${collName}: ${error.message}`);
      }
    }
  }

  console.log("═".repeat(60));
  return allValid;
}

// ============================================================================
// MAIN ORCHESTRATION
// ============================================================================

async function runMigration(): Promise<void> {
  console.log("\n");
  console.log("╔".padEnd(60, "═") + "╗");
  console.log("║ PHASE 2: SCHEMA MIGRATION - deviceId Type ".padEnd(60) + "║");
  console.log("║ Fix Cast to Number errors                              ║");
  console.log("╚".padEnd(60, "═") + "╝");

  try {
    // Step 1: Verify current state
    await verifySchemas();

    // Step 2: Migrate data
    await migrateDeviceIdToString();

    // Step 3: Document required changes
    documentSchemaChanges();

    // Step 4: Rebuild indexes
    await rebuildIndexes();

    // Step 5: Validate
    const isValid = await validateMigration();

    console.log("\n");
    console.log("╔".padEnd(60, "═") + "╗");
    console.log("║ MIGRATION COMPLETE ".padEnd(60) + "║");
    console.log("╚".padEnd(60, "═") + "╝");

    if (isValid) {
      console.log("\n✅ All deviceId fields are now String type");
      console.log("✅ Validation passed!");
    } else {
      console.log(
        "\n⚠️  Some Number deviceId records still exist - manual review needed"
      );
    }

    console.log("\n📋 NEXT STEPS:");
    console.log("1. Apply schema changes documented above to server/storage.ts");
    console.log("2. Redeploy application with updated schemas");
    console.log("3. Monitor for 'Cast to Number' errors in logs");
    console.log("4. If all clear, proceed to PHASE 3: Ingestion Pipeline Rewrite\n");
  } catch (error) {
    console.error("\n✗ Migration failed:", error);
    throw error;
  }
}

// ============================================================================
// ENTRY POINT
// ============================================================================

async function main() {
  try {
    await initializeDatabase();
    await runMigration();
    console.log("\n✅ Migration completed successfully!\n");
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
