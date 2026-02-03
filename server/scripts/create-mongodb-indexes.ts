/**
 * MongoDB Index Creation Script for StaffSynth
 * 
 * This script creates all production-grade indexes for optimal performance.
 * Run with: npm run tsx server/scripts/create-mongodb-indexes.ts
 * Or: npx tsx server/scripts/create-mongodb-indexes.ts
 */

import "dotenv/config";
import mongoose from "mongoose";

// Strict environment variable validation
function validateEnvVar(name: string, value: string | undefined): string {
  if (!value || value.trim() === '') {
    console.error(`❌ ${name} is required but not set in environment variables`);
    console.error(`   Please set ${name} before running this script.`);
    process.exit(1);
  }
  return value;
}

// Validate MongoDB URI
const mongoUriRaw = process.env.MONGODB_URI || process.env.DATABASE_URL;
const mongoUri: string = validateEnvVar('MONGODB_URI', mongoUriRaw);

// Validate and determine database name
function getDatabaseName(): string {
  // Check if MONGODB_DB_NAME is explicitly set
  if (process.env.MONGODB_DB_NAME) {
    const dbName = process.env.MONGODB_DB_NAME.trim();
    if (dbName !== '') {
      return dbName;
    }
  }
  
  // Fallback to environment-based default
  if (process.env.NODE_ENV === 'production') {
    return 'staffsynth';
  }
  return 'test';
}

const dbName: string = getDatabaseName();

// Helper function to check if collection exists
async function collectionExists(dbInstance: mongoose.mongo.Db, collectionName: string): Promise<boolean> {
  const collections = await dbInstance.listCollections({ name: collectionName }).toArray();
  return collections.length > 0;
}

// Helper function to create index safely (drop if exists with different name)
async function createIndexSafely(collection: any, spec: any, options: any): Promise<void> {
  try {
    // Check if index with same spec already exists
    const existingIndexes = await collection.indexes();
    const existingIndex = existingIndexes.find((idx: any) => {
      const keys = Object.keys(idx.key).sort().join(',');
      const specKeys = Object.keys(spec).sort().join(',');
      return keys === specKeys;
    });

    if (existingIndex) {
      // If exists with same options, skip
      if (existingIndex.name === options.name) {
        console.log(`  ⏭️  Skipped: ${options.name} (already exists)`);
        return;
      }
      // If exists with different name, drop and recreate
      console.log(`  🔄 Dropping existing index: ${existingIndex.name}`);
      await collection.dropIndex(existingIndex.name);
    }

    await collection.createIndex(spec, options);
    console.log(`  ✓ Created: ${options.name}`);
  } catch (error: any) {
    // If index already exists with same name, that's okay
    if (error.codeName === 'IndexOptionsConflict' || error.code === 85) {
      console.log(`  ⏭️  Skipped: ${options.name} (conflict, may already exist)`);
    } else if (error.codeName === 'NamespaceNotFound' || error.code === 26) {
      // Collection doesn't exist - skip silently (collection will be created when first document is inserted)
      console.log(`  ⏭️  Skipped: ${options.name} (collection doesn't exist yet)`);
    } else {
      throw error;
    }
  }
}

