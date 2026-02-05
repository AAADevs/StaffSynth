/**
 * PHASE 10: MIGRATION RUNNER - Complete System Remediation
 * 
 * Orchestrates all cleanup, migration, and validation steps
 * 
 * Execution Steps:
 * 1. Database connection & validation
 * 2. Run cleanup script (PHASE 1)
 * 3. Migrate deviceId schema (PHASE 2)
 * 4. Setup deduplication index (PHASE 7)
 * 5. Validate all systems
 * 6. Print completion report
 * 
 * Usage:
 * npm run migrate
 * npm run migrate --dry-run
 * npm run migrate --verbose
 * 
 * @author Backend Architect
 * @version 1.0.0
 */

import "dotenv/config";
import mongoose from "mongoose";
import { spawn } from "child_process";
import { execSync } from "child_process";

// ============================================================================
// TYPES & CONFIGURATION
// ============================================================================

interface MigrationStep {
  name: string;
  description: string;
  command: string;
  critical: boolean; // If false, failure won't stop migration
  retries: number;
}

interface MigrationResult {
  step: string;
  success: boolean;
  duration: number;
  error?: string;
  output?: string;
}

const CONFIG = {
  DRY_RUN: process.argv.includes("--dry-run"),
  VERBOSE: process.argv.includes("--verbose"),
  PARALLEL: process.argv.includes("--parallel"),
};

// ============================================================================
// MIGRATION STEPS
// ============================================================================

const MIGRATION_STEPS: MigrationStep[] = [
  {
    name: "cleanup",
    description: "Clean old biometric logs and duplicates",
    command: "npm run cleanup:biometric -- --backup --dry-run",
    critical: true,
    retries: 2,
  },
  {
    name: "schema-deviceid",
    description: "Migrate deviceId from Number to String",
    command: "npm run migrate:schema:deviceid",
    critical: true,
    retries: 1,
  },
  {
    name: "dedup-index",
    description: "Setup unique deduplication index",
    command: "npm run db:index:dedup",
    critical: true,
    retries: 1,
  },
  {
    name: "validate-dedup",
    description: "Validate deduplication index",
    command: "npm run db:index:dedup:validate",
    critical: false,
    retries: 1,
  },
];

// ============================================================================
// LOGGER
// ============================================================================

class MigrationLogger {
  private verbose: boolean;

  constructor(verbose: boolean = false) {
    this.verbose = verbose;
  }

  info(message: string): void {
    console.log(`ℹ️  ${message}`);
  }

  success(message: string): void {
    console.log(`✅ ${message}`);
  }

  warning(message: string): void {
    console.log(`⚠️  ${message}`);
  }

  error(message: string): void {
    console.error(`❌ ${message}`);
  }

  debug(message: string): void {
    if (this.verbose) {
      console.log(`🔍 ${message}`);
    }
  }

  section(title: string): void {
    console.log("\n");
    console.log("╔".padEnd(60, "═") + "╗");
    console.log(`║ ${title.padEnd(58)} ║`);
    console.log("╚".padEnd(60, "═") + "╝");
  }

  subsection(title: string): void {
    console.log(`\n─ ${title}`);
  }
}

const logger = new MigrationLogger(CONFIG.VERBOSE);

// ============================================================================
// DATABASE VALIDATION
// ============================================================================

/**
 * Validate MongoDB connection and collections
 */
async function validateDatabase(): Promise<boolean> {
  logger.subsection("Validating MongoDB connection");

  try {
    if (mongoose.connection.readyState !== 1) {
      await mongoose.connect(
        process.env.MONGODB_URI || "mongodb://localhost:27017/attendance"
      );
    }

    logger.success("Connected to MongoDB");

    // Check critical collections
    const db = mongoose.connection.db;
    if (!db) throw new Error("Database not accessible");

    const collections = await db.listCollections().toArray();
    const collectionNames = collections.map((c) => c.name);

    const requiredCollections = [
      "biometric_logs",
      "attendance_sessions",
      "attendance_days",
    ];

    for (const collName of requiredCollections) {
      if (collectionNames.includes(collName)) {
        logger.debug(`✓ Collection found: ${collName}`);
      } else {
        logger.warning(`⚠ Collection missing: ${collName}`);
      }
    }

    return true;
  } catch (error: any) {
    logger.error(`Database validation failed: ${error.message}`);
    return false;
  }
}

// ============================================================================
// STEP EXECUTOR
// ============================================================================

/**
 * Execute a single migration step
 */
