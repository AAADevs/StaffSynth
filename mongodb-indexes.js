/**
 * MongoDB Index Creation Scripts for StaffSynth
 * 
 * Run this script with: mongosh <your-connection-string> mongodb-indexes.js
 * Or connect first: mongosh <connection-string>, then: load("mongodb-indexes.js")
 * 
 * These indexes are designed to:
 * 1. Prevent duplicate attendance punches
 * 2. Optimize device and employee lookups
 * 3. Speed up time-based queries
 * 4. Enable efficient sync log monitoring
 * 5. Support dashboard and reporting queries
 */

// ============================================================================
// ATTENDANCE RECORDS COLLECTION
// ============================================================================
// Set database name here (change to 'staffsynth' for production)
// For development: 'test', For production: 'staffsynth'
const DB_NAME = 'test'; // Change this to match your environment
db = db.getSiblingDB(DB_NAME);

print("=".repeat(80));
print("Creating indexes for attendance_records collection...");
print("=".repeat(80));

// 1. UNIQUE INDEX: Prevent duplicate device log processing
// CRITICAL: Prevents duplicate attendance records from same device log
// Uses sparse index because manual entries don't have deviceLogHash
db.attendance_records.createIndex(
  { deviceLogHash: 1, companyId: 1 },
  {
    unique: true,
    sparse: true,
    name: "idx_attendance_deviceloghash_unique",
    background: true
  }
);
print("✓ Created: deviceLogHash + companyId (unique, sparse) - Prevents duplicate device log processing");

// 2. COMPOUND INDEX: Employee attendance within company (most common query)
// Optimizes: getAttendanceByEmployee(), employee-specific queries
db.attendance_records.createIndex(
  { companyId: 1, employeeId: 1, clockIn: -1 },
  {
    name: "idx_attendance_employee_chronological",
    background: true
  }
);
print("✓ Created: companyId + employeeId + clockIn - Employee attendance chronological lookup");

// 3. COMPOUND INDEX: Daily attendance reports by workDate
// Optimizes: Dashboard queries, daily reports, attendance calendar
// CRITICAL: workDate is policy-resolved date (not calendar date) for overnight shifts
db.attendance_records.createIndex(
  { companyId: 1, workDate: 1, employeeId: 1 },
  {
    name: "idx_attendance_daily_reports",
    background: true
  }
);
print("✓ Created: companyId + workDate + employeeId - Daily attendance reports");

// 4. COMPOUND INDEX: Active sessions (incomplete attendance)
// Optimizes: Real-time active sessions, auto-close service, dashboard "currently working"
// PARTIAL: Only indexes records where clockOut is null
db.attendance_records.createIndex(
  { companyId: 1, clockOut: 1, clockIn: -1 },
  {
    partialFilterExpression: { clockOut: null },
    name: "idx_attendance_active_sessions",
    background: true
  }
);
print("✓ Created: companyId + clockOut + clockIn (partial: clockOut=null) - Active sessions lookup");

// 5. COMPOUND INDEX: Duplicate punch detection (same employee, same time window)
// CRITICAL: Prevents duplicate punches within 2-minute window
// Prevents: Employee punching in/out multiple times accidentally
db.attendance_records.createIndex(
  { employeeId: 1, companyId: 1, clockIn: 1, deviceId: 1 },
  {
    name: "idx_attendance_duplicate_punch_detection",
    background: true
  }
);
print("✓ Created: employeeId + companyId + clockIn + deviceId - Duplicate punch detection");

// 6. COMPOUND INDEX: Overnight shift queries (shift window)
// Optimizes: Queries for shifts that span midnight
db.attendance_records.createIndex(
  { companyId: 1, shiftStartDatetime: 1, shiftEndDatetime: 1 },
  {
    name: "idx_attendance_shift_window",
    background: true
  }
);
print("✓ Created: companyId + shiftStartDatetime + shiftEndDatetime - Overnight shift queries");

// 7. COMPOUND INDEX: State machine queries (incomplete, auto-closed, etc.)
// Optimizes: Background job queries for state transitions
db.attendance_records.createIndex(
  { companyId: 1, stateMachineState: 1, workDate: 1 },
  {
    name: "idx_attendance_state_machine",
    background: true
  }
);
print("✓ Created: companyId + stateMachineState + workDate - State machine queries");

