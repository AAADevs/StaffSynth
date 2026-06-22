import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, integer, boolean, serial, time, index, jsonb, numeric, date, bigint } from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// Departments table
export const departments = pgTable("departments", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  description: text("description"),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Shifts table
export const shifts = pgTable("shifts", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  startTime: time("start_time").notNull(), // e.g., "09:00:00"
  endTime: time("end_time").notNull(), // e.g., "17:00:00"
  crossesMidnight: boolean("crosses_midnight").default(false), // true if shift spans two calendar days (e.g., 7 PM → 4 AM)
  daysOfWeek: text("days_of_week").array().notNull(), // ["monday", "tuesday", "wednesday", ...]
  description: text("description"),
  clockInLateMargin: integer("clock_in_late_margin").default(0), // Minutes allowed for late clock-in
  clockOutEarlyMargin: integer("clock_out_early_margin").default(0), // Minutes allowed for early clock-out
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Employees table
export const employees = pgTable("employees", {
  id: serial("id").primaryKey(),
  employeeId: varchar("employee_id", { length: 50 }).notNull().unique(),
  firstName: text("first_name").notNull(),
  lastName: text("last_name").notNull(),
  email: text("email").notNull().unique(),
  phone: varchar("phone", { length: 20 }),
  departmentId: integer("department_id").references(() => departments.id),
  shiftId: integer("shift_id").references(() => shifts.id),
  position: text("position"),
  status: text("status").notNull().default("active"), // active, inactive, on_leave
  biometricId: varchar("biometric_id", { length: 50 }), // ZKTeco device user ID
  photoUrl: text("photo_url"),
  // Payroll fields
  basicSalary: numeric("basic_salary", { precision: 10, scale: 2 }).default("0"), // Base monthly salary
  medicalAllowance: numeric("medical_allowance", { precision: 10, scale: 2 }).default("0"), // Monthly medical allowance
  transportationAllowance: numeric("transportation_allowance", { precision: 10, scale: 2 }).default("0"), // Monthly transportation allowance
  hourlyRate: numeric("hourly_rate", { precision: 10, scale: 2 }), // Hourly wage rate (for hourly employees)
  overtimeHourlyRate: numeric("overtime_hourly_rate", { precision: 10, scale: 2 }), // Overtime hourly rate (for hourly employees, optional)
  monthlySalary: numeric("monthly_salary", { precision: 10, scale: 2 }), // Fixed monthly salary (deprecated - use basicSalary + allowances)
  salaryType: text("salary_type").default("MONTHLY"), // "MONTHLY" or "HOURLY" (uppercase)
  overtimeRate: numeric("overtime_rate", { precision: 10, scale: 2 }).default("1.5"), // Overtime multiplier (e.g., 1.5x)
  overtimeEligible: boolean("overtime_eligible").default(false).notNull(), // Whether employee is assigned overtime eligibility
  monthlyTaxDeduction: numeric("monthly_tax_deduction", { precision: 10, scale: 2 }), // Optional monthly tax deduction (if empty, auto-calculated)
  isExemptEmployee: boolean("is_exempt_employee").default(false).notNull(), // Whether employee is exempt from overtime (managers default to true)
  currency: varchar("currency", { length: 3 }).default("PKR").notNull(), // Currency code: USD, PKR, AED, EUR
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Attendance records table
export const attendanceRecords = pgTable("attendance_records", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id").references(() => employees.id).notNull(),
  clockIn: timestamp("clock_in").notNull(),
  clockOut: timestamp("clock_out"),
  shiftStartDatetime: timestamp("shift_start_datetime"), // Calculated shift start based on policy
  shiftEndDatetime: timestamp("shift_end_datetime"), // Calculated shift end based on policy
  workDate: date("work_date"), // Policy-resolved work date (not calendar date)
  source: text("source").default("biometric"), // biometric, system, manual - explicit source tracking
  isAdjusted: boolean("is_adjusted").default(false), // Explicit flag for adjusted records
  overriddenByBiometric: boolean("overridden_by_biometric").default(false), // Flag: manual record overridden by biometric attendance
  autoClosedReason: text("auto_closed_reason"), // Reason for auto-closing (e.g., "MANUAL_OVERRIDE_CUTOFF", "SHIFT_END_GRACE_PERIOD")
  isOverride: boolean("is_override").default(false), // Flag indicating this is an override record
  deviceId: varchar("device_id", { length: 50 }),
  deviceLogHash: varchar("device_log_hash", { length: 255 }), // Unique hash for device log to prevent duplicates
  notes: text("notes"),
  auditMetadata: jsonb("audit_metadata"), // Structured audit data
  payrollLocked: boolean("payroll_locked").default(false), // Lock record from biometric/manual updates when payroll is processed
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// AttendanceDay table - Single clean data model per (companyId, employeeId, workDate)
// CRITICAL: Only ONE AttendanceDay may exist per (companyId, employeeId, workDate)
export const attendanceDays = pgTable("attendance_days", {
  id: serial("id").primaryKey(),
  companyId: varchar("company_id", { length: 255 }).notNull(),
  employeeId: integer("employee_id").references(() => employees.id).notNull(),
  workDate: date("work_date").notNull(), // Date-only, start of day
  
  // Time tracking
  clockIn: timestamp("clock_in"), // Nullable
  clockOut: timestamp("clock_out"), // Nullable
  workMinutes: integer("work_minutes").default(0),
  
  // Status
  status: text("status").notNull().default("absent"), // present, absent, halfday, leave
  
  // Source
  source: text("source").notNull().default("manual"), // biometric, manual
  
  // Optional device tracking
  deviceId: varchar("device_id", { length: 50 }),
  
  // Locking
  isLocked: boolean("is_locked").default(false),
  
  // Timestamps
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  // CRITICAL: Unique index ensures one AttendanceDay per (companyId, employeeId, workDate)
  sql`UNIQUE(${table.companyId}, ${table.employeeId}, ${table.workDate})`,
  index("IDX_attendance_days_company_employee").on(table.companyId, table.employeeId),
  index("IDX_attendance_days_work_date").on(table.workDate),
  index("IDX_attendance_days_status").on(table.status),
]);

// Attendance state transitions audit table
export const attendanceStateTransitions = pgTable("attendance_state_transitions", {
  id: serial("id").primaryKey(),
  attendanceRecordId: integer("attendance_record_id").references(() => attendanceRecords.id).notNull(),
  fromState: text("from_state"), // Nullable for initial state
  toState: text("to_state").notNull(),
  transitionReason: text("transition_reason").notNull(), // clock_in, clock_out, auto_absent, manual_edit, auto_close, leave_approved, policy_skip
  triggeredBy: text("triggered_by").notNull(), // user_id or "system"
  triggeredByRole: text("triggered_by_role"), // Optional role
  recordSnapshotBefore: jsonb("record_snapshot_before"), // Full record before transition
  recordSnapshotAfter: jsonb("record_snapshot_after"), // Full record after transition
  metadata: jsonb("metadata"), // Additional context
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Attendance override requests table - tracks ABSENT → LEAVE conversion requests
export const attendanceOverrideRequests = pgTable("attendance_override_requests", {
  id: serial("id").primaryKey(),
  attendanceRecordId: integer("attendance_record_id").references(() => attendanceRecords.id).notNull(),
  companyId: varchar("company_id", { length: 255 }).notNull(),
  employeeId: integer("employee_id").references(() => employees.id).notNull(),
  fromStatus: text("from_status").notNull(), // "absent"
  toStatus: text("to_status").notNull(), // "paid_leave"
  requestedBy: text("requested_by").notNull(), // User ID of admin who requested
  requestedByRole: text("requested_by_role").notNull(), // "admin"
  requestReason: text("request_reason").notNull(), // Reason for conversion request
  status: text("status").notNull().default("pending"), // "pending", "approved", "rejected"
  approvedBy: text("approved_by"), // User ID of super_admin who approved/rejected
  approvedByRole: text("approved_by_role"), // "super_admin"
  approvalReason: text("approval_reason"), // Reason for approval/rejection
  approvedAt: timestamp("approved_at"), // When approved/rejected
  metadata: jsonb("metadata"), // Additional context
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("IDX_override_requests_attendance_record").on(table.attendanceRecordId),
  index("IDX_override_requests_company").on(table.companyId),
  index("IDX_override_requests_status").on(table.status),
]);

// Leaves and holidays table
export const leaves = pgTable("leaves", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id").references(() => employees.id),
  companyId: varchar("company_id", { length: 255 }).notNull(),
  startDate: timestamp("start_date").notNull(),
  endDate: timestamp("end_date").notNull(),
  type: varchar("type", { length: 20 }).notNull().default("leave"), // "leave" or "holiday"
  status: varchar("status", { length: 20 }).notNull().default("approved"), // "approved", "pending", "rejected"
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Biometric devices table - comprehensive device configuration
export const biometricDevices = pgTable("biometric_devices", {
  id: serial("id").primaryKey(),
  // Device Identification
  deviceName: text("device_name").notNull(), // User-friendly label
  deviceId: varchar("device_id", { length: 100 }).notNull().unique(), // Unique device identifier
  deviceModel: varchar("device_model", { length: 50 }).notNull(), // e.g., X628, F7, ZK4500
  deviceType: varchar("device_type", { length: 50 }).default("ZKTeco"), // ZKTeco, Suprema, etc.
  
  // Connectivity
  connectionType: varchar("connection_type", { length: 20 }).default("Ethernet"), // Ethernet, USB, Serial
  ipAddress: varchar("ip_address", { length: 50 }),
  domainName: varchar("domain_name", { length: 255 }), // Domain name for device connection
  gatewayIp: varchar("gateway_ip", { length: 50 }),
  dhcpEnabled: boolean("dhcp_enabled").default(false),
  port: integer("port").notNull().default(4370),
  protocol: varchar("protocol", { length: 20 }).default("TCP/IP"), // TCP/IP, UDP, HTTP
  timeout: integer("timeout").default(10000), // milliseconds
  retryCount: integer("retry_count").default(3),
  retryDelay: integer("retry_delay").default(1000), // milliseconds
  
  // Authentication & Security
  adminUsername: varchar("admin_username", { length: 50 }),
  adminPassword: varchar("admin_password", { length: 255 }), // Encrypted
  passcode: varchar("passcode", { length: 255 }), // Device passcode
  passcodeEnabled: boolean("passcode_enabled").default(false), // Enable/disable passcode authentication
  authenticationKey: text("authentication_key"), // For secure handshake
  encryptionEnabled: boolean("encryption_enabled").default(false),
  
  // Data Synchronization
  syncMode: varchar("sync_mode", { length: 20 }).default("scheduled"), // realtime, scheduled, manual
  syncInterval: integer("sync_interval").default(300), // seconds (5 minutes default)
  syncFingerprints: boolean("sync_fingerprints").default(true),
  syncFaceTemplates: boolean("sync_face_templates").default(false),
  syncCardTemplates: boolean("sync_card_templates").default(false),
  syncAttendanceLogs: boolean("sync_attendance_logs").default(true),
  lastSyncAt: timestamp("last_sync_at"),
  lastSyncStatus: varchar("last_sync_status", { length: 20 }), // success, failed, partial
  lastSyncError: text("last_sync_error"),
  conflictResolution: varchar("conflict_resolution", { length: 20 }).default("server_wins"), // server_wins, device_wins, merge
  
  // Device Status
  isOnline: boolean("is_online").default(false),
  isActive: boolean("is_active").default(true), // Enable/disable device
  lastSeenAt: timestamp("last_seen_at"),
  connectionStatus: varchar("connection_status", { length: 20 }).default("disconnected"), // connected, disconnected, error
  
  // Device Information
  firmwareVersion: text("firmware_version"),
  serialNumber: varchar("serial_number", { length: 100 }),
  location: text("location"), // Physical location
  branch: text("branch"), // Branch/office name (text field)
  branchId: integer("branch_id"), // Link to branch/office (legacy, kept for compatibility)
  departmentId: integer("department_id").references(() => departments.id), // Link to department
  
  // Device Capabilities
  maxUserCapacity: integer("max_user_capacity").default(1000),
  supportsFaceRecognition: boolean("supports_face_recognition").default(false),
  supportsCardReader: boolean("supports_card_reader").default(false),
  supportsPassword: boolean("supports_password").default(false),
  supportsAntiPassback: boolean("supports_anti_passback").default(false),
  
  // Time & Access Settings
  timezone: varchar("timezone", { length: 50 }).default("UTC"),
  allowedShifts: text("allowed_shifts").array(), // Array of shift IDs
  accessControlEnabled: boolean("access_control_enabled").default(false),
  
  // Remote Access Control
  allowRemoteAdminAccess: boolean("allow_remote_admin_access").default(false), // Allow admin/super_admin remote access
  lastRemoteAccessAt: timestamp("last_remote_access_at"), // Last remote access timestamp
  lastRemoteAccessBy: varchar("last_remote_access_by", { length: 255 }), // User ID who last accessed remotely
  
  // Metadata
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Device sync logs table - track synchronization operations
export const deviceSyncLogs = pgTable("device_sync_logs", {
  id: serial("id").primaryKey(),
  deviceId: integer("device_id").references(() => biometricDevices.id).notNull(),
  syncType: varchar("sync_type", { length: 50 }).notNull(), // users, attendance, templates
  status: varchar("status", { length: 20 }).notNull(), // success, failed, partial
  recordsProcessed: integer("records_processed").default(0),
  recordsCreated: integer("records_created").default(0),
  recordsUpdated: integer("records_updated").default(0),
  recordsFailed: integer("records_failed").default(0),
  errorMessage: text("error_message"),
  startedAt: timestamp("started_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
  duration: integer("duration"), // milliseconds
});

// WhatsApp integration configuration (Meta Cloud API)
export const whatsappIntegrations = pgTable("whatsapp_integrations", {
  id: bigint("id", { mode: "number" }).primaryKey(),
  companyId: bigint("company_id", { mode: "number" }),
  enabled: boolean("enabled").default(false),
  provider: varchar("provider", { length: 20 }).default("meta"),
  phoneNumber: varchar("phone_number", { length: 20 }),
  groupJid: varchar("group_jid", { length: 120 }),
  notifyClockIn: boolean("notify_clock_in").default(true),
  notifyClockOut: boolean("notify_clock_out").default(true),
  notifyMissed: boolean("notify_missed").default(true),
  templateApproved: boolean("template_approved").default(false),
  accessToken: text("access_token"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// WhatsApp message logs
export const whatsappMessageLogs = pgTable("whatsapp_message_logs", {
  id: bigint("id", { mode: "number" }).primaryKey(),
  companyId: bigint("company_id", { mode: "number" }),
  eventType: varchar("event_type", { length: 50 }).notNull(),
  payload: jsonb("payload"),
  apiResponse: jsonb("api_response"),
  status: varchar("status", { length: 20 }).notNull(),
  retries: integer("retries").default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Device status table - track ZKTeco device connection (legacy, kept for compatibility)
export const deviceStatus = pgTable("device_status", {
  id: serial("id").primaryKey(),
  deviceId: varchar("device_id", { length: 50 }).notNull().unique(),
  deviceName: text("device_name").notNull(),
  ipAddress: varchar("ip_address", { length: 50 }).notNull(),
  port: integer("port").notNull(),
  isOnline: boolean("is_online").default(false),
  lastSync: timestamp("last_sync"),
  firmwareVersion: text("firmware_version"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Session storage table - required for Crossway Consulting Auth
export const sessions = pgTable(
  "sessions",
  {
    sid: varchar("sid").primaryKey(),
    sess: jsonb("sess").notNull(),
    expire: timestamp("expire").notNull(),
  },
  (table) => [index("IDX_session_expire").on(table.expire)],
);

// Users table - Crossway Consulting Auth + HR-specific fields
export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`), // User ID from authentication claims
  email: varchar("email").unique(),
  firstName: varchar("first_name"),
  lastName: varchar("last_name"),
  profileImageUrl: varchar("profile_image_url"),
  password: varchar("password"), // Optional: for local password management
  role: text("role").notNull().default("user"), // 'super_admin', 'admin', 'user' (legacy, kept for backward compatibility)
  employeeId: integer("employee_id").references(() => employees.id), // Link to employee record if user is an employee
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Roles table - Custom roles for RBAC
export const roles = pgTable("roles", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 100 }).notNull().unique(),
  description: text("description"),
  isSystem: boolean("is_system").default(false).notNull(), // System roles cannot be deleted
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Permissions table - Page/module permissions
export const permissions = pgTable("permissions", {
  id: serial("id").primaryKey(),
  resource: varchar("resource", { length: 100 }).notNull(), // e.g., "employees", "departments", "dashboard"
  action: varchar("action", { length: 50 }).notNull(), // "view", "create", "edit", "delete"
  description: text("description"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Role Permissions - Many-to-many relationship
export const rolePermissions = pgTable("role_permissions", {
  id: serial("id").primaryKey(),
  roleId: integer("role_id").references(() => roles.id, { onDelete: "cascade" }).notNull(),
  permissionId: integer("permission_id").references(() => permissions.id, { onDelete: "cascade" }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("IDX_role_permissions_role").on(table.roleId),
  index("IDX_role_permissions_permission").on(table.permissionId),
  // Unique constraint to prevent duplicate role-permission pairs
  sql`UNIQUE(${table.roleId}, ${table.permissionId})`,
]);

// User Roles - Many-to-many relationship (users can have multiple roles)
export const userRoles = pgTable("user_roles", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id", { length: 255 }).references(() => users.id, { onDelete: "cascade" }).notNull(),
  roleId: integer("role_id").references(() => roles.id, { onDelete: "cascade" }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("IDX_user_roles_user").on(table.userId),
  index("IDX_user_roles_role").on(table.roleId),
  // Unique constraint to prevent duplicate user-role pairs
  sql`UNIQUE(${table.userId}, ${table.roleId})`,
]);

// Subscriptions table - track user subscription plans and trial periods
export const subscriptions = pgTable("subscriptions", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull().references(() => users.id),
  planType: text("plan_type").notNull().default("trial"), // "trial" or "paid"
  status: text("status").notNull().default("active"), // "active", "expired", "cancelled"
  startDate: timestamp("start_date").notNull().defaultNow(),
  expiryDate: timestamp("expiry_date").notNull(), // 3 days for trial, 30 days for paid
  monthlyPrice: numeric("monthly_price", { precision: 10, scale: 2 }).default("0"), // $5.00 for paid plans
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Payroll records table - track monthly salary calculations
export const payrollRecords = pgTable("payroll_records", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id").references(() => employees.id).notNull(),
  payPeriodStart: date("pay_period_start").notNull(),
  payPeriodEnd: date("pay_period_end").notNull(),
  // Hours worked
  regularHours: numeric("regular_hours", { precision: 10, scale: 2 }).notNull(),
  overtimeHours: numeric("overtime_hours", { precision: 10, scale: 2 }).default("0"),
  totalHours: numeric("total_hours", { precision: 10, scale: 2 }).notNull(),
  // Salary components
  basicSalary: numeric("basic_salary", { precision: 10, scale: 2 }).notNull(), // Base monthly salary
  medicalAllowance: numeric("medical_allowance", { precision: 10, scale: 2 }).default("0"), // Medical allowance
  transportationAllowance: numeric("transportation_allowance", { precision: 10, scale: 2 }).default("0"), // Transportation allowance
  // Hours-based pay
  regularPay: numeric("regular_pay", { precision: 10, scale: 2 }).default("0"), // Pay based on regular hours
  overtimePay: numeric("overtime_pay", { precision: 10, scale: 2 }).default("0"), // Pay based on overtime hours
  // Calculated totals
  grossSalary: numeric("gross_salary", { precision: 10, scale: 2 }).notNull(), // Basic + Allowances + Hours pay
  taxDeduction: numeric("tax_deduction", { precision: 10, scale: 2 }).default("0"), // Tax amount
  loanDeduction: numeric("loan_deduction", { precision: 10, scale: 2 }).default("0"), // Loan repayment amount
  advanceDeduction: numeric("advance_deduction", { precision: 10, scale: 2 }).default("0"), // Advance salary deduction
  netSalary: numeric("net_salary", { precision: 10, scale: 2 }).notNull(), // Gross - Tax - Loan - Advance (final amount)
  totalPay: numeric("total_pay", { precision: 10, scale: 2 }).notNull(), // Deprecated - use netSalary
  currency: varchar("currency", { length: 3 }).default("USD").notNull(), // Currency code: USD, PKR, AED, EUR
  status: text("status").notNull().default("pending"), // pending, approved, paid
  isLegacy: boolean("is_legacy").notNull().default(false), // Legacy payroll records (old system)
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Payroll periods table - track payroll periods
export const payrollPeriods = pgTable("payroll_periods", {
  id: serial("id").primaryKey(),
  companyId: varchar("company_id", { length: 255 }).notNull(),
  periodStart: date("period_start").notNull(),
  periodEnd: date("period_end").notNull(),
  status: text("status").notNull().default("draft"), // draft, processing, approved, locked
  approvedAt: timestamp("approved_at"),
  approvedBy: varchar("approved_by", { length: 255 }), // User ID who approved
  lockedAt: timestamp("locked_at"), // When period was locked (immutable after this)
  lockedBy: varchar("locked_by", { length: 255 }), // User ID who locked
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  // Unique constraint: one period per company per date range
  sql`UNIQUE(${table.companyId}, ${table.periodStart}, ${table.periodEnd})`,
  index("IDX_payroll_periods_company").on(table.companyId),
  index("IDX_payroll_periods_status").on(table.status),
]);

// Payroll entries table - individual employee payroll entries per period
export const payrollEntries = pgTable("payroll_entries", {
  id: serial("id").primaryKey(),
  payrollPeriodId: integer("payroll_period_id").references(() => payrollPeriods.id).notNull(),
  companyId: varchar("company_id", { length: 255 }).notNull(),
  employeeId: integer("employee_id").references(() => employees.id).notNull(),
  
  // Snapshot hash for immutability verification
  snapshotHash: varchar("snapshot_hash", { length: 255 }).notNull(), // SHA-256 hash of snapshot JSON
  
  // Payroll calculation results (from PayrollCalculation)
  baseSalary: numeric("base_salary", { precision: 10, scale: 2 }).default("0"),
  regularPay: numeric("regular_pay", { precision: 10, scale: 2 }).default("0"),
  overtimePay: numeric("overtime_pay", { precision: 10, scale: 2 }).default("0"),
  medicalAllowance: numeric("medical_allowance", { precision: 10, scale: 2 }).default("0"),
  transportationAllowance: numeric("transportation_allowance", { precision: 10, scale: 2 }).default("0"),
  absentDeduction: numeric("absent_deduction", { precision: 10, scale: 2 }).default("0"),
  grossPay: numeric("gross_pay", { precision: 10, scale: 2 }).notNull(),
  
  // Additional deductions (tax, loans, advances)
  taxDeduction: numeric("tax_deduction", { precision: 10, scale: 2 }).default("0"),
  loanDeduction: numeric("loan_deduction", { precision: 10, scale: 2 }).default("0"),
  advanceDeduction: numeric("advance_deduction", { precision: 10, scale: 2 }).default("0"),
  netPay: numeric("net_pay", { precision: 10, scale: 2 }).notNull(),
  
  // Metadata
  currency: varchar("currency", { length: 3 }).default("PKR").notNull(),
  calculationType: text("calculation_type").notNull(), // MONTHLY, HOURLY, EXEMPT
  appliedRules: jsonb("applied_rules"), // Array of rule strings
  
  // Snapshot data (stored for reference, but hash is the source of truth)
  snapshotData: jsonb("snapshot_data"), // Full PayrollSnapshot JSON
  
  // Status and audit
  status: text("status").notNull().default("draft"), // draft, approved, paid
  isLegacy: boolean("is_legacy").notNull().default(false), // Legacy payroll records (old system)
  calculatedAt: timestamp("calculated_at").defaultNow().notNull(),
  calculatedBy: varchar("calculated_by", { length: 255 }), // User ID who calculated
  approvedAt: timestamp("approved_at"),
  approvedBy: varchar("approved_by", { length: 255 }), // User ID who approved
  paidAt: timestamp("paid_at"),
  paidBy: varchar("paid_by", { length: 255 }), // User ID who marked as paid
  notes: text("notes"),
  
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  // CRITICAL: Unique constraint ensures one entry per employee per period
  sql`UNIQUE(${table.payrollPeriodId}, ${table.employeeId})`,
  index("IDX_payroll_entries_period").on(table.payrollPeriodId),
  index("IDX_payroll_entries_employee").on(table.employeeId),
  index("IDX_payroll_entries_company").on(table.companyId),
  index("IDX_payroll_entries_status").on(table.status),
  index("IDX_payroll_entries_snapshot_hash").on(table.snapshotHash),
]);

// Payroll override requests table - tracks compensation requests (absent days → paid leave in payroll)
export const payrollOverrideRequests = pgTable("payroll_override_requests", {
  id: serial("id").primaryKey(),
  payrollEntryId: integer("payroll_entry_id").references(() => payrollEntries.id).notNull(),
  companyId: varchar("company_id", { length: 255 }).notNull(),
  employeeId: integer("employee_id").references(() => employees.id).notNull(),
  
  // Override Details
  fromAbsentDays: integer("from_absent_days").notNull(), // Number of absent days to convert
  toLeaveDays: integer("to_leave_days").notNull(), // Number of leave days to add
  
  // Request Details
  requestedBy: varchar("requested_by", { length: 255 }).notNull(), // User ID of admin
  requestedByRole: varchar("requested_by_role", { length: 50 }).notNull(), // "admin"
  requestReason: text("request_reason").notNull(), // Reason for compensation request
  
  // Approval Details
  status: text("status").notNull().default("pending"), // "pending", "approved", "rejected"
  approvedBy: varchar("approved_by", { length: 255 }), // User ID of super_admin
  approvedByRole: varchar("approved_by_role", { length: 50 }), // "super_admin"
  approvalReason: text("approval_reason"), // Reason for approval/rejection
  approvedAt: timestamp("approved_at"), // When approved/rejected
  
  // Metadata
  metadata: jsonb("metadata"), // Additional context (original snapshot data, etc.)
  
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("IDX_payroll_override_requests_entry").on(table.payrollEntryId),
  index("IDX_payroll_override_requests_company").on(table.companyId),
  index("IDX_payroll_override_requests_status").on(table.status),
  index("IDX_payroll_override_requests_employee").on(table.employeeId),
]);

// Employee loans table - track employee loans and repayments
export const employeeLoans = pgTable("employee_loans", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id").references(() => employees.id).notNull(),
  loanType: text("loan_type").notNull().default("loan"), // "loan" or "advance"
  totalAmount: numeric("total_amount", { precision: 10, scale: 2 }).notNull(), // Total loan/advance amount
  monthlyDeduction: numeric("monthly_deduction", { precision: 10, scale: 2 }).notNull(), // Amount to deduct per month
  remainingBalance: numeric("remaining_balance", { precision: 10, scale: 2 }).notNull(), // Remaining amount to be paid
  startDate: date("start_date").notNull(), // When loan/advance was granted
  expectedEndDate: date("expected_end_date"), // Expected completion date (calculated)
  status: text("status").notNull().default("active"), // active, completed, cancelled
  notes: text("notes"), // Additional notes
  companyId: varchar("company_id", { length: 255 }), // Multi-tenant: company association
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Company settings table - stores organization information
export const companySettings = pgTable("company_settings", {
  id: serial("id").primaryKey(),
  companyName: text("company_name").notNull(),
  address: text("address"),
  city: text("city"),
  state: text("state"),
  zipCode: varchar("zip_code", { length: 20 }),
  country: text("country"),
  phone: varchar("phone", { length: 20 }),
  email: varchar("email"),
  website: text("website"),
  taxId: varchar("tax_id", { length: 50 }),
  logoUrl: text("logo_url"),
  // System settings
  defaultCurrency: varchar("default_currency", { length: 3 }).default("PKR"), // Default currency for new employees
  dashboardComparisonPeriod: varchar("dashboard_comparison_period", { length: 20 }).default("yesterday"), // Comparison period for dashboard: today, yesterday, past_week, past_month
  timezone: varchar("timezone", { length: 50 }).default("UTC"), // Company timezone (e.g., "America/New_York", "Asia/Karachi", "UTC")
  zktecoDeviceType: varchar("zkteco_device_type", { length: 50 }), // Selected ZKTeco device model
  zktecoDeviceIp: varchar("zkteco_device_ip", { length: 50 }), // Device IP address
  zktecoDevicePort: integer("zkteco_device_port"), // Device port (default 4370)
  // Working Days Policy
  workingDaysMonday: boolean("working_days_monday").default(true),
  workingDaysTuesday: boolean("working_days_tuesday").default(true),
  workingDaysWednesday: boolean("working_days_wednesday").default(true),
  workingDaysThursday: boolean("working_days_thursday").default(true),
  workingDaysFriday: boolean("working_days_friday").default(true),
  workingDaysSaturday: boolean("working_days_saturday").default(false),
  workingDaysSunday: boolean("working_days_sunday").default(false),
  defaultShiftStartTime: varchar("default_shift_start_time", { length: 5 }).default("09:00"), // Format: "HH:MM"
  defaultShiftEndTime: varchar("default_shift_end_time", { length: 5 }).default("17:00"), // Format: "HH:MM"
  duplicatePunchWindowMinutes: integer("duplicate_punch_window_minutes").default(2),
  maxShiftDurationHours: integer("max_shift_duration_hours").default(16),
  minHoursForHalfDay: numeric("min_hours_for_half_day", { precision: 4, scale: 2 }).default("4.0"),
  minHoursForPresent: numeric("min_hours_for_present", { precision: 4, scale: 2 }).default("6.0"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Relations
export const departmentsRelations = relations(departments, ({ many }) => ({
  employees: many(employees),
}));

export const shiftsRelations = relations(shifts, ({ many }) => ({
  employees: many(employees),
}));

export const employeesRelations = relations(employees, ({ one, many }) => ({
  department: one(departments, {
    fields: [employees.departmentId],
    references: [departments.id],
  }),
  shift: one(shifts, {
    fields: [employees.shiftId],
    references: [shifts.id],
  }),
  attendanceRecords: many(attendanceRecords),
}));

export const attendanceRecordsRelations = relations(attendanceRecords, ({ one }) => ({
  employee: one(employees, {
    fields: [attendanceRecords.employeeId],
    references: [employees.id],
  }),
}));

export const payrollRecordsRelations = relations(payrollRecords, ({ one }) => ({
  employee: one(employees, {
    fields: [payrollRecords.employeeId],
    references: [employees.id],
  }),
}));

export const employeeLoansRelations = relations(employeeLoans, ({ one }) => ({
  employee: one(employees, {
    fields: [employeeLoans.employeeId],
    references: [employees.id],
  }),
}));

export const usersRelations = relations(users, ({ one, many }) => ({
  employee: one(employees, {
    fields: [users.employeeId],
    references: [employees.id],
  }),
  subscriptions: many(subscriptions),
}));

export const subscriptionsRelations = relations(subscriptions, ({ one }) => ({
  user: one(users, {
    fields: [subscriptions.userId],
    references: [users.id],
  }),
}));

// Insert schemas
export const insertDepartmentSchema = createInsertSchema(departments).omit({
  id: true,
  createdAt: true,
});

export const insertShiftSchema = createInsertSchema(shifts).omit({
  id: true,
  createdAt: true,
});

export const insertEmployeeSchema = createInsertSchema(employees).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
}).extend({
  // Accept strings or numbers from forms, but convert to numbers for database
  basicSalary: z.union([z.string(), z.number()]).optional().transform((val) => {
    if (val === undefined || val === null || val === "") return 0;
    const num = typeof val === 'string' ? parseFloat(val) : val;
    return isNaN(num) ? 0 : num;
  }),
  medicalAllowance: z.union([z.string(), z.number()]).optional().transform((val) => {
    if (val === undefined || val === null || val === "") return 0;
    const num = typeof val === 'string' ? parseFloat(val) : val;
    return isNaN(num) ? 0 : num;
  }),
  transportationAllowance: z.union([z.string(), z.number()]).optional().transform((val) => {
    if (val === undefined || val === null || val === "") return 0;
    const num = typeof val === 'string' ? parseFloat(val) : val;
    return isNaN(num) ? 0 : num;
  }),
  hourlyRate: z.union([z.string(), z.number()]).optional().transform((val) => {
    if (val === undefined || val === null || val === "") return undefined;
    const num = typeof val === 'string' ? parseFloat(val) : val;
    return isNaN(num) ? undefined : num;
  }),
  overtimeHourlyRate: z.union([z.string(), z.number()]).optional().transform((val) => {
    if (val === undefined || val === null || val === "") return undefined;
    const num = typeof val === 'string' ? parseFloat(val) : val;
    return isNaN(num) ? undefined : num;
  }),
  monthlySalary: z.union([z.string(), z.number()]).optional().transform((val) => {
    if (val === undefined || val === null || val === "") return undefined;
    const num = typeof val === 'string' ? parseFloat(val) : val;
    return isNaN(num) ? undefined : num;
  }),
  salaryType: z.enum(["MONTHLY", "HOURLY", "monthly", "hourly"]).optional().transform((val) => {
    // Normalize to uppercase for backward compatibility
    if (!val) return "MONTHLY";
    const upper = val.toUpperCase();
    return upper === "MONTHLY" || upper === "HOURLY" ? upper : "MONTHLY";
  }).default("MONTHLY"),
  overtimeRate: z.union([z.string(), z.number()]).optional().transform((val) => {
    if (val === undefined || val === null || val === "") return 1.5;
    const num = typeof val === 'string' ? parseFloat(val) : val;
    return isNaN(num) ? 1.5 : num;
  }),
  overtimeEligible: z.boolean().optional().default(false),
  monthlyTaxDeduction: z.union([z.string(), z.number()]).optional().transform((val) => {
    if (val === undefined || val === null || val === "") return undefined;
    const num = typeof val === 'string' ? parseFloat(val) : val;
    return isNaN(num) ? undefined : num;
  }),
  isExemptEmployee: z.boolean().optional().default(false),
  currency: z.string().optional().default("PKR"),
});

export const insertAttendanceOverrideRequestSchema = createInsertSchema(attendanceOverrideRequests).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertAttendanceRecordSchema = createInsertSchema(attendanceRecords).omit({
  id: true,
  createdAt: true,
}).extend({
  clockIn: z.union([z.date(), z.string().transform((val) => new Date(val))]),
  clockOut: z.union([z.date(), z.string().transform((val) => new Date(val)), z.null()]).optional(),
  deviceLogHash: z.string().optional(),
  workDate: z.union([z.date(), z.string()]).optional(),
  companyId: z.string().optional(), // Multi-tenant: company association (optional for backward compatibility)
});

export const insertDeviceStatusSchema = createInsertSchema(deviceStatus).omit({
  id: true,
  updatedAt: true,
});

export const insertUserSchema = createInsertSchema(users).omit({
  createdAt: true,
  updatedAt: true,
}).extend({
  role: z.enum(["super_admin", "admin", "user"]).default("user"),
});

export const upsertUserSchema = createInsertSchema(users).omit({
  createdAt: true,
  updatedAt: true,
});

export const insertPayrollRecordSchema = createInsertSchema(payrollRecords).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertPayrollPeriodSchema = createInsertSchema(payrollPeriods).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertPayrollEntrySchema = createInsertSchema(payrollEntries).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertPayrollOverrideRequestSchema = createInsertSchema(payrollOverrideRequests).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertCompanySettingsSchema = createInsertSchema(companySettings).omit({
  id: true,
  updatedAt: true,
});

export const insertEmployeeLoanSchema = createInsertSchema(employeeLoans).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
}).extend({
  totalAmount: z.union([z.string(), z.number()]).transform((val) => {
    if (typeof val === 'string') return parseFloat(val) || 0;
    return val;
  }),
  monthlyDeduction: z.union([z.string(), z.number()]).transform((val) => {
    if (typeof val === 'string') return parseFloat(val) || 0;
    return val;
  }),
  remainingBalance: z.union([z.string(), z.number()]).optional().transform((val) => {
    if (val === undefined || val === null) return undefined;
    if (typeof val === 'string') return parseFloat(val) || 0;
    return val;
  }),
  startDate: z.union([z.date(), z.string()]).transform((val) => {
    if (typeof val === 'string') return new Date(val);
    return val;
  }),
  expectedEndDate: z.union([z.date(), z.string(), z.null()]).optional().transform((val) => {
    if (val === null || val === undefined) return null;
    if (typeof val === 'string') return new Date(val);
    return val;
  }),
  loanType: z.enum(["loan", "advance"]).default("loan"),
  status: z.enum(["active", "completed", "cancelled"]).default("active"),
});

export const insertSubscriptionSchema = createInsertSchema(subscriptions).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

// Biometric device insert schema with validation
export const insertBiometricDeviceSchema = createInsertSchema(biometricDevices).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
}).extend({
  // Connection type validation
  connectionType: z.enum(["Ethernet", "USB", "Serial"]).default("Ethernet"),
  // IP address validation - optional, validate only if provided
  ipAddress: z.string().optional().refine((val) => {
    if (!val || val === '') return true;
    const ipRegex = /^(\d{1,3}\.){3}\d{1,3}$/;
    if (!ipRegex.test(val)) return false;
    const parts = val.split('.').map(Number);
    return parts.every(part => part >= 0 && part <= 255);
  }, { message: "Invalid IP address format" }),
  gatewayIp: z.string().optional().refine((val) => {
    if (!val || val === '') return true;
    const ipRegex = /^(\d{1,3}\.){3}\d{1,3}$/;
    if (!ipRegex.test(val)) return false;
    const parts = val.split('.').map(Number);
    return parts.every(part => part >= 0 && part <= 255);
  }, { message: "Invalid gateway IP address format" }),
  dhcpEnabled: z.boolean().default(false),
  // Port validation
  port: z.number().int().min(1).max(65535),
  // Device ID validation - auto-generate if not provided
  deviceId: z.string().min(1).max(100).optional(),
  // Timeout validation
  timeout: z.number().int().min(1000).max(60000).default(10000),
  // Retry validation
  retryCount: z.number().int().min(0).max(10).default(3),
  retryDelay: z.number().int().min(100).max(10000).default(1000),
  // Sync interval validation
  syncInterval: z.number().int().min(60).max(86400).default(300), // 1 minute to 24 hours
  // Password encryption will be handled in backend
  adminPassword: z.string().optional(),
  // Passcode fields
  passcode: z.string().optional(),
  passcodeEnabled: z.boolean().default(false),
  // Additional fields
  domainName: z.string().optional(),
  branch: z.string().optional(),
});

// Device sync log insert schema
export const insertDeviceSyncLogSchema = createInsertSchema(deviceSyncLogs).omit({
  id: true,
  startedAt: true,
});

export const insertWhatsappIntegrationSchema = createInsertSchema(whatsappIntegrations).omit({
  id: true,
});

export const insertWhatsappMessageLogSchema = createInsertSchema(whatsappMessageLogs).omit({
  id: true,
});

// Role and Permission schemas
export const insertRoleSchema = createInsertSchema(roles).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertPermissionSchema = createInsertSchema(permissions).omit({
  id: true,
  createdAt: true,
});

export const insertRolePermissionSchema = createInsertSchema(rolePermissions).omit({
  id: true,
  createdAt: true,
});

export const insertUserRoleSchema = createInsertSchema(userRoles).omit({
  id: true,
  createdAt: true,
});

// Relations
export const rolesRelations = relations(roles, ({ many }) => ({
  rolePermissions: many(rolePermissions),
  userRoles: many(userRoles),
}));

export const permissionsRelations = relations(permissions, ({ many }) => ({
  rolePermissions: many(rolePermissions),
}));

export const rolePermissionsRelations = relations(rolePermissions, ({ one }) => ({
  role: one(roles, {
    fields: [rolePermissions.roleId],
    references: [roles.id],
  }),
  permission: one(permissions, {
    fields: [rolePermissions.permissionId],
    references: [permissions.id],
  }),
}));

export const userRolesRelations = relations(userRoles, ({ one }) => ({
  user: one(users, {
    fields: [userRoles.userId],
    references: [users.id],
  }),
  role: one(roles, {
    fields: [userRoles.roleId],
    references: [roles.id],
  }),
}));

export const usersRelationsExtended = relations(users, ({ many }) => ({
  userRoles: many(userRoles),
}));

// Types
export type Department = typeof departments.$inferSelect;
export type InsertDepartment = z.infer<typeof insertDepartmentSchema>;

export type Shift = typeof shifts.$inferSelect;
export type InsertShift = z.infer<typeof insertShiftSchema>;

export type Employee = typeof employees.$inferSelect;
export type InsertEmployee = z.infer<typeof insertEmployeeSchema>;

export type AttendanceRecord = typeof attendanceRecords.$inferSelect;
export type InsertAttendanceRecord = z.infer<typeof insertAttendanceRecordSchema>;
export type AttendanceOverrideRequest = typeof attendanceOverrideRequests.$inferSelect;
export type InsertAttendanceOverrideRequest = z.infer<typeof insertAttendanceOverrideRequestSchema>;

export type DeviceStatus = typeof deviceStatus.$inferSelect;
export type InsertDeviceStatus = z.infer<typeof insertDeviceStatusSchema>;

export type User = typeof users.$inferSelect;
export type InsertUser = z.infer<typeof insertUserSchema>;
export type UpsertUser = z.infer<typeof upsertUserSchema>;

export type PayrollRecord = typeof payrollRecords.$inferSelect;
export type InsertPayrollRecord = z.infer<typeof insertPayrollRecordSchema>;

export type PayrollPeriod = typeof payrollPeriods.$inferSelect;
export type InsertPayrollPeriod = z.infer<typeof insertPayrollPeriodSchema>;

export type PayrollEntry = typeof payrollEntries.$inferSelect;
export type InsertPayrollEntry = z.infer<typeof insertPayrollEntrySchema>;

export type PayrollOverrideRequest = typeof payrollOverrideRequests.$inferSelect;
export type InsertPayrollOverrideRequest = z.infer<typeof insertPayrollOverrideRequestSchema>;

export type EmployeeLoan = typeof employeeLoans.$inferSelect;
export type InsertEmployeeLoan = z.infer<typeof insertEmployeeLoanSchema>;

export type CompanySettings = typeof companySettings.$inferSelect;
export type InsertCompanySettings = z.infer<typeof insertCompanySettingsSchema>;

export type Subscription = typeof subscriptions.$inferSelect;
export type InsertSubscription = z.infer<typeof insertSubscriptionSchema>;

// Biometric device types
export type BiometricDevice = typeof biometricDevices.$inferSelect;
export type InsertBiometricDevice = z.infer<typeof insertBiometricDeviceSchema>;
export type DeviceSyncLog = typeof deviceSyncLogs.$inferSelect;
export type InsertDeviceSyncLog = z.infer<typeof insertDeviceSyncLogSchema>;
export type WhatsappIntegration = typeof whatsappIntegrations.$inferSelect;
export type InsertWhatsappIntegration = z.infer<typeof insertWhatsappIntegrationSchema>;
export type WhatsappMessageLog = typeof whatsappMessageLogs.$inferSelect;
export type InsertWhatsappMessageLog = z.infer<typeof insertWhatsappMessageLogSchema>;

// Extended types for API responses
export type PayrollRecordWithEmployee = PayrollRecord & {
  employee?: Employee | null;
};
export type EmployeeWithDepartment = Employee & {
  department?: Department | null;
  shift?: Shift | null;
};

export type AttendanceWithEmployee = AttendanceRecord & {
  employee?: Employee | null;
};