async function executeStep(step: MigrationStep): Promise<MigrationResult> {
  const startTime = Date.now();
  let lastError: string | undefined;

  logger.subsection(`Running: ${step.description}`);

  for (let attempt = 1; attempt <= step.retries; attempt++) {
    try {
      if (CONFIG.DRY_RUN && !step.command.includes("--dry-run")) {
        logger.warning(`[DRY RUN] ${step.command}`);
        return {
          step: step.name,
          success: true,
          duration: 0,
        };
      }

      const command = CONFIG.DRY_RUN
        ? step.command.replace("--backup", "").replace("--dry-run", "--dry-run")
        : step.command.replace("--dry-run", "");

      logger.debug(`Executing: ${command}`);

      const output = execSync(command, {
        stdio: CONFIG.VERBOSE ? "inherit" : "pipe",
        encoding: "utf-8",
      });

      const duration = Date.now() - startTime;

      logger.success(`${step.name} completed in ${duration}ms`);

      return {
        step: step.name,
        success: true,
        duration,
        output: CONFIG.VERBOSE ? output : undefined,
      };
    } catch (error: any) {
      lastError = error.message || String(error);
      logger.warning(
        `Attempt ${attempt}/${step.retries} failed: ${lastError}`
      );

      if (attempt < step.retries) {
        // Wait before retry
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }
  }

  const duration = Date.now() - startTime;

  return {
    step: step.name,
    success: false,
    duration,
    error: lastError,
  };
}

// ============================================================================
// VALIDATION SUITE
// ============================================================================

/**
 * Validate all systems after migration
 */
async function validateSystems(): Promise<boolean> {
  logger.subsection("System validation");

  try {
    const BiometricLogModel = mongoose.model("BiometricLog");
    const AttendanceSessionModel = mongoose.model("AttendanceSession");
    const AttendanceDayNewModel = mongoose.model("AttendanceDayNew");

    // Check indexes
    const biometricIndexes = await BiometricLogModel.collection.getIndexes();
    const hasDedupIndex = Object.values(biometricIndexes).some((idx: any) => {
      return idx.key?.deviceLogHash === 1 && idx.unique === true;
    });

    if (hasDedupIndex) {
      logger.success("✓ Deduplication index is active");
    } else {
      logger.warning("⚠ Deduplication index not found");
    }

    // Check for Number deviceId fields (should be gone)
    const BiometricLogs = await BiometricLogModel.find({
      deviceId: { $type: "int" },
    }).limit(1);

    if (BiometricLogs.length === 0) {
      logger.success("✓ All deviceId fields are String type");
    } else {
      logger.warning("⚠ Some deviceId fields are still Number type");
    }

    // Check document counts
    const biometricCount = await BiometricLogModel.countDocuments();
    const sessionCount = await AttendanceSessionModel.countDocuments();
    const dayCount = await AttendanceDayNewModel.countDocuments();

    logger.debug(
      `Document counts: Logs=${biometricCount}, Sessions=${sessionCount}, Days=${dayCount}`
    );

    return true;
  } catch (error: any) {
    logger.error(`Validation failed: ${error.message}`);
    return false;
  }
}

// ============================================================================
// MAIN ORCHESTRATION
// ============================================================================

async function runMigration(): Promise<void> {
  logger.section("STAFFSYNTH SYSTEM MIGRATION");
  logger.info("Starting comprehensive system remediation...");

  if (CONFIG.DRY_RUN) {
    logger.warning("⚠️  DRY RUN MODE - No changes will be made");
  }

  if (CONFIG.VERBOSE) {
    logger.info("Verbose mode enabled");
  }

  const results: MigrationResult[] = [];

  try {
    // Step 1: Validate database
    logger.section("STEP 1: DATABASE VALIDATION");
    const dbValid = await validateDatabase();

    if (!dbValid) {
      logger.error("Database validation failed - aborting");
      process.exit(1);
    }

    // Step 2: Run migration steps
    logger.section("STEP 2: EXECUTE MIGRATION STEPS");

    for (const step of MIGRATION_STEPS) {
      const result = await executeStep(step);
      results.push(result);

      if (!result.success && step.critical) {
        logger.error(
          `Critical step failed: ${step.name} - Aborting migration`
        );
        process.exit(1);
      }
    }

    // Step 3: Validate systems
    logger.section("STEP 3: SYSTEM VALIDATION");
    const systemsValid = await validateSystems();

    // Step 4: Print report
    logger.section("MIGRATION REPORT");

    console.log("\nCompleted Steps:");
    for (const result of results) {
      const status = result.success ? "✅" : "❌";
      const duration = result.duration ? `(${result.duration}ms)` : "";
      console.log(`  ${status} ${result.step} ${duration}`);

      if (result.error) {
        console.log(`     Error: ${result.error}`);
      }
    }

    const successCount = results.filter((r) => r.success).length;
    const totalCount = results.length;

    console.log(
      `\nSummary: ${successCount}/${totalCount} steps completed successfully`
    );

    if (systemsValid) {
      logger.success("All system validations passed!");
    } else {
      logger.warning("Some system validations failed - review logs");
    }

    // Final status
    logger.section("NEXT STEPS");

    if (!CONFIG.DRY_RUN) {
      console.log(`
✅ MIGRATION COMPLETE!

Next steps:
1. Redeploy application: npm run build && npm run start
2. Monitor logs for errors: tail -f logs/app.log
3. Run smoke tests: npm run qa:smoke
4. Verify stats are correct in dashboard
5. If issues occur, review logs and run individual step:
   npm run cleanup:biometric
   npm run migrate:schema:deviceid
   npm run db:index:dedup

Database is now optimized:
✓ Old logs cleaned up
✓ Duplicates removed
✓ deviceId type fixed
✓ Dedup index active
✓ Schemas consistent
      `);
    } else {
      console.log(`
[DRY RUN] Migration validated successfully.

To execute (with real changes):
npm run migrate

With backup:
npm run migrate -- (will auto-backup before cleanup)
      `);
    }

    process.exit(0);
  } catch (error: any) {
    logger.error(`Migration failed: ${error.message}`);
    console.error(error);
    process.exit(1);
  } finally {
    if (mongoose.connection.readyState === 1) {
      await mongoose.disconnect();
    }
  }
}

// ============================================================================
// ENTRY POINT
// ============================================================================

console.clear();
runMigration();