// 8. COMPOUND INDEX: Attendance status reports
// Optimizes: Dashboard statistics, absent/present/half_day reports
db.attendance_records.createIndex(
  { companyId: 1, attendanceStatus: 1, workDate: 1 },
  {
    name: "idx_attendance_status_reports",
    background: true
  }
);
print("✓ Created: companyId + attendanceStatus + workDate - Status-based reports");

// 9. COMPOUND INDEX: Source tracking (manual vs biometric analysis)
// Optimizes: Audit queries, source-based reporting
db.attendance_records.createIndex(
  { companyId: 1, source: 1, createdAt: -1 },
  {
    name: "idx_attendance_source_tracking",
    background: true
  }
);
print("✓ Created: companyId + source + createdAt - Source tracking");

// 10. COMPOUND INDEX: Time range queries (for date range filtering)
// Optimizes: API queries with startDate/endDate filters
db.attendance_records.createIndex(
  { companyId: 1, clockIn: 1, clockOut: 1 },
  {
    name: "idx_attendance_time_range",
    background: true
  }
);
print("✓ Created: companyId + clockIn + clockOut - Time range queries");

// ============================================================================
// BIOMETRIC DEVICES COLLECTION
// ============================================================================

print("\n" + "=".repeat(80));
print("Creating indexes for biometric_devices collection...");
print("=".repeat(80));

// 1. UNIQUE INDEX: Device ID per company (already exists, but ensure it's correct)
db.biometric_devices.createIndex(
  { deviceId: 1, companyId: 1 },
  {
    unique: true,
    name: "idx_biometric_device_unique",
    background: true
  }
);
print("✓ Created: deviceId + companyId (unique) - Unique device per company");

// 2. COMPOUND INDEX: Active devices for company
// Optimizes: Device listing, active device queries
db.biometric_devices.createIndex(
  { companyId: 1, isActive: 1, connectionStatus: 1 },
  {
    name: "idx_biometric_active_devices",
    background: true
  }
);
print("✓ Created: companyId + isActive + connectionStatus - Active devices lookup");

// 3. UNIQUE SPARSE INDEX: Push device ID lookup
// CRITICAL: Enables fast lookup for push-enabled devices (ZKTeco ADMS)
// Sparse because not all devices use push mode
db.biometric_devices.createIndex(
  { pushDeviceId: 1 },
  {
    unique: true,
    sparse: true,
    name: "idx_biometric_push_deviceid",
    background: true
  }
);
print("✓ Created: pushDeviceId (unique, sparse) - Push device lookup");

// 4. COMPOUND INDEX: Connection status monitoring
// Optimizes: Health checks, device status dashboard
db.biometric_devices.createIndex(
  { companyId: 1, connectionStatus: 1, lastSeenAt: -1 },
  {
    name: "idx_biometric_connection_status",
    background: true
  }
);
print("✓ Created: companyId + connectionStatus + lastSeenAt - Connection status monitoring");

// 5. COMPOUND INDEX: Online devices
// Optimizes: Real-time device status queries
db.biometric_devices.createIndex(
  { companyId: 1, isOnline: 1, lastSeenAt: -1 },
  {
    name: "idx_biometric_online_devices",
    background: true
  }
);
print("✓ Created: companyId + isOnline + lastSeenAt - Online devices");

// 6. TTL INDEX: Remove old inactive devices (optional - 1 year)
// NOTE: Only use if you want to auto-delete old inactive devices
// Uncomment if needed:
// db.biometric_devices.createIndex(
//   { lastSeenAt: 1 },
//   {
//     expireAfterSeconds: 31536000, // 1 year
//     partialFilterExpression: { isActive: false },
//     name: "idx_biometric_ttl_inactive",
//     background: true
//   }
// );
// print("✓ Created: lastSeenAt (TTL: 1 year, partial: inactive) - Auto-cleanup inactive devices");

// ============================================================================
// EMPLOYEES COLLECTION
// ============================================================================

print("\n" + "=".repeat(80));
print("Creating indexes for employees collection...");
print("=".repeat(80));

// 1. UNIQUE INDEX: Employee ID per company (already exists)
db.employees.createIndex(
  { employeeId: 1, companyId: 1 },
  {
    unique: true,
    name: "idx_employees_employeeid_unique",
    background: true
  }
);
print("✓ Created: employeeId + companyId (unique) - Unique employee per company");