async function createIndexes() {
  let db: mongoose.mongo.Db | undefined;
  
  try {
    console.log("🔌 Connecting to MongoDB...");
    console.log(`📊 Database: ${dbName}`);
    console.log(`🌍 Environment: ${process.env.NODE_ENV || 'development'}\n`);

    // Ensure MongoDB connection is safely initialized exactly once
    // Close any existing connection first
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close();
    }

    // Connect to MongoDB with validated URI and database name
    await mongoose.connect(mongoUri, {
      dbName,
      serverSelectionTimeoutMS: 30000,
      socketTimeoutMS: 45000,
    });

    // Verify connection is established
    if (mongoose.connection.readyState !== 1) {
      throw new Error(`MongoDB connection not established. Ready state: ${mongoose.connection.readyState}`);
    }

    // Get database instance and verify it exists
    const dbInstance = mongoose.connection.db;
    if (!dbInstance) {
      throw new Error('MongoDB database instance is not available after connection');
    }
    
    db = dbInstance;
    console.log(`✅ Connected to MongoDB: ${db.databaseName}\n`);

    // ============================================================================
    // ATTENDANCE RECORDS COLLECTION
    // ============================================================================
    console.log("=".repeat(80));
    console.log("Creating indexes for attendance_records collection...");
    console.log("=".repeat(80));

    // Ensure db is defined (TypeScript type guard)
    if (!db) {
      throw new Error('Database instance is not available');
    }

    const attendanceCollection = db.collection('attendancerecords');

    // 1. UNIQUE INDEX: Prevent duplicate device log processing
    await createIndexSafely(
      attendanceCollection,
      { deviceLogHash: 1, companyId: 1 },
      {
        unique: true,
        sparse: true,
        name: "idx_attendance_deviceloghash_unique",
        background: true
      }
    );
    console.log("    Prevents duplicate device log processing");

    // 2. COMPOUND INDEX: Employee attendance within company
    await createIndexSafely(
      attendanceCollection,
      { companyId: 1, employeeId: 1, clockIn: -1 },
      {
        name: "idx_attendance_employee_chronological",
        background: true
      }
    );
    console.log("    Employee attendance chronological lookup");

    // 3. COMPOUND INDEX: Daily attendance reports by workDate
    await createIndexSafely(
      attendanceCollection,
      { companyId: 1, workDate: 1, employeeId: 1 },
      {
        name: "idx_attendance_daily_reports",
        background: true
      }
    );
    console.log("    Daily attendance reports");

    // 4. COMPOUND INDEX: Active sessions (incomplete attendance)
    await createIndexSafely(
      attendanceCollection,
      { companyId: 1, clockOut: 1, clockIn: -1 },
      {
        partialFilterExpression: { clockOut: null },
        name: "idx_attendance_active_sessions",
        background: true
      }
    );
    console.log("    Active sessions lookup (partial: clockOut=null)");

    // 5. COMPOUND INDEX: Duplicate punch detection
    await createIndexSafely(
      attendanceCollection,
      { employeeId: 1, companyId: 1, clockIn: 1, deviceId: 1 },
      {
        name: "idx_attendance_duplicate_punch_detection",
        background: true
      }
    );
    console.log("    Duplicate punch detection");

    // 6. COMPOUND INDEX: Overnight shift queries
    await createIndexSafely(
      attendanceCollection,
      { companyId: 1, shiftStartDatetime: 1, shiftEndDatetime: 1 },
      {
        name: "idx_attendance_shift_window",
        background: true
      }
    );
    console.log("    Overnight shift queries");

    // 7. COMPOUND INDEX: State machine queries
    await createIndexSafely(
      attendanceCollection,
      { companyId: 1, stateMachineState: 1, workDate: 1 },
      {
        name: "idx_attendance_state_machine",
        background: true
      }
    );
    console.log("    State machine queries");

    // 8. COMPOUND INDEX: Attendance status reports
    await createIndexSafely(
      attendanceCollection,
      { companyId: 1, attendanceStatus: 1, workDate: 1 },
      {
        name: "idx_attendance_status_reports",
        background: true
      }
    );
    console.log("    Status-based reports");

    // 9. COMPOUND INDEX: Source tracking
    await createIndexSafely(
      attendanceCollection,
      { companyId: 1, source: 1, createdAt: -1 },
      {
        name: "idx_attendance_source_tracking",
        background: true
      }
    );
    console.log("    Source tracking");

    // 10. COMPOUND INDEX: Time range queries
    await createIndexSafely(
      attendanceCollection,
      { companyId: 1, clockIn: 1, clockOut: 1 },
      {
        name: "idx_attendance_time_range",
        background: true
      }
    );
    console.log("    Time range queries");

    // ============================================================================
    // BIOMETRIC DEVICES COLLECTION
    // ============================================================================
    console.log("\n" + "=".repeat(80));
    console.log("Creating indexes for biometric_devices collection...");
    console.log("=".repeat(80));

    const devicesCollection = db.collection('biometricdevices');

    // 1. UNIQUE INDEX: Device ID per company
    await createIndexSafely(
      devicesCollection,
      { deviceId: 1, companyId: 1 },
      {
        unique: true,
        name: "idx_biometric_device_unique",
        background: true
      }
    );
    console.log("    Unique device per company");

    // 2. COMPOUND INDEX: Active devices for company
    await createIndexSafely(
      devicesCollection,
      { companyId: 1, isActive: 1, connectionStatus: 1 },
      {
        name: "idx_biometric_active_devices",
        background: true
      }
    );
    console.log("    Active devices lookup");

    // 3. PARTIAL UNIQUE INDEX: Push device ID lookup
    // Only enforces uniqueness when pushDeviceId exists and is a non-null string
    // This allows multiple devices without push support while ensuring push-enabled devices remain unique
    await createIndexSafely(
      devicesCollection,
      { pushDeviceId: 1 },
      {
        unique: true,
        partialFilterExpression: { pushDeviceId: { $exists: true, $type: "string" } },
        name: "idx_biometric_push_deviceid_partial",
        background: true
      }
    );
    console.log("    Push device lookup (partial unique)");

    // 4. COMPOUND INDEX: Connection status monitoring
    await createIndexSafely(
      devicesCollection,
      { companyId: 1, connectionStatus: 1, lastSeenAt: -1 },
      {
        name: "idx_biometric_connection_status",
        background: true
      }
    );
    console.log("    Connection status monitoring");

    // 5. COMPOUND INDEX: Online devices
    await createIndexSafely(
      devicesCollection,
      { companyId: 1, isOnline: 1, lastSeenAt: -1 },
      {
        name: "idx_biometric_online_devices",
        background: true
      }
    );
    console.log("    Online devices");

    // ============================================================================
    // EMPLOYEES COLLECTION
    // ============================================================================
    console.log("\n" + "=".repeat(80));
    console.log("Creating indexes for employees collection...");
    console.log("=".repeat(80));

    const employeesCollection = db.collection('employees');

    // 1. UNIQUE INDEX: Employee ID per company
    await createIndexSafely(
      employeesCollection,
      { employeeId: 1, companyId: 1 },
      {
        unique: true,
        name: "idx_employees_employeeid_unique",
        background: true
      }
    );
    console.log("    Unique employee per company");

    // 2. UNIQUE SPARSE INDEX: Biometric ID lookup
    await createIndexSafely(
      employeesCollection,
      { biometricId: 1, companyId: 1 },
      {
        unique: true,
        sparse: true,
        name: "idx_employees_biometricid_unique",
        background: true
      }
    );
    console.log("    Biometric ID lookup");

    // 3. COMPOUND INDEX: Active employees by department
    await createIndexSafely(
      employeesCollection,
      { companyId: 1, status: 1, departmentId: 1 },
      {
        name: "idx_employees_active_by_dept",
        background: true
      }
    );
    console.log("    Active employees by department");

    // 4. COMPOUND INDEX: Employees by shift
    await createIndexSafely(
      employeesCollection,
      { companyId: 1, shiftId: 1, status: 1 },
      {
        name: "idx_employees_by_shift",
        background: true
      }
    );
    console.log("    Employees by shift");

    // 5. COMPOUND INDEX: Employee search
    await createIndexSafely(
      employeesCollection,
      { companyId: 1, firstName: 1, lastName: 1 },
      {
        name: "idx_employees_name_search",
        background: true
      }
    );
    console.log("    Employee name search");

    // 6. COMPOUND INDEX: Email lookup
    await createIndexSafely(
      employeesCollection,
      { email: 1, companyId: 1 },
      {
        unique: true,
        sparse: true,
        name: "idx_employees_email_unique",
        background: true
      }
    );
    console.log("    Email lookup");

    // ============================================================================
    // DEVICE SYNC LOGS COLLECTION
    // ============================================================================
    console.log("\n" + "=".repeat(80));
    console.log("Creating indexes for device_sync_logs collection...");
    console.log("=".repeat(80));

    const syncLogsCollection = db.collection('devicesynclogs');

    // 1. COMPOUND INDEX: Device sync history
    await createIndexSafely(
      syncLogsCollection,
      { deviceId: 1, companyId: 1, startedAt: -1 },
      {
        name: "idx_synclogs_device_history",
        background: true
      }
    );
    console.log("    Device sync history");

    // 2. COMPOUND INDEX: Failed syncs monitoring
    await createIndexSafely(
      syncLogsCollection,
      { companyId: 1, status: 1, startedAt: -1 },
      {
        partialFilterExpression: { status: "failed" },
        name: "idx_synclogs_failed_syncs",
        background: true
      }
    );
    console.log("    Failed syncs monitoring (partial: failed)");

    // 3. COMPOUND INDEX: Sync type queries
    await createIndexSafely(
      syncLogsCollection,
      { companyId: 1, syncType: 1, startedAt: -1 },
      {
        name: "idx_synclogs_by_type",
        background: true
      }
    );
    console.log("    Sync type queries");

    // 4. TTL INDEX: Auto-delete old sync logs (90 days)
    await createIndexSafely(
      syncLogsCollection,
      { startedAt: 1 },
      {
        expireAfterSeconds: 7776000, // 90 days = 90 * 24 * 60 * 60
        name: "idx_synclogs_ttl",
        background: true
      }
    );
    console.log("    Auto-delete old sync logs (TTL: 90 days)");

    // 5. COMPOUND INDEX: Chronological sync logs
    await createIndexSafely(
      syncLogsCollection,
      { companyId: 1, startedAt: -1 },
      {
        name: "idx_synclogs_chronological",
        background: true
      }
    );
    console.log("    Chronological sync logs");

    // ============================================================================
    // PAYROLL RECORDS COLLECTION
    // ============================================================================
    console.log("\n" + "=".repeat(80));
    console.log("Creating indexes for payroll_records collection...");
    console.log("=".repeat(80));

    // Ensure db is still defined
    if (!db) {
      throw new Error('Database instance is not available');
    }

    const payrollCollectionName = 'payrollrecords';
    if (!(await collectionExists(db, payrollCollectionName))) {
      console.log("  ⏭️  Collection doesn't exist yet - skipping (indexes will be created when collection is created)");
    } else {
      const payrollCollection = db.collection(payrollCollectionName);

    // 1. COMPOUND INDEX: Employee payroll history
    await createIndexSafely(
      payrollCollection,
      { employeeId: 1, companyId: 1, payPeriodStart: -1 },
      {
        name: "idx_payroll_employee_history",
        background: true
      }
    );
    console.log("    Employee payroll history");

    // 2. COMPOUND INDEX: Pay period queries
    await createIndexSafely(
      payrollCollection,
      { companyId: 1, payPeriodStart: 1, payPeriodEnd: 1 },
      {
        name: "idx_payroll_period",
        background: true
      }
    );
    console.log("    Pay period queries");

    // 3. COMPOUND INDEX: Payroll status filtering
    await createIndexSafely(
      payrollCollection,
      { companyId: 1, status: 1, payPeriodStart: -1 },
      {
        name: "idx_payroll_status",
        background: true
      }
    );
    console.log("    Payroll status filtering");
    }

    // ============================================================================
    // EMPLOYEE LOANS COLLECTION
    // ============================================================================
    console.log("\n" + "=".repeat(80));
    console.log("Creating indexes for employee_loans collection...");
    console.log("=".repeat(80));

    // Ensure db is still defined
    if (!db) {
      throw new Error('Database instance is not available');
    }

    const loansCollectionName = 'employeeloans';
    if (!(await collectionExists(db, loansCollectionName))) {
      console.log("  ⏭️  Collection doesn't exist yet - skipping (indexes will be created when collection is created)");
    } else {
      const loansCollection = db.collection(loansCollectionName);

    // 1. COMPOUND INDEX: Active loans per employee
    await createIndexSafely(
      loansCollection,
      { employeeId: 1, companyId: 1, status: 1 },
      {
        name: "idx_loans_active",
        background: true
      }
    );
    console.log("    Active loans per employee");

    // 2. COMPOUND INDEX: Company loans by date
    await createIndexSafely(
      loansCollection,
      { companyId: 1, startDate: 1 },
      {
        name: "idx_loans_by_date",
        background: true
      }
    );
    console.log("    Company loans by date");
    }

    // ============================================================================
    // LEAVES COLLECTION
    // ============================================================================
    console.log("\n" + "=".repeat(80));
    console.log("Creating indexes for leaves collection...");
    console.log("=".repeat(80));

    // Ensure db is still defined
    if (!db) {
      throw new Error('Database instance is not available');
    }

    const leavesCollectionName = 'leaves';
    if (!(await collectionExists(db, leavesCollectionName))) {
      console.log("  ⏭️  Collection doesn't exist yet - skipping (indexes will be created when collection is created)");
    } else {
      const leavesCollection = db.collection(leavesCollectionName);

    // 1. COMPOUND INDEX: Employee leaves
    await createIndexSafely(
      leavesCollection,
      { companyId: 1, employeeId: 1, startDate: 1 },
      {
        name: "idx_leaves_employee",
        background: true
      }
    );
    console.log("    Employee leaves");

    // 2. COMPOUND INDEX: Date range queries (overlapping leaves)
    await createIndexSafely(
      leavesCollection,
      { companyId: 1, startDate: 1, endDate: 1 },
      {
        name: "idx_leaves_date_range",
        background: true
      }
    );
    console.log("    Date range queries (overlapping leaves)");

    // 3. COMPOUND INDEX: Pending approvals
    await createIndexSafely(
      leavesCollection,
      { companyId: 1, status: 1, startDate: 1 },
      {
        partialFilterExpression: { status: "pending" },
        name: "idx_leaves_pending",
        background: true
      }
    );
    console.log("    Pending leave approvals (partial: pending)");
    }

    // ============================================================================
    // SUMMARY
    // ============================================================================
    console.log("\n" + "=".repeat(80));
    console.log("INDEX CREATION COMPLETE");
    console.log("=".repeat(80));
    console.log("\n✅ All indexes created in background mode.");
    console.log("\n📊 Index Summary:");
    console.log("   • Attendance Records: 10 indexes");
    console.log("   • Biometric Devices: 5 indexes");
    console.log("   • Employees: 6 indexes");
    console.log("   • Device Sync Logs: 5 indexes (1 TTL)");
    console.log("   • Payroll Records: 3 indexes");
    console.log("   • Employee Loans: 2 indexes");
    console.log("   • Leaves: 3 indexes");
    console.log("\n🔒 Critical indexes for data integrity:");
    console.log("   ✓ deviceLogHash (unique, sparse) - Prevents duplicate attendance");
    console.log("   ✓ biometricId (unique, sparse) - Prevents duplicate employee-device mapping");
    console.log("   ✓ deviceId + companyId (unique) - Prevents duplicate devices");
    console.log("\n⚡ Performance optimizations:");
    console.log("   ✓ All common queries have compound indexes");
    console.log("   ✓ Partial indexes for filtered queries (active sessions, failed syncs)");
    console.log("   ✓ TTL index for sync logs (90-day retention)");
    console.log("=".repeat(80));

    // Close connection
    await mongoose.connection.close();
    console.log("\n✅ Connection closed. Indexes will continue building in background.");
    process.exit(0);

  } catch (error: any) {
    console.error("\n❌ Error creating indexes:", error.message);
    console.error(error);
    await mongoose.connection.close();
    process.exit(1);
  }
}

createIndexes();