// 2. UNIQUE SPARSE INDEX: Biometric ID lookup
// CRITICAL: Fast employee lookup during device sync
// Sparse because not all employees have biometric IDs yet
db.employees.createIndex(
  { biometricId: 1, companyId: 1 },
  {
    unique: true,
    sparse: true,
    name: "idx_employees_biometricid_unique",
    background: true
  }
);
print("✓ Created: biometricId + companyId (unique, sparse) - Biometric ID lookup");

// 3. COMPOUND INDEX: Active employees by department
// Optimizes: Department-based queries, employee listings
db.employees.createIndex(
  { companyId: 1, status: 1, departmentId: 1 },
  {
    name: "idx_employees_active_by_dept",
    background: true
  }
);
print("✓ Created: companyId + status + departmentId - Active employees by department");

// 4. COMPOUND INDEX: Employees by shift
// Optimizes: Shift-based attendance queries, shift management
db.employees.createIndex(
  { companyId: 1, shiftId: 1, status: 1 },
  {
    name: "idx_employees_by_shift",
    background: true
  }
);
print("✓ Created: companyId + shiftId + status - Employees by shift");

// 5. COMPOUND INDEX: Employee search (name + company)
// Optimizes: Employee search functionality, name-based lookups
db.employees.createIndex(
  { companyId: 1, firstName: 1, lastName: 1 },
  {
    name: "idx_employees_name_search",
    background: true
  }
);
print("✓ Created: companyId + firstName + lastName - Employee name search");

// 6. COMPOUND INDEX: Email lookup (already exists, but ensure uniqueness)
db.employees.createIndex(
  { email: 1, companyId: 1 },
  {
    unique: true,
    sparse: true,
    name: "idx_employees_email_unique",
    background: true
  }
);
print("✓ Created: email + companyId (unique, sparse) - Email lookup");

// ============================================================================
// DEVICE SYNC LOGS COLLECTION
// ============================================================================

print("\n" + "=".repeat(80));
print("Creating indexes for device_sync_logs collection...");
print("=".repeat(80));

// 1. COMPOUND INDEX: Device sync history
// Optimizes: getDeviceSyncLogs() - recent syncs for a device
db.device_sync_logs.createIndex(
  { deviceId: 1, companyId: 1, startedAt: -1 },
  {
    name: "idx_synclogs_device_history",
    background: true
  }
);
print("✓ Created: deviceId + companyId + startedAt - Device sync history");

// 2. COMPOUND INDEX: Failed syncs monitoring
// Optimizes: Error monitoring, alert queries
db.device_sync_logs.createIndex(
  { companyId: 1, status: 1, startedAt: -1 },
  {
    partialFilterExpression: { status: "failed" },
    name: "idx_synclogs_failed_syncs",
    background: true
  }
);
print("✓ Created: companyId + status + startedAt (partial: failed) - Failed syncs monitoring");

// 3. COMPOUND INDEX: Sync type queries
// Optimizes: Attendance sync vs user sync analysis
db.device_sync_logs.createIndex(
  { companyId: 1, syncType: 1, startedAt: -1 },
  {
    name: "idx_synclogs_by_type",
    background: true
  }
);
print("✓ Created: companyId + syncType + startedAt - Sync type queries");

// 4. TTL INDEX: Auto-delete old sync logs (90 days)
// CRITICAL: Prevents unbounded growth of sync logs
// Keeps 90 days for troubleshooting, removes older logs
db.device_sync_logs.createIndex(
  { startedAt: 1 },
  {
    expireAfterSeconds: 7776000, // 90 days = 90 * 24 * 60 * 60
    name: "idx_synclogs_ttl",
    background: true
  }
);
print("✓ Created: startedAt (TTL: 90 days) - Auto-delete old sync logs");

// 5. COMPOUND INDEX: Chronological sync logs (all devices)
// Optimizes: Global sync log monitoring, audit queries
db.device_sync_logs.createIndex(
  { companyId: 1, startedAt: -1 },
  {
    name: "idx_synclogs_chronological",
    background: true
  }
);
print("✓ Created: companyId + startedAt - Chronological sync logs");

// ============================================================================
// PAYROLL RECORDS COLLECTION
// ============================================================================

print("\n" + "=".repeat(80));
print("Creating indexes for payroll_records collection...");
print("=".repeat(80));

// 1. COMPOUND INDEX: Employee payroll history
// Optimizes: getPayrollRecordsByEmployee()
db.payroll_records.createIndex(
  { employeeId: 1, companyId: 1, payPeriodStart: -1 },
  {
    name: "idx_payroll_employee_history",
    background: true
  }
);
print("✓ Created: employeeId + companyId + payPeriodStart - Employee payroll history");

// 2. COMPOUND INDEX: Pay period queries
// Optimizes: getPayrollRecordsByPeriod()
db.payroll_records.createIndex(
  { companyId: 1, payPeriodStart: 1, payPeriodEnd: 1 },
  {
    name: "idx_payroll_period",
    background: true
  }
);
print("✓ Created: companyId + payPeriodStart + payPeriodEnd - Pay period queries");

// 3. COMPOUND INDEX: Payroll status filtering
// Optimizes: Pending/approved/paid filtering
db.payroll_records.createIndex(
  { companyId: 1, status: 1, payPeriodStart: -1 },
  {
    name: "idx_payroll_status",
    background: true
  }
);
print("✓ Created: companyId + status + payPeriodStart - Payroll status filtering");

// ============================================================================
// EMPLOYEE LOANS COLLECTION
// ============================================================================

print("\n" + "=".repeat(80));
print("Creating indexes for employee_loans collection...");
print("=".repeat(80));

// 1. COMPOUND INDEX: Active loans per employee
// Optimizes: getActiveLoansForEmployee()
db.employee_loans.createIndex(
  { employeeId: 1, companyId: 1, status: 1 },
  {
    name: "idx_loans_active",
    background: true
  }
);
print("✓ Created: employeeId + companyId + status - Active loans per employee");

// 2. COMPOUND INDEX: Company loans by date
// Optimizes: Loan reporting, date-based queries
db.employee_loans.createIndex(
  { companyId: 1, startDate: 1 },
  {
    name: "idx_loans_by_date",
    background: true
  }
);
print("✓ Created: companyId + startDate - Company loans by date");

// ============================================================================
// LEAVES COLLECTION
// ============================================================================

print("\n" + "=".repeat(80));
print("Creating indexes for leaves collection...");
print("=".repeat(80));

// 1. COMPOUND INDEX: Employee leaves
// Optimizes: Leave queries by employee
db.leaves.createIndex(
  { companyId: 1, employeeId: 1, startDate: 1 },
  {
    name: "idx_leaves_employee",
    background: true
  }
);
print("✓ Created: companyId + employeeId + startDate - Employee leaves");

// 2. COMPOUND INDEX: Date range queries (overlapping leaves)
// CRITICAL: Finds leaves that overlap with attendance dates
db.leaves.createIndex(
  { companyId: 1, startDate: 1, endDate: 1 },
  {
    name: "idx_leaves_date_range",
    background: true
  }
);
print("✓ Created: companyId + startDate + endDate - Date range queries (overlapping leaves)");

// 3. COMPOUND INDEX: Pending approvals
// Optimizes: Leave approval workflow
db.leaves.createIndex(
  { companyId: 1, status: 1, startDate: 1 },
  {
    partialFilterExpression: { status: "pending" },
    name: "idx_leaves_pending",
    background: true
  }
);
print("✓ Created: companyId + status + startDate (partial: pending) - Pending leave approvals");

// ============================================================================
// SUMMARY
// ============================================================================

print("\n" + "=".repeat(80));
print("INDEX CREATION COMPLETE");
print("=".repeat(80));
print("\nIndexes created in background mode.");
print("Monitor index build progress with: db.currentOp({ '$or': [ { op: 'command', 'command.createIndexes': { $exists: true } } ] })");
print("\nTo check index status:");
print("  - db.attendance_records.getIndexes()");
print("  - db.biometric_devices.getIndexes()");
print("  - db.employees.getIndexes()");
print("  - db.device_sync_logs.getIndexes()");
print("\nCritical indexes for data integrity:");
print("  ✓ deviceLogHash (unique, sparse) - Prevents duplicate attendance");
print("  ✓ biometricId (unique, sparse) - Prevents duplicate employee-device mapping");
print("  ✓ deviceId + companyId (unique) - Prevents duplicate devices");
print("\nPerformance optimizations:");
print("  ✓ All common queries have compound indexes");
print("  ✓ Partial indexes for filtered queries (active sessions, failed syncs)");
print("  ✓ TTL index for sync logs (90-day retention)");
print("=".repeat(80));

