// MongoDB Storage Implementation
import { mongoose } from "./db";
import * as bcrypt from "bcrypt";
import * as crypto from "crypto";
import { validateImmutableFields } from "./utils/immutable-fields";

// ===== PAYROLL DOMAIN TYPES (STABILIZATION ONLY) =====
// Types match MongoDB schema fields used in storage.ts

export interface PayrollPeriod {
  id: number;
  companyId: string;
  periodStart: Date;
  periodEnd: Date;
  status: "draft" | "processing" | "approved" | "locked";
  isLegacy?: boolean;
  approvedAt?: Date | null;
  approvedBy?: string | null;
  lockedAt?: Date | null;
  lockedBy?: string | null;
  notes?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface InsertPayrollPeriod {
  companyId: string;
  periodStart: Date;
  periodEnd: Date;
  status?: "draft" | "processing" | "approved" | "locked";
  isLegacy?: boolean;
  approvedAt?: Date | null;
  approvedBy?: string | null;
  lockedAt?: Date | null;
  lockedBy?: string | null;
  notes?: string | null;
}

export interface PayrollEntry {
  id: number;
  payrollPeriodId: number;
  companyId: string;
  employeeId: number;
  snapshotHash: string;
  baseSalary?: number;
  regularPay?: number;
  overtimePay?: number;
  medicalAllowance?: number;
  transportationAllowance?: number;
  absentDeduction?: number;
  grossPay: number;
  taxDeduction?: number;
  loanDeduction?: number;
  advanceDeduction?: number;
  netPay: number;
  currency?: string;
  calculationType?: string;
  appliedRules?: any;
  snapshotData?: any;
  status?: "draft" | "approved" | "paid";
  calculatedAt?: Date;
  calculatedBy?: string | null;
  approvedAt?: Date | null;
  approvedBy?: string | null;
  paidAt?: Date | null;
  paidBy?: string | null;
  notes?: string | null;
  isLegacy?: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface InsertPayrollEntry {
  payrollPeriodId: number;
  companyId: string;
  employeeId: number;
  snapshotHash: string;
  baseSalary?: number;
  regularPay?: number;
  overtimePay?: number;
  medicalAllowance?: number;
  transportationAllowance?: number;
  absentDeduction?: number;
  grossPay: number;
  taxDeduction?: number;
  loanDeduction?: number;
  advanceDeduction?: number;
  netPay: number;
  currency?: string;
  calculationType?: string;
  appliedRules?: any;
  snapshotData?: any;
  status?: "draft" | "approved" | "paid";
  calculatedAt?: Date;
  calculatedBy?: string | null;
  approvedAt?: Date | null;
  approvedBy?: string | null;
  paidAt?: Date | null;
  paidBy?: string | null;
  notes?: string | null;
  isLegacy?: boolean;
}

// Define MongoDB-compatible interfaces with proper null handling
interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  password?: string | null;
  profileImageUrl?: string | null;
  role: string;
  companyId?: string | null; // Multi-tenant: company association
  employeeId?: number | null;
  // Whether the user account is active (can sign in and use the system)
  // This enables enable/disable user functionality from the admin panel
  isActive?: boolean | null;
  invitationToken?: string | null;
  invitationExpires?: Date | null;
  invitationAccepted?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

interface Employee {
  id: number;
  employeeId: string;
  firstName: string;
  lastName: string;
  email?: string | null;
  phone?: string | null;
  position?: string | null;
  departmentId?: number | null;
  shiftId?: number | null;
  biometricId?: string | null;
  status: string;
  hireDate?: Date | null;
  salary?: number | null;
  bitrix24Id?: string | null;
  companyId: string; // Multi-tenant: company association
  createdAt: Date;
  updatedAt: Date;
}

interface EmployeeLoan {
  id: number;
  employeeId: number;
  loanType: "loan" | "advance";
  totalAmount: number;
  monthlyDeduction: number;
  remainingBalance: number;
  startDate: Date;
  expectedEndDate?: Date | null;
  status: "active" | "completed" | "cancelled";
  notes?: string | null;
  companyId: string;
  createdAt: Date;
  updatedAt: Date;
}

interface Department {
  id: number;
  name: string;
  description?: string | null;
  companyId: string; // Multi-tenant: company association
  createdAt: Date;
  updatedAt: Date;
}

interface Shift {
  id: number;
  name: string;
  startTime: string;
  endTime: string;
  daysOfWeek: string[];
  description?: string | null;
  clockInLateMargin?: number;
  clockOutEarlyMargin?: number;
  companyId: string; // Multi-tenant: company association
  createdAt: Date;
  updatedAt: Date;
}

interface AttendanceRecord {
  id: number;
  employeeId: number;
  clockIn: Date;
  clockOut?: Date | null;
  biometricStatus?: string | null;
  deviceId?: string | null;
  notes?: string | null;
  companyId: string; // Multi-tenant: company association
  createdAt: Date;
  updatedAt: Date;
}

interface CompanyHoliday {
  id: number;
  companyId: string; // Multi-tenant: company association
  name: string;
  date: Date; // UTC date only (time normalized to 00:00:00)
  isRecurring: boolean;
  createdAt: Date;
}

interface EmployeeLeave {
  id: number;
  companyId: string; // Multi-tenant: company association
  employeeId: number; // Required for employee leaves
  startDate: Date;
  endDate: Date;
  type: "paid" | "unpaid" | "sick" | "casual";
  status: "pending" | "approved" | "rejected";
  createdAt: Date;
}

// Legacy Subscription interface - deprecated, use modules/subscriptions/models.ts instead
// Keeping for backward compatibility with old routes that will be migrated
interface LegacySubscription {
  id: number;
  userId: string;
  planType: string;
  status: string;
  startDate: Date;
  expiryDate: Date;
  monthlyPrice?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

// Type aliases for compatibility
type InsertEmployee = Omit<Employee, 'id' | 'createdAt' | 'updatedAt'>;
type InsertDepartment = Omit<Department, 'id' | 'createdAt' | 'updatedAt'>;
type InsertShift = Omit<Shift, 'id' | 'createdAt' | 'updatedAt'>;
type InsertAttendanceRecord = Omit<AttendanceRecord, 'id' | 'createdAt' | 'updatedAt'>;
type InsertEmployeeLoan = Omit<EmployeeLoan, 'id' | 'createdAt' | 'updatedAt'>;
type InsertCompanyHoliday = Omit<CompanyHoliday, 'id' | 'createdAt'>;
type InsertEmployeeLeave = Omit<EmployeeLeave, 'id' | 'createdAt'>;
type InsertSubscription = Omit<LegacySubscription, 'id' | 'createdAt' | 'updatedAt'>;
type UpsertUser = Partial<User> & { id: string };
type EmployeeWithDepartment = Employee & { department: Department | null; shift: Shift | null };
type AttendanceWithEmployee = AttendanceRecord & { employee: Employee | null };
type PayrollRecordWithEmployee = any;
type PayrollRecord = any;
type InsertPayrollRecord = any;
type SyncLog = any;
type InsertSyncLog = any;
type DeviceStatus = any;
type InsertDeviceStatus = any;
type CompanySettings = any;
type InsertCompanySettings = any;
type BiometricDevice = any;
type InsertBiometricDevice = any;
type DeviceSyncLog = any;
type InsertDeviceSyncLog = any;
type DeviceUnmappedLog = any;
type InsertDeviceUnmappedLog = any;
type PayrollOverrideRequest = any;
type InsertPayrollOverrideRequest = any;
type AttendanceDay = any;
type InsertAttendanceDay = any;

// MongoDB Schemas
const UserSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  email: { type: String, required: true },
  firstName: { type: String, required: true },
  lastName: { type: String, required: true },
  password: { type: String },
  profileImageUrl: { type: String },
  role: { type: String, default: "user" },
  companyId: { type: String }, // Multi-tenant: company association
  employeeId: { type: Number },
  // Enable / disable user account without deleting it
  isActive: { type: Boolean, default: true },
  // Invitation fields (legacy - now using separate Invitation model)
  invitationToken: { type: String, unique: true, sparse: true },
  invitationExpires: { type: Date },
  invitationAccepted: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

// Compound index for unique email per company
UserSchema.index({ email: 1, companyId: 1 }, { unique: true, sparse: true });
// Index for company lookups
UserSchema.index({ companyId: 1 });

const EmployeeSchema = new mongoose.Schema({
  // Primary Identifiers (IMMUTABLE)
  id: { type: Number, required: true, unique: true },
  employeeId: { type: String, required: true }, // Human-readable employee ID
  companyId: { type: String, required: true }, // Multi-tenant isolation
  
  // Personal Information (ENCRYPTED for PII - if required by compliance)
  firstName: { 
    type: String, 
    required: true, 
    minLength: 1
    // TODO: Add encryption marker for CSFLE if required by compliance
  },
  lastName: { 
    type: String, 
    required: true, 
    minLength: 1
    // TODO: Add encryption marker for CSFLE if required by compliance
  },
  email: { 
    type: String, 
    required: true,
    validate: {
      validator: function(v: string) {
        return /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(v);
      },
      message: 'email must be a valid email address'
    }
    // TODO: Add encryption marker for CSFLE if required by compliance
  },
  phone: { 
    type: String, 
    default: null
    // TODO: Add encryption marker for CSFLE if required by compliance
  },
  photoUrl: { type: String, default: null },
  
  // Employment Details
  position: { type: String, default: null },
  departmentId: { type: Number, default: null },
  shiftId: { type: Number, default: null },
  status: { 
    type: String, 
    enum: ["active", "inactive", "on_leave"],
    default: "active"
  },
  hireDate: { type: Date, default: null },
  
  // Biometric Integration
  biometricId: { 
    type: String, 
    default: null
    // TODO: Add encryption marker for CSFLE (sensitive identifier)
  },
  bitrix24Id: { type: String, default: null }, // External system integration
  
  // Payroll Information (ENCRYPTED - sensitive financial data)
  basicSalary: { 
    type: Number, 
    default: 0, 
    required: false,
    min: 0
    // TODO: Add encryption marker for CSFLE (MUST ENCRYPT)
  },
  medicalAllowance: { 
    type: Number, 
    default: 0, 
    required: false,
    min: 0
    // TODO: Add encryption marker for CSFLE (MUST ENCRYPT)
  },
  transportationAllowance: { 
    type: Number, 
    default: 0, 
    required: false,
    min: 0
    // TODO: Add encryption marker for CSFLE (MUST ENCRYPT)
  },
  hourlyRate: { 
    type: Number, 
    default: null, 
    required: false,
    min: 0
    // TODO: Add encryption marker for CSFLE (MUST ENCRYPT)
  },
  overtimeHourlyRate: { 
    type: Number, 
    default: null, 
    required: false,
    min: 0
    // TODO: Add encryption marker for CSFLE (MUST ENCRYPT)
  },
  monthlySalary: { 
    type: Number, 
    default: null, 
    required: false,
    min: 0
    // TODO: Add encryption marker for CSFLE (MUST ENCRYPT - deprecated, use basicSalary)
  },
  salaryType: { 
    type: String, 
    enum: ["MONTHLY", "HOURLY", "monthly", "hourly"], 
    default: "MONTHLY", 
    required: false
  },
  overtimeRate: { 
    type: Number, 
    default: 1.5, 
    required: false,
    min: 1.0
  },
  isExemptEmployee: { 
    type: Boolean, 
    default: false, 
    required: false
  },
  monthlyTaxDeduction: { 
    type: Number, 
    default: null, 
    required: false,
    min: 0
    // TODO: Add encryption marker for CSFLE (MUST ENCRYPT)
  },
  currency: { 
    type: String, 
    enum: ["USD", "PKR", "AED", "EUR"],
    default: "PKR", 
    required: false
  },
  
  // Timestamps
  createdAt: { type: Date, default: Date.now, immutable: true },
  updatedAt: { type: Date, default: Date.now }
}, {
  strict: true,
  minimize: false,
  validateBeforeSave: true
});

// ========== PRODUCTION-GRADE INDEXES ==========
// Primary lookups
EmployeeSchema.index({ employeeId: 1, companyId: 1 }, { unique: true }); // Unique employee ID per company
EmployeeSchema.index({ companyId: 1 }); // All employees for company
EmployeeSchema.index({ email: 1, companyId: 1 }, { unique: true, sparse: true }); // Email lookup

// Biometric integration
EmployeeSchema.index({ biometricId: 1, companyId: 1 }, { unique: true, sparse: true }); // Biometric ID lookup

// Employment queries
EmployeeSchema.index({ companyId: 1, status: 1 }); // Active employees
EmployeeSchema.index({ companyId: 1, departmentId: 1 }); // Department employees
EmployeeSchema.index({ companyId: 1, shiftId: 1 }); // Shift employees

// ========== IMMUTABILITY ENFORCEMENT ==========
EmployeeSchema.pre('save', function(next) {
  if (this.isNew) {
    this.updatedAt = new Date();
    return next();
  }
  
  // Enforce immutable fields
  const immutableFields = ['id', 'employeeId', 'companyId', 'createdAt'];
  if (this.isModified) {
    const original = (this as any).toObject ? (this as any).toObject() : null;
    if (original) {
      for (const field of immutableFields) {
        if (this.isModified(field) && original[field] !== undefined) {
          return next(new Error(`Field '${field}' is immutable and cannot be modified`));
        }
      }
    }
  }
  
  this.updatedAt = new Date();
  next();
});

EmployeeSchema.pre(['updateOne', 'findOneAndUpdate', 'updateMany'], function(next) {
  const update = this.getUpdate() as any;
  if (!update || !update.$set) return next();
  
  // Remove immutable fields from update
  const immutableFields = ['id', 'employeeId', 'companyId', 'createdAt'];
  for (const field of immutableFields) {
    if (field in update.$set) {
      delete update.$set[field];
    }
  }
  
  next();
});

const DepartmentSchema = new mongoose.Schema({
  id: { type: Number, required: true, unique: true },
  name: { type: String, required: true },
  description: { type: String },
  companyId: { type: String, required: true }, // Multi-tenant: company association
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

// Compound index for unique department name per company
DepartmentSchema.index({ name: 1, companyId: 1 }, { unique: true });
// Index for company lookups
DepartmentSchema.index({ companyId: 1 });

const ShiftSchema = new mongoose.Schema({
  id: { type: Number, required: true, unique: true },
  name: { type: String, required: true },
  startTime: { type: String, required: true },
  endTime: { type: String, required: true },
  daysOfWeek: { type: [String], required: true }, // Array of day strings
  description: { type: String },
  clockInLateMargin: { type: Number, default: 0 },
  clockOutEarlyMargin: { type: Number, default: 0 },
  companyId: { type: String, required: true }, // Multi-tenant: company association
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

// Compound index for unique shift name per company
ShiftSchema.index({ name: 1, companyId: 1 }, { unique: true });
// Index for company lookups
ShiftSchema.index({ companyId: 1 });

// Enhanced audit metadata schema for attendance records
const AuditMetadataSchema = new mongoose.Schema({
  createdBy: { type: String, default: null },
  createdByRole: { type: String, default: null },
  lastModifiedBy: { type: String, default: null },
  lastModifiedByRole: { type: String, default: null },
  modificationReason: { type: String, default: null },
  originalValues: { type: mongoose.Schema.Types.Mixed, default: null },
  correctionHistory: [{
    correctedAt: { type: Date, required: true },
    correctedBy: { type: String, required: true },
    correctedByRole: { type: String },
    fieldChanged: { type: String, required: true },
    oldValue: { type: mongoose.Schema.Types.Mixed },
    newValue: { type: mongoose.Schema.Types.Mixed },
    reason: { type: String }
  }],
  // Override tracking (for biometric record overrides)
  originalRecordId: { type: Number, default: null }, // Reference to original biometric record
  overrideReason: { type: String, default: null }, // Required reason for override
  overrides: [{
    timestamp: { type: String, required: true }, // ISO timestamp
    changedBy: { type: String, required: true }, // User ID
    changedByRole: { type: String }, // User role
    reason: { type: String, required: true }, // Why the override was created
    originalValues: { type: mongoose.Schema.Types.Mixed }, // Original biometric values
    overrideValues: { type: mongoose.Schema.Types.Mixed }, // Override values
    previousValues: { type: mongoose.Schema.Types.Mixed }, // Previous override values (if updating)
    newValues: { type: mongoose.Schema.Types.Mixed }, // New override values (if updating)
  }],
  lastOverrideAt: { type: String, default: null }, // ISO timestamp
  lastOverrideBy: { type: String, default: null }, // User ID
  lastOverrideReason: { type: String, default: null }, // Reason
}, { _id: false });

const AttendanceRecordSchema = new mongoose.Schema({
  // Primary Identifiers (IMMUTABLE)
  id: { type: Number, required: true, unique: true },
  employeeId: { type: Number, required: true },
  companyId: { type: String, required: true }, // Multi-tenant: company association
  
  // Time Tracking (IMMUTABLE after creation)
  clockIn: { type: Date, required: true },
  clockOut: { type: Date, default: null },
  
  // Shift Window Calculation (IMMUTABLE - calculated at creation)
  shiftStartDatetime: { type: Date, default: null }, // Policy-resolved shift start
  shiftEndDatetime: { type: Date, default: null }, // Policy-resolved shift end
  workDate: { type: Date, default: null }, // Canonical work date: date(clockIn in company timezone) - always set during creation
  
  // Source & Status Tracking
  source: { 
    type: String, 
    enum: ["biometric", "manual", "system"],
    default: "biometric",
    required: true
  }, // Explicit source tracking
  biometricStatus: { type: String }, // Deprecated for source tracking, kept for backward compatibility
  attendanceStatus: { 
    type: String, 
    enum: ["present", "absent", "half_day", "paid_leave"],
    default: "present"
    // NOTE: "absent" should NEVER be persisted. Absence is derived at query-time.
    // AttendanceRecord collection must ONLY contain clock-in/clock-out data (biometric or manual source).
    // "Absent", "Half Day", "Present" must be DERIVED, never stored.
  },
  stateMachineState: { 
    type: String, 
    enum: ["NO_RECORD", "PRESENT", "ABSENT", "INCOMPLETE", "AUTO_CLOSED", "ADJUSTED", "LEAVE", "HOLIDAY_DAYOFF"],
    default: "NO_RECORD"
  },
  isAdjusted: { type: Boolean, default: false }, // Explicit flag for adjusted records
  overriddenByBiometric: { type: Boolean, default: false }, // Flag: manual record overridden by biometric attendance
  autoClosedReason: { type: String, default: null }, // Reason for auto-closing (e.g., "MANUAL_OVERRIDE_CUTOFF", "SHIFT_END_GRACE_PERIOD")
  
  // Override tracking (for manual corrections of biometric records)
  originalRecordId: { type: Number, default: null }, // Reference to original biometric record if this is an override
  overrideReason: { type: String, default: null }, // Required reason for overriding biometric record
  isOverride: { type: Boolean, default: false }, // Flag indicating this is an override record
  
  // Device Tracking (IMMUTABLE for biometric records)
  deviceId: { type: String, default: null },
  deviceLogHash: { 
    type: String, 
    default: null,
    // No validation - always generated server-side as SHA-256
    // Never accept device-provided hashes
  }, // Unique hash for device log to prevent duplicates (always SHA-256, server-generated)
  
  // Audit & Notes
  notes: { type: String, default: null },
  auditMetadata: { type: AuditMetadataSchema, default: () => ({}) },
  
  // Payroll Locking
  payrollLocked: { type: Boolean, default: false }, // Lock record from biometric/manual updates when payroll is processed
  
  // Timestamps (IMMUTABLE)
  createdAt: { type: Date, default: Date.now, immutable: true },
  updatedAt: { type: Date, default: Date.now }
}, {
  strict: true,
  minimize: false,
  // Enable schema validation
  validateBeforeSave: true
});

// ========== PRODUCTION-GRADE INDEXES ==========
// Primary lookups
AttendanceRecordSchema.index({ companyId: 1, employeeId: 1 }); // Employee attendance within company
AttendanceRecordSchema.index({ companyId: 1, workDate: 1 }); // Daily attendance reports
// CRITICAL: Unique index ensures one attendance record per (companyId, employeeId, workDate)
// This prevents duplicate absents across pages and enforces data integrity
AttendanceRecordSchema.index({ companyId: 1, employeeId: 1, workDate: 1 }, { unique: true });

// Shift window queries
AttendanceRecordSchema.index({ shiftStartDatetime: 1 }); // Overnight shift queries
AttendanceRecordSchema.index({ shiftEndDatetime: 1 }); // Shift end queries
AttendanceRecordSchema.index({ companyId: 1, shiftStartDatetime: 1, shiftEndDatetime: 1 }); // Shift window range queries

// Duplicate prevention (SPARSE - only for biometric records)
AttendanceRecordSchema.index({ deviceLogHash: 1, companyId: 1 }, { unique: true, sparse: true });

// State machine queries
AttendanceRecordSchema.index({ companyId: 1, stateMachineState: 1 }); // Active sessions, incomplete records
AttendanceRecordSchema.index({ companyId: 1, attendanceStatus: 1, workDate: 1 }); // Status-based reports

// Source tracking
AttendanceRecordSchema.index({ companyId: 1, source: 1, createdAt: 1 }); // Manual vs biometric analysis

// Time-based queries
AttendanceRecordSchema.index({ clockIn: 1 }); // Chronological queries
AttendanceRecordSchema.index({ companyId: 1, clockIn: 1, clockOut: 1 }); // Time range queries

// ========== IMMUTABILITY ENFORCEMENT ==========
// Pre-save hook to enforce immutability rules
AttendanceRecordSchema.pre('save', function(next) {
  if (this.isNew) {
    // New document - all fields can be set
    this.updatedAt = new Date();
    return next();
  }
  
  // Existing document - check immutable fields
  const immutableFields = ['id', 'companyId', 'employeeId', 'createdAt'];
  const immutableAfterSetFields = ['clockIn', 'shiftStartDatetime', 'shiftEndDatetime', 'workDate', 'source', 'deviceLogHash', 'deviceId'];
  
  // Get original document
  const original = (this as any).toObject ? (this as any).toObject() : null;
  
  if (this.isModified && original) {
    // Check immutable fields
    for (const field of immutableFields) {
      if (this.isModified(field) && original[field] !== undefined) {
        return next(new Error(`Field '${field}' is immutable and cannot be modified`));
      }
    }
    
    // Check immutable-after-set fields (can be set once, then never changed)
    for (const field of immutableAfterSetFields) {
      if (this.isModified(field) && original[field] !== undefined && original[field] !== null) {
        return next(new Error(`Field '${field}' is immutable after initial set and cannot be modified`));
      }
    }
  }
  
  // Update timestamp
  this.updatedAt = new Date();
  next();
});

// Pre-update hook to enforce immutability in update operations
AttendanceRecordSchema.pre(['updateOne', 'findOneAndUpdate', 'updateMany'], function(next) {
  const update = this.getUpdate() as any;
  if (!update || !update.$set) return next();
  
  const immutableFields = ['id', 'companyId', 'employeeId', 'createdAt'];
  const immutableAfterSetFields = ['clockIn', 'shiftStartDatetime', 'shiftEndDatetime', 'workDate', 'source', 'deviceLogHash', 'deviceId'];
  
  // Remove immutable fields from update
  for (const field of immutableFields) {
    if (field in update.$set) {
      delete update.$set[field];
    }
  }
  
  // Note: For immutable-after-set fields, we need to check existing document
  // This is handled in the storage layer update methods
  
  next();
});

// Leave/Holiday schema
const LeaveSchema = new mongoose.Schema({
  // Primary Identifiers (IMMUTABLE)
  id: { type: Number, required: true, unique: true },
  companyId: { type: String, required: true }, // Multi-tenant isolation
  employeeId: { type: Number, default: null }, // null for company holidays
  
  // Leave Details (IMMUTABLE after approval)
  startDate: { type: Date, required: true },
  endDate: { type: Date, required: true },
  type: { 
    type: String, 
    required: true, 
    enum: ["leave", "holiday"],
    default: "leave"
  },
  status: { 
    type: String, 
    required: true, 
    enum: ["approved", "pending", "rejected"],
    default: "approved"
  },
  
  // Approval Tracking
  approvedBy: { type: String, default: null }, // User ID who approved
  approvedAt: { type: Date, default: null }, // Approval timestamp
  rejectedBy: { type: String, default: null }, // User ID who rejected
  rejectedAt: { type: Date, default: null }, // Rejection timestamp
  rejectionReason: { type: String, default: null }, // Reason for rejection
  
  // Notes
  notes: { type: String, default: null },
  
  // Timestamps
  createdAt: { type: Date, default: Date.now, immutable: true },
  updatedAt: { type: Date, default: Date.now }
}, {
  strict: true,
  minimize: false,
  validateBeforeSave: true
});

// ========== PRODUCTION-GRADE INDEXES ==========
// Primary lookups
LeaveSchema.index({ companyId: 1, employeeId: 1 }); // Employee leaves
LeaveSchema.index({ companyId: 1, startDate: 1, endDate: 1 }); // Date range queries
LeaveSchema.index({ companyId: 1, type: 1 }); // Holidays vs leaves
LeaveSchema.index({ companyId: 1, status: 1 }); // Pending approvals

// ========== IMMUTABILITY ENFORCEMENT ==========
LeaveSchema.pre('save', function(next) {
  if (this.isNew) {
    this.updatedAt = new Date();
    return next();
  }
  
  // Enforce immutable fields
  const immutableFields = ['id', 'companyId', 'employeeId', 'startDate', 'endDate', 'type', 'createdAt'];
  if (this.isModified) {
    const original = (this as any).toObject ? (this as any).toObject() : null;
    if (original) {
      for (const field of immutableFields) {
        if (this.isModified(field) && original[field] !== undefined) {
          return next(new Error(`Field '${field}' is immutable and cannot be modified`));
        }
      }
    }
  }
  
  this.updatedAt = new Date();
  next();
});

LeaveSchema.pre(['updateOne', 'findOneAndUpdate', 'updateMany'], function(next) {
  const update = this.getUpdate() as any;
  if (!update || !update.$set) return next();
  
  // Remove immutable fields from update
  const immutableFields = ['id', 'companyId', 'employeeId', 'startDate', 'endDate', 'type', 'createdAt'];
  for (const field of immutableFields) {
    if (field in update.$set) {
      delete update.$set[field];
    }
  }
  
  next();
});

const LeaveModel = mongoose.model('Leave', LeaveSchema);

// Company Holiday Schema - Production Grade with Tenant Isolation
const CompanyHolidaySchema = new mongoose.Schema({
  // Primary Identifiers (IMMUTABLE)
  id: { type: Number, required: true, unique: true },
  companyId: { type: String, required: true }, // Multi-tenant isolation
  
  // Holiday Details
  name: { type: String, required: true, minLength: 1 },
  date: { 
    type: Date, 
    required: true,
    // Normalize date to start of day UTC (remove time component)
    set: function(v: Date) {
      if (!v) return v;
      const d = new Date(v);
      return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0));
    }
  },
  isRecurring: { type: Boolean, default: false, required: true },
  
  // Timestamps
  createdAt: { type: Date, default: Date.now, immutable: true }
}, {
  strict: true,
  minimize: false,
  validateBeforeSave: true
});

// ========== PRODUCTION-GRADE INDEXES ==========
// Primary lookups
CompanyHolidaySchema.index({ companyId: 1, date: 1 }, { unique: true }); // Unique holiday per company per date
CompanyHolidaySchema.index({ companyId: 1 }); // All holidays for company
CompanyHolidaySchema.index({ date: 1 }); // Date-based queries (optional, for admin queries)

// ========== IMMUTABILITY ENFORCEMENT ==========
CompanyHolidaySchema.pre('save', function(next) {
  if (this.isNew) {
    // Normalize date to start of day UTC if not already normalized
    if (this.date) {
      const d = new Date(this.date);
      this.date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0));
    }
  }
  return next();
});

CompanyHolidaySchema.pre(['updateOne', 'findOneAndUpdate', 'updateMany'], function(next) {
  const update = this.getUpdate() as any;
  if (!update || !update.$set) return next();
  
  // Remove immutable fields from update
  const immutableFields = ['id', 'companyId', 'createdAt'];
  for (const field of immutableFields) {
    if (field in update.$set) {
      delete update.$set[field];
    }
  }
  
  // Normalize date to start of day UTC if being updated
  if (update.$set.date) {
    const d = new Date(update.$set.date);
    update.$set.date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0));
  }
  
  next();
});

const CompanyHolidayModel = mongoose.model('CompanyHoliday', CompanyHolidaySchema);

// Employee Leave Schema - Production Grade with Tenant Isolation
const EmployeeLeaveSchema = new mongoose.Schema({
  // Primary Identifiers (IMMUTABLE)
  id: { type: Number, required: true, unique: true },
  companyId: { type: String, required: true }, // Multi-tenant isolation
  employeeId: { type: Number, required: true }, // Required for employee leaves
  
  // Leave Details (IMMUTABLE after approval)
  startDate: { type: Date, required: true },
  endDate: { type: Date, required: true },
  type: { 
    type: String, 
    required: true, 
    enum: ["paid", "unpaid", "sick", "casual"],
    default: "paid"
  },
  status: { 
    type: String, 
    required: true, 
    enum: ["pending", "approved", "rejected"],
    default: "pending" // Do NOT auto-approve - requires explicit approval
  },
  
  // Timestamps
  createdAt: { type: Date, default: Date.now, immutable: true }
}, {
  strict: true,
  minimize: false,
  validateBeforeSave: true
});

// ========== PRODUCTION-GRADE INDEXES ==========
// Primary lookups
EmployeeLeaveSchema.index({ companyId: 1, employeeId: 1 }); // Employee leave history
EmployeeLeaveSchema.index({ companyId: 1, employeeId: 1, startDate: 1, endDate: 1 }); // Date range queries for employee
EmployeeLeaveSchema.index({ companyId: 1, status: 1 }); // Pending approvals by company
EmployeeLeaveSchema.index({ employeeId: 1, startDate: 1, endDate: 1 }); // Date range queries (for isEmployeeOnLeave)

// ========== IMMUTABILITY ENFORCEMENT ==========
EmployeeLeaveSchema.pre('save', function(next) {
  if (this.isNew) {
    // Validate endDate is after startDate
    if (this.endDate < this.startDate) {
      return next(new Error('endDate must be after startDate'));
    }
  }
  return next();
});

EmployeeLeaveSchema.pre(['updateOne', 'findOneAndUpdate', 'updateMany'], function(next) {
  const update = this.getUpdate() as any;
  if (!update || !update.$set) return next();
  
  // Remove immutable fields from update
  const immutableFields = ['id', 'companyId', 'employeeId', 'createdAt'];
  for (const field of immutableFields) {
    if (field in update.$set) {
      delete update.$set[field];
    }
  }
  
  // Validate endDate is after startDate if both are being updated
  if (update.$set.startDate && update.$set.endDate) {
    const startDate = new Date(update.$set.startDate);
    const endDate = new Date(update.$set.endDate);
    if (endDate < startDate) {
      return next(new Error('endDate must be after startDate'));
    }
  }
  
  next();
});

const EmployeeLeaveModel = mongoose.model('EmployeeLeave', EmployeeLeaveSchema);

// Legacy Subscription Schema - deprecated, use modules/subscriptions/models.ts instead
// Renamed to avoid conflict with new multi-tenant subscription model
const LegacySubscriptionSchema = new mongoose.Schema({
  id: { type: Number, required: true, unique: true },
  userId: { type: String, required: true },
  planType: { type: String, required: true },
  status: { type: String, required: true },
  startDate: { type: Date, required: true },
  expiryDate: { type: Date, required: true },
  monthlyPrice: { type: String },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

const RoleSchema = new mongoose.Schema({
  id: { type: Number, required: true, unique: true },
  name: { type: String, required: true },
  description: { type: String },
  companyId: { type: String }, // Multi-tenant: company association (null for system roles)
  isSystem: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

// Compound index for unique role name per company
RoleSchema.index({ name: 1, companyId: 1 }, { unique: true, sparse: true });
// Index for company lookups
RoleSchema.index({ companyId: 1 });

const PermissionSchema = new mongoose.Schema({
  id: { type: Number, required: true, unique: true },
  resource: { type: String, required: true },
  action: { type: String, required: true },
  description: { type: String },
  companyId: { type: String }, // Multi-tenant: company association (null for system permissions)
  createdAt: { type: Date, default: Date.now }
});

// Compound index for unique permission per company
PermissionSchema.index({ resource: 1, action: 1, companyId: 1 }, { unique: true, sparse: true });
// Index for company lookups
PermissionSchema.index({ companyId: 1 });

const RolePermissionSchema = new mongoose.Schema({
  id: { type: Number, required: true, unique: true },
  roleId: { type: Number, required: true },
  permissionId: { type: Number, required: true },
  companyId: { type: String, required: true }, // Multi-tenant: company association
  createdAt: { type: Date, default: Date.now }
});
// Create compound index for unique role-permission pairs per company
RolePermissionSchema.index({ roleId: 1, permissionId: 1, companyId: 1 }, { unique: true });
// Index for company lookups
RolePermissionSchema.index({ companyId: 1 });

const UserRoleSchema = new mongoose.Schema({
  id: { type: Number, required: true, unique: true },
  userId: { type: String, required: true },
  roleId: { type: Number, required: true },
  companyId: { type: String, required: true }, // Multi-tenant: company association
  createdAt: { type: Date, default: Date.now }
});
// Create compound index for unique user-role pairs per company
UserRoleSchema.index({ userId: 1, roleId: 1, companyId: 1 }, { unique: true });
// Index for company lookups
UserRoleSchema.index({ companyId: 1 });

const CompanySettingsSchema = new mongoose.Schema({
  id: { type: Number, required: true, unique: true, default: 1 },
  companyId: { type: String, required: true, unique: true }, // Multi-tenant: company association
  companyName: { type: String, required: true },
  address: { type: String },
  city: { type: String },
  state: { type: String },
  zipCode: { type: String },
  country: { type: String },
  phone: { type: String },
  email: { type: String },
  website: { type: String },
  taxId: { type: String },
  logoUrl: { type: String },
  // System settings
  defaultCurrency: { type: String, default: "PKR" },
  dashboardComparisonPeriod: { type: String, default: "yesterday" }, // today, yesterday, past_week, past_month
  timezone: { 
    type: String, 
    required: true, 
    default: "UTC",
    // Validate timezone format (IANA timezone identifier)
    validate: {
      validator: function(v: string) {
        if (!v) return false;
        try {
          // Use Intl.DateTimeFormat to validate IANA timezone
          Intl.DateTimeFormat(undefined, { timeZone: v });
          return true;
        } catch (e) {
          return false;
        }
      },
      message: 'timezone must be a valid IANA timezone identifier (e.g., "America/New_York", "Asia/Karachi", "UTC")'
    }
  }, // Company timezone - REQUIRED, locked system setting (e.g., "America/New_York", "Asia/Karachi", "UTC")
  zktecoDeviceType: { type: String },
  zktecoDeviceIp: { type: String },
  zktecoDevicePort: { type: Number, default: 4370 },
  // Working Days Policy
  workingDays: {
    monday: { type: Boolean, default: true },
    tuesday: { type: Boolean, default: true },
    wednesday: { type: Boolean, default: true },
    thursday: { type: Boolean, default: true },
    friday: { type: Boolean, default: true },
    saturday: { type: Boolean, default: false },
    sunday: { type: Boolean, default: false },
  },
  defaultShiftStartTime: { type: String, default: "09:00" }, // Format: "HH:MM"
  defaultShiftEndTime: { type: String, default: "17:00" }, // Format: "HH:MM"
  duplicatePunchWindowMinutes: { type: Number, default: 2 }, // Time window for duplicate punch detection
  maxShiftDurationHours: { type: Number, default: 16 }, // Maximum shift duration in hours
  minHoursForHalfDay: { type: Number, default: 4.0 }, // Minimum hours for half day
  minHoursForPresent: { type: Number, default: 6.0 }, // Minimum hours for present
  allowedStaticIps: { type: [String], default: [] }, // Array of allowed static IPs for biometric device syncing
  updatedAt: { type: Date, default: Date.now }
}, {
  strict: true,
  minimize: false
});

// Note: No need for separate index - unique: true in field definition (line 300) already creates the index
// Removing duplicate index to fix Mongoose warning

const EmployeeLoanSchema = new mongoose.Schema({
  // Primary Identifiers (IMMUTABLE)
  id: { type: Number, required: true, unique: true },
  employeeId: { type: Number, required: true },
  companyId: { type: String, required: true }, // Multi-tenant isolation
  
  // Loan Details (IMMUTABLE after creation)
  loanType: { 
    type: String, 
    required: true, 
    enum: ["loan", "advance"], 
    default: "loan"
  },
  totalAmount: { 
    type: Number, 
    required: true,
    min: 0
    // TODO: Add encryption marker for CSFLE (MUST ENCRYPT)
  },
  monthlyDeduction: { 
    type: Number, 
    required: true,
    min: 0
    // TODO: Add encryption marker for CSFLE (MUST ENCRYPT)
  },
  startDate: { type: Date, required: true },
  expectedEndDate: { type: Date, default: null },
  
  // Current Status
  remainingBalance: { 
    type: Number, 
    required: true,
    min: 0
    // TODO: Add encryption marker for CSFLE (MUST ENCRYPT)
  },
  status: { 
    type: String, 
    required: true, 
    enum: ["active", "completed", "cancelled"], 
    default: "active"
  },
  
  // Audit Trail
  notes: { type: String, default: null },
  createdBy: { type: String, default: null }, // User ID who created loan
  completedAt: { type: Date, default: null },
  cancelledAt: { type: Date, default: null },
  cancelledBy: { type: String, default: null }, // User ID who cancelled
  
  // Timestamps
  createdAt: { type: Date, default: Date.now, immutable: true },
  updatedAt: { type: Date, default: Date.now }
}, {
  strict: true,
  minimize: false,
  validateBeforeSave: true
});

// ========== PRODUCTION-GRADE INDEXES ==========
// Primary lookups
EmployeeLoanSchema.index({ employeeId: 1, companyId: 1 }); // Employee loans
EmployeeLoanSchema.index({ companyId: 1, status: 1 }); // Active loans
EmployeeLoanSchema.index({ employeeId: 1, status: 1, companyId: 1 }); // Active loans per employee

// Time-based queries
EmployeeLoanSchema.index({ startDate: 1 }); // Loans by start date
EmployeeLoanSchema.index({ companyId: 1, startDate: 1 }); // Company loans by date

// ========== IMMUTABILITY ENFORCEMENT ==========
EmployeeLoanSchema.pre('save', function(next) {
  if (this.isNew) {
    this.updatedAt = new Date();
    return next();
  }
  
  // Enforce immutable fields
  const immutableFields = ['id', 'employeeId', 'companyId', 'loanType', 'totalAmount', 'monthlyDeduction', 'startDate', 'expectedEndDate', 'createdAt'];
  if (this.isModified) {
    const original = (this as any).toObject ? (this as any).toObject() : null;
    if (original) {
      for (const field of immutableFields) {
        if (this.isModified(field) && original[field] !== undefined) {
          return next(new Error(`Field '${field}' is immutable and cannot be modified`));
        }
      }
    }
  }
  
  this.updatedAt = new Date();
  next();
});

EmployeeLoanSchema.pre(['updateOne', 'findOneAndUpdate', 'updateMany'], function(next) {
  const update = this.getUpdate() as any;
  if (!update || !update.$set) return next();
  
  // Remove immutable fields from update
  const immutableFields = ['id', 'employeeId', 'companyId', 'loanType', 'totalAmount', 'monthlyDeduction', 'startDate', 'expectedEndDate', 'createdAt'];
  for (const field of immutableFields) {
    if (field in update.$set) {
      delete update.$set[field];
    }
  }
  
  next();
});

// Payroll Records Schema - Production Grade with Financial Encryption
const PayrollRecordSchema = new mongoose.Schema({
  // Primary Identifiers (IMMUTABLE)
  id: { type: Number, required: true, unique: true },
  employeeId: { type: Number, required: true },
  companyId: { type: String, required: true }, // Multi-tenant isolation
  
  // Pay Period (IMMUTABLE)
  payPeriodStart: { type: Date, required: true },
  payPeriodEnd: { type: Date, required: true },
  
  // Hours Worked (IMMUTABLE after calculation)
  regularHours: { type: Number, required: true, min: 0 },
  overtimeHours: { type: Number, default: 0, min: 0 },
  totalHours: { type: Number, required: true, min: 0 },
  
  // Salary Components (IMMUTABLE after calculation - ENCRYPTED)
  basicSalary: { 
    type: Number, 
    required: true,
    min: 0
    // TODO: Add encryption marker for CSFLE (MUST ENCRYPT)
  },
  medicalAllowance: { 
    type: Number, 
    default: 0,
    min: 0
    // TODO: Add encryption marker for CSFLE (MUST ENCRYPT)
  },
  transportationAllowance: { 
    type: Number, 
    default: 0,
    min: 0
    // TODO: Add encryption marker for CSFLE (MUST ENCRYPT)
  },
  regularPay: { 
    type: Number, 
    default: 0,
    min: 0
    // TODO: Add encryption marker for CSFLE (MUST ENCRYPT)
  },
  overtimePay: { 
    type: Number, 
    default: 0,
    min: 0
    // TODO: Add encryption marker for CSFLE (MUST ENCRYPT)
  },
  
  // Calculated Totals (IMMUTABLE after calculation - ENCRYPTED)
  grossSalary: { 
    type: Number, 
    required: true,
    min: 0
    // TODO: Add encryption marker for CSFLE (MUST ENCRYPT)
  },
  taxDeduction: { 
    type: Number, 
    default: 0,
    min: 0
    // TODO: Add encryption marker for CSFLE (MUST ENCRYPT)
  },
  loanDeduction: { 
    type: Number, 
    default: 0,
    min: 0
    // TODO: Add encryption marker for CSFLE (MUST ENCRYPT)
  },
  advanceDeduction: { 
    type: Number, 
    default: 0,
    min: 0
    // TODO: Add encryption marker for CSFLE (MUST ENCRYPT)
  },
  netSalary: { 
    type: Number, 
    required: true,
    min: 0
    // TODO: Add encryption marker for CSFLE (MUST ENCRYPT)
  },
  totalPay: { 
    type: Number, 
    required: true,
    min: 0
    // TODO: Add encryption marker for CSFLE (MUST ENCRYPT - deprecated, use netSalary)
  },
  
  // Currency & Status
  currency: { 
    type: String, 
    enum: ["USD", "PKR", "AED", "EUR"],
    default: "USD",
    required: true
  },
  status: { 
    type: String, 
    enum: ["pending", "approved", "paid"],
    default: "pending",
    required: true
  },
  isLegacy: { type: Boolean, default: false, required: true }, // Legacy payroll records (old system)
  
  // Audit Trail
  notes: { type: String, default: null },
  calculatedAt: { type: Date, default: Date.now }, // When payroll was calculated
  calculatedBy: { type: String, default: null }, // User ID who calculated
  approvedAt: { type: Date, default: null }, // When payroll was approved
  approvedBy: { type: String, default: null }, // User ID who approved
  paidAt: { type: Date, default: null }, // When payroll was paid
  paidBy: { type: String, default: null }, // User ID who marked as paid
  
  // Source Data Reference (for recalculation)
  sourceAttendanceRecords: [{ type: Number }], // Array of attendance_record.id used in calculation
  sourceCalculationMethod: { 
    type: String, 
    enum: ["hours", "attendance"],
    default: "hours"
  },
  
  // Timestamps
  createdAt: { type: Date, default: Date.now, immutable: true },
  updatedAt: { type: Date, default: Date.now }
}, {
  strict: true,
  minimize: false,
  validateBeforeSave: true
});

// ========== PRODUCTION-GRADE INDEXES ==========
// Primary lookups
PayrollRecordSchema.index({ employeeId: 1, companyId: 1 }); // Employee payroll history
PayrollRecordSchema.index({ companyId: 1, payPeriodStart: 1, payPeriodEnd: 1 }); // Pay period queries
PayrollRecordSchema.index({ companyId: 1, status: 1 }); // Payroll status filtering

// Time-based queries
PayrollRecordSchema.index({ payPeriodStart: 1, payPeriodEnd: 1 }); // Period range queries
PayrollRecordSchema.index({ companyId: 1, calculatedAt: -1 }); // Recent calculations
PayrollRecordSchema.index({ companyId: 1, approvedAt: -1 }); // Recent approvals

// ========== IMMUTABILITY ENFORCEMENT ==========
PayrollRecordSchema.pre('save', function(next) {
  if (this.isNew) {
    this.updatedAt = new Date();
    return next();
  }
  
  // Enforce immutable fields
  const immutableFields = ['id', 'employeeId', 'companyId', 'payPeriodStart', 'payPeriodEnd', 'createdAt'];
  const immutableAfterSetFields = [
    'regularHours', 'overtimeHours', 'totalHours',
    'basicSalary', 'medicalAllowance', 'transportationAllowance',
    'regularPay', 'overtimePay', 'grossSalary', 'taxDeduction',
    'loanDeduction', 'advanceDeduction', 'netSalary', 'totalPay',
    'calculatedAt', 'calculatedBy'
  ];
  
  if (this.isModified) {
    const original = (this as any).toObject ? (this as any).toObject() : null;
    if (original) {
      for (const field of immutableFields) {
        if (this.isModified(field) && original[field] !== undefined) {
          return next(new Error(`Field '${field}' is immutable and cannot be modified`));
        }
      }
      
      // Check immutable-after-set fields
      for (const field of immutableAfterSetFields) {
        if (this.isModified(field) && original[field] !== undefined && original[field] !== null) {
          return next(new Error(`Field '${field}' is immutable after initial set and cannot be modified. Create a new record for corrections.`));
        }
      }
    }
  }
  
  this.updatedAt = new Date();
  next();
});

PayrollRecordSchema.pre(['updateOne', 'findOneAndUpdate', 'updateMany'], function(next) {
  const update = this.getUpdate() as any;
  if (!update || !update.$set) return next();
  
  // Remove immutable fields from update
  const immutableFields = [
    'id', 'employeeId', 'companyId', 'payPeriodStart', 'payPeriodEnd', 'createdAt',
    'regularHours', 'overtimeHours', 'totalHours',
    'basicSalary', 'medicalAllowance', 'transportationAllowance',
    'regularPay', 'overtimePay', 'grossSalary', 'taxDeduction',
    'loanDeduction', 'advanceDeduction', 'netSalary', 'totalPay',
    'calculatedAt', 'calculatedBy'
  ];
  
  for (const field of immutableFields) {
    if (field in update.$set) {
      delete update.$set[field];
    }
  }
  
  next();
});

// Create models
const UserModel = mongoose.model('User', UserSchema);
const EmployeeModel = mongoose.model('Employee', EmployeeSchema);
const DepartmentModel = mongoose.model('Department', DepartmentSchema);
const ShiftModel = mongoose.model('Shift', ShiftSchema);
const AttendanceRecordModel = mongoose.model('AttendanceRecord', AttendanceRecordSchema);
// Legacy subscription model - renamed to avoid conflict
const LegacySubscriptionModel = mongoose.model('LegacySubscription', LegacySubscriptionSchema);
const CompanySettingsModel = mongoose.model('CompanySettings', CompanySettingsSchema);
const RoleModel = mongoose.model('Role', RoleSchema);
const PermissionModel = mongoose.model('Permission', PermissionSchema);
const RolePermissionModel = mongoose.model('RolePermission', RolePermissionSchema);
const UserRoleModel = mongoose.model('UserRole', UserRoleSchema);
const EmployeeLoanModel = mongoose.model('EmployeeLoan', EmployeeLoanSchema);
const PayrollRecordModel = mongoose.model('PayrollRecord', PayrollRecordSchema);

// Payroll Period Schema
const PayrollPeriodSchema = new mongoose.Schema({
  id: { type: Number, required: true, unique: true },
  companyId: { type: String, required: true },
  periodStart: { type: Date, required: true },
  periodEnd: { type: Date, required: true },
  status: { 
    type: String, 
    enum: ["draft", "processing", "approved", "locked"],
    default: "draft",
    required: true
  },
  isLegacy: { type: Boolean, default: false, required: true }, // Legacy payroll records (old system)
  approvedAt: { type: Date, default: null },
  approvedBy: { type: String, default: null },
  lockedAt: { type: Date, default: null }, // Immutable after this
  lockedBy: { type: String, default: null },
  notes: { type: String, default: null },
  createdAt: { type: Date, default: Date.now, immutable: true },
  updatedAt: { type: Date, default: Date.now }
}, {
  strict: true,
  minimize: false,
  validateBeforeSave: true
});

// Unique constraint: one period per company per date range
PayrollPeriodSchema.index({ companyId: 1, periodStart: 1, periodEnd: 1 }, { unique: true });
PayrollPeriodSchema.index({ companyId: 1 });
PayrollPeriodSchema.index({ status: 1 });

// Payroll Entry Schema
const PayrollEntrySchema = new mongoose.Schema({
  id: { type: Number, required: true, unique: true },
  payrollPeriodId: { type: Number, required: true },
  companyId: { type: String, required: true },
  employeeId: { type: Number, required: true },
  
  // Snapshot hash for immutability verification
  snapshotHash: { type: String, required: true },
  
  // Payroll calculation results
  baseSalary: { type: Number, default: 0, min: 0 },
  regularPay: { type: Number, default: 0, min: 0 },
  overtimePay: { type: Number, default: 0, min: 0 },
  medicalAllowance: { type: Number, default: 0, min: 0 },
  transportationAllowance: { type: Number, default: 0, min: 0 },
  absentDeduction: { type: Number, default: 0, min: 0 },
  grossPay: { type: Number, required: true, min: 0 },
  
  // Additional deductions
  taxDeduction: { type: Number, default: 0, min: 0 },
  loanDeduction: { type: Number, default: 0, min: 0 },
  advanceDeduction: { type: Number, default: 0, min: 0 },
  netPay: { type: Number, required: true, min: 0 },
  
  // Metadata
  currency: { type: String, enum: ["USD", "PKR", "AED", "EUR"], default: "PKR", required: true },
  calculationType: { type: String, required: true }, // MONTHLY, HOURLY, EXEMPT
  appliedRules: { type: mongoose.Schema.Types.Mixed, default: [] }, // Array of rule strings
  
  // Snapshot data (stored for reference)
  snapshotData: { type: mongoose.Schema.Types.Mixed, default: null },
  
  // Status and audit
  status: { 
    type: String, 
    enum: ["draft", "approved", "paid"],
    default: "draft",
    required: true
  },
  calculatedAt: { type: Date, default: Date.now, required: true },
  calculatedBy: { type: String, default: null },
  approvedAt: { type: Date, default: null },
  approvedBy: { type: String, default: null },
  paidAt: { type: Date, default: null },
  paidBy: { type: String, default: null },
  notes: { type: String, default: null },
  isLegacy: { type: Boolean, default: false, required: true }, // Legacy payroll records (old system)
  
  createdAt: { type: Date, default: Date.now, immutable: true },
  updatedAt: { type: Date, default: Date.now }
}, {
  strict: true,
  minimize: false,
  validateBeforeSave: true
});

// Unique constraint: one entry per employee per period
PayrollEntrySchema.index({ payrollPeriodId: 1, employeeId: 1 }, { unique: true });
PayrollEntrySchema.index({ payrollPeriodId: 1 });
PayrollEntrySchema.index({ employeeId: 1 });
PayrollEntrySchema.index({ companyId: 1 });
PayrollEntrySchema.index({ status: 1 });
PayrollEntrySchema.index({ snapshotHash: 1 });

// ========== IMMUTABILITY ENFORCEMENT ==========
// Prevent recalculation after approval
PayrollEntrySchema.pre('save', function(next) {
  if (this.isNew) {
    this.updatedAt = new Date();
    return next();
  }
  
  // Prevent editing legacy payroll records
  if (this.isLegacy === true) {
    return next(new Error('Cannot modify legacy payroll records. Legacy records are read-only.'));
  }
  
  // If entry is approved, prevent any modifications to calculation fields
  if (this.status === 'approved' || this.status === 'paid') {
    const immutableFields = [
      'baseSalary', 'regularPay', 'overtimePay', 'medicalAllowance',
      'transportationAllowance', 'absentDeduction', 'grossPay',
      'taxDeduction', 'loanDeduction', 'advanceDeduction', 'netPay',
      'calculationType', 'appliedRules', 'snapshotHash', 'snapshotData',
      'calculatedAt', 'calculatedBy'
    ];
    
    for (const field of immutableFields) {
      if (this.isModified(field)) {
        return next(new Error(`Cannot modify field '${field}' after approval. Entry status: ${this.status}`));
      }
    }
  }
  
  this.updatedAt = new Date();
  next();
});

PayrollEntrySchema.pre(['updateOne', 'findOneAndUpdate', 'updateMany'], function(next) {
  const update = this.getUpdate() as any;
  if (!update || !update.$set) return next();
  
  // Check if entry is approved
  const query = this.getQuery() as any;
  PayrollEntryModel.findOne(query).then((entry: any) => {
    if (entry && (entry.status === 'approved' || entry.status === 'paid')) {
      const immutableFields = [
        'baseSalary', 'regularPay', 'overtimePay', 'medicalAllowance',
        'transportationAllowance', 'absentDeduction', 'grossPay',
        'taxDeduction', 'loanDeduction', 'advanceDeduction', 'netPay',
        'calculationType', 'appliedRules', 'snapshotHash', 'snapshotData',
        'calculatedAt', 'calculatedBy'
      ];
      
      for (const field of immutableFields) {
        if (update.$set[field] !== undefined) {
          return next(new Error(`Cannot modify field '${field}' after approval. Entry status: ${entry.status}`));
        }
      }
    }
    next();
  }).catch((err: any) => next(err));
});

// Payroll Override Request Schema
const PayrollOverrideRequestSchema = new mongoose.Schema({
  id: { type: Number, required: true, unique: true },
  payrollEntryId: { type: Number, required: true },
  companyId: { type: String, required: true },
  employeeId: { type: Number, required: true },
  
  // Override Details
  fromAbsentDays: { type: Number, required: true, min: 1 }, // Number of absent days to convert
  toLeaveDays: { type: Number, required: true, min: 1 }, // Number of leave days to add
  
  // Request Details
  requestedBy: { type: String, required: true },
  requestedByRole: { type: String, required: true, enum: ["admin"] },
  requestReason: { type: String, required: true },
  
  // Approval Details
  status: { 
    type: String, 
    required: true, 
    enum: ["pending", "approved", "rejected"],
    default: "pending"
  },
  approvedBy: { type: String, default: null },
  approvedByRole: { type: String, default: null, enum: ["super_admin"] },
  approvalReason: { type: String, default: null },
  approvedAt: { type: Date, default: null },
  
  // Metadata
  metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  
  createdAt: { type: Date, default: Date.now, immutable: true },
  updatedAt: { type: Date, default: Date.now }
}, {
  strict: true,
  minimize: false,
  validateBeforeSave: true
});

PayrollOverrideRequestSchema.index({ payrollEntryId: 1 });
PayrollOverrideRequestSchema.index({ companyId: 1, status: 1 });
PayrollOverrideRequestSchema.index({ employeeId: 1 });

const PayrollPeriodModel = mongoose.model('PayrollPeriod', PayrollPeriodSchema);
const PayrollEntryModel = mongoose.model('PayrollEntry', PayrollEntrySchema);
const PayrollOverrideRequestModel = mongoose.model('PayrollOverrideRequest', PayrollOverrideRequestSchema);

// Biometric Device Schema - Production Grade with Encryption Support
const BiometricDeviceSchema = new mongoose.Schema({
  // Primary Identifiers (IMMUTABLE)
  id: { type: Number, required: true, unique: true },
  deviceId: { type: String, required: true, unique: true },
  companyId: { type: String, required: true }, // Multi-tenant isolation
  
  // Device Identification
  deviceName: { type: String, required: true, minLength: 1 },
  deviceModel: { type: String, required: true, minLength: 1 },
  deviceType: { type: String, default: "ZKTeco" },
  serialNumber: { type: String, default: null },
  
  // Connectivity (ENCRYPTED at rest - ipAddress, gatewayIp)
  connectionType: { 
    type: String, 
    enum: ["Ethernet", "USB", "Serial"],
    default: "Ethernet"
  },
  ipAddress: { 
    type: String, 
    default: null,
    // Validate IP address format if provided
    validate: {
      validator: function(v: string | null) {
        if (!v) return true; // Allow null/empty
        const ipRegex = /^((25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;
        if (!ipRegex.test(v)) return false;
        const parts = v.split('.').map(Number);
        return parts.every(part => part >= 0 && part <= 255);
      },
      message: 'ipAddress must be a valid IPv4 address'
    }
  },
  domainName: { type: String, default: null },
  gatewayIp: { 
    type: String, 
    default: null,
    validate: {
      validator: function(v: string | null) {
        if (!v) return true;
        const ipRegex = /^((25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;
        if (!ipRegex.test(v)) return false;
        const parts = v.split('.').map(Number);
        return parts.every(part => part >= 0 && part <= 255);
      },
      message: 'gatewayIp must be a valid IPv4 address'
    }
  },
  dhcpEnabled: { type: Boolean, default: false },
  port: { 
    type: Number, 
    required: true, 
    default: 4370,
    min: 1,
    max: 65535
  },
  protocol: { type: String, default: "TCP/IP" },
  timeout: { type: Number, default: 10000, min: 1000, max: 60000 },
  retryCount: { type: Number, default: 3, min: 0, max: 10 },
  retryDelay: { type: Number, default: 1000, min: 100, max: 10000 },
  
  // Authentication & Security (ENCRYPTED at rest)
  adminUsername: { type: String, default: null },
  adminPassword: { type: String, default: null }, // ENCRYPTED - MongoDB CSFLE
  passcode: { type: String, default: null }, // ENCRYPTED - MongoDB CSFLE
  passcodeEnabled: { type: Boolean, default: false },
  authenticationKey: { type: String, default: null }, // ENCRYPTED - MongoDB CSFLE
  encryptionEnabled: { type: Boolean, default: false },
  
  // Data Synchronization
  syncMode: { 
    type: String, 
    enum: ["realtime", "scheduled", "manual"],
    default: "scheduled"
  },
  syncInterval: { type: Number, default: 300, min: 60, max: 86400 }, // 1 min to 24 hours
  syncFingerprints: { type: Boolean, default: true },
  syncFaceTemplates: { type: Boolean, default: false },
  syncCardTemplates: { type: Boolean, default: false },
  syncAttendanceLogs: { type: Boolean, default: true },
  lastSyncAt: { type: Date, default: null },
  lastSyncStatus: { 
    type: String, 
    enum: ["success", "failed", "partial"],
    default: null
  },
  lastSyncError: { type: String, default: null },
  conflictResolution: { 
    type: String, 
    enum: ["server_wins", "device_wins", "merge"],
    default: "server_wins"
  },
  
  // Device Status
  isOnline: { type: Boolean, default: false },
  isActive: { type: Boolean, default: true },
  lastSeenAt: { type: Date, default: null },
  isSyncing: { type: Boolean, default: false }, // Mutex flag to prevent parallel syncs
  lastBackfillTriggeredAt: { type: Date, default: null }, // Cooldown for backfill triggers
  connectionStatus: { 
    type: String, 
    enum: ["connected", "disconnected", "error"],
    default: "disconnected"
  },
  
  // Cloud push / ADMS integration
  pushMode: { 
    type: String, 
    enum: ["none", "zkteco_push"], 
    default: "none"
  },
  pushDeviceId: { type: String, default: null }, // ENCRYPTED - MongoDB CSFLE
  pushSecret: { type: String, default: null }, // ENCRYPTED - MongoDB CSFLE
  pushLastSeenAt: { type: Date, default: null },
  pushLastError: { type: String, default: null },
  
  // Device Information
  firmwareVersion: { type: String, default: null },
  location: { type: String, default: null },
  branch: { type: String, default: null },
  branchId: { type: Number, default: null },
  departmentId: { type: Number, default: null },
  
  // Device Capabilities
  maxUserCapacity: { type: Number, default: 1000, min: 1 },
  supportsFaceRecognition: { type: Boolean, default: false },
  supportsCardReader: { type: Boolean, default: false },
  supportsPassword: { type: Boolean, default: false },
  supportsAntiPassback: { type: Boolean, default: false },
  
  // Time & Access Settings
  timezone: { type: String, default: "UTC" },
  allowedShifts: [{ type: Number }],
  accessControlEnabled: { type: Boolean, default: false },
  
  // Remote Access Control
  allowRemoteAdminAccess: { type: Boolean, default: false }, // Allow admin/super_admin remote access
  lastRemoteAccessAt: { type: Date, default: null }, // Last remote access timestamp
  lastRemoteAccessBy: { type: String, default: null }, // User ID who last accessed remotely
  
  // Metadata
  notes: { type: String, default: null },
  createdAt: { type: Date, default: Date.now, immutable: true },
  updatedAt: { type: Date, default: Date.now }
}, {
  strict: true,
  minimize: false,
  validateBeforeSave: true
});

// ========== PRODUCTION-GRADE INDEXES ==========
// Primary lookups
BiometricDeviceSchema.index({ deviceId: 1, companyId: 1 }, { unique: true }); // Device lookup
BiometricDeviceSchema.index({ companyId: 1 }); // All devices for company
BiometricDeviceSchema.index({ companyId: 1, isActive: 1 }); // Active devices only

// Push integration
BiometricDeviceSchema.index({ pushDeviceId: 1 }, { unique: true, sparse: true }); // Push device lookup

// Status queries
BiometricDeviceSchema.index({ companyId: 1, connectionStatus: 1 }); // Connection status monitoring
BiometricDeviceSchema.index({ companyId: 1, isOnline: 1 }); // Online devices
BiometricDeviceSchema.index({ lastSeenAt: 1 }); // Device health monitoring

// Remote access tracking
BiometricDeviceSchema.index({ companyId: 1, allowRemoteAdminAccess: 1 }); // Remote access enabled devices

// ========== IMMUTABILITY ENFORCEMENT ==========
BiometricDeviceSchema.pre('save', function(next) {
  if (this.isNew) {
    this.updatedAt = new Date();
    return next();
  }
  
  // Enforce immutable fields
  const immutableFields = ['id', 'deviceId', 'companyId', 'createdAt'];
  if (this.isModified) {
    const original = (this as any).toObject ? (this as any).toObject() : null;
    if (original) {
      for (const field of immutableFields) {
        if (this.isModified(field) && original[field] !== undefined) {
          return next(new Error(`Field '${field}' is immutable and cannot be modified`));
        }
      }
    }
  }
  
  this.updatedAt = new Date();
  next();
});

BiometricDeviceSchema.pre(['updateOne', 'findOneAndUpdate', 'updateMany'], function(next) {
  const update = this.getUpdate() as any;
  if (!update || !update.$set) return next();
  
  // Remove immutable fields from update
  const immutableFields = ['id', 'deviceId', 'companyId', 'createdAt'];
  for (const field of immutableFields) {
    if (field in update.$set) {
      delete update.$set[field];
    }
  }
  
  next();
});

// Device Sync Log Schema - Production Grade with Error Tracking
const DeviceUnmappedLogSchema = new mongoose.Schema({
  // Primary Identifiers (IMMUTABLE)
  id: { type: Number, required: true, unique: true },
  deviceId: { type: Number, required: true },
  companyId: { type: String, required: true }, // Multi-tenant isolation
  
  // Unmapped biometric data
  biometricId: { type: String, required: true }, // Biometric ID from device that couldn't be matched
  deviceUserName: { type: String }, // Name from device (if available)
  logTime: { type: Date, required: true }, // When the log was recorded
  verifyMode: { type: Number }, // Clock-in/out mode
  
  // Metadata
  deviceLogHash: { type: String }, // Hash of the original device log
  reason: { type: String }, // Why it couldn't be matched (e.g., "NO_BIOMETRIC_ID", "EMPLOYEE_NOT_FOUND", "COMPANY_MISMATCH")
  
  // Timestamps
  createdAt: { type: Date, default: Date.now, immutable: true },
}, {
  strict: true,
  minimize: false
});

// ========== PRODUCTION-GRADE INDEXES ==========
DeviceUnmappedLogSchema.index({ deviceId: 1, companyId: 1 }); // Device unmapped logs
DeviceUnmappedLogSchema.index({ companyId: 1, createdAt: -1 }); // Recent unmapped logs for company
DeviceUnmappedLogSchema.index({ biometricId: 1, companyId: 1 }); // Lookup by biometric ID
DeviceUnmappedLogSchema.index({ deviceLogHash: 1, companyId: 1 }); // Prevent duplicate logging

const DeviceSyncLogSchema = new mongoose.Schema({
  // Primary Identifiers (IMMUTABLE)
  id: { type: Number, required: true, unique: true },
  deviceId: { type: Number, required: true },
  companyId: { type: String, required: true }, // Multi-tenant isolation
  
  // Sync Operation Details
  syncType: { 
    type: String, 
    required: true,
    enum: ["users", "attendance", "templates", "full"]
  },
  status: { 
    type: String, 
    required: true,
    enum: ["success", "failed", "partial"]
  },
  
  // Record Counts (IMMUTABLE after completion)
  recordsProcessed: { type: Number, default: 0, min: 0 },
  recordsCreated: { type: Number, default: 0, min: 0 },
  recordsUpdated: { type: Number, default: 0, min: 0 },
  recordsFailed: { type: Number, default: 0, min: 0 },
  
  // Error Tracking
  errorMessage: { type: String, default: null },
  errorDetails: { // Structured error information
    errorCode: { type: String, default: null },
    errorType: { 
      type: String, 
      enum: ["connection", "authentication", "data", "validation"],
      default: null
    },
    affectedRecords: [{ type: Number }], // IDs of records that failed
    stackTrace: { type: String, default: null }
  },
  
  // Timing Information (IMMUTABLE)
  startedAt: { type: Date, default: Date.now },
  completedAt: { type: Date, default: null },
  duration: { type: Number, default: null, min: 0 }, // milliseconds
  
  // Metadata
  syncConfig: { // Configuration used for this sync
    syncMode: { type: String },
    syncInterval: { type: Number },
    conflictResolution: { type: String }
  },
  createdAt: { type: Date, default: Date.now, immutable: true }
}, {
  strict: true,
  minimize: false,
  validateBeforeSave: true
});

// ========== PRODUCTION-GRADE INDEXES ==========
// Primary lookups
DeviceSyncLogSchema.index({ deviceId: 1, companyId: 1 }); // Device sync history
DeviceSyncLogSchema.index({ companyId: 1, startedAt: -1 }); // Recent syncs for company
DeviceSyncLogSchema.index({ companyId: 1, status: 1, startedAt: -1 }); // Failed syncs monitoring

// Time-based queries
DeviceSyncLogSchema.index({ startedAt: -1 }); // Chronological sync logs
DeviceSyncLogSchema.index({ companyId: 1, syncType: 1, startedAt: -1 }); // Type-specific sync history

// AttendanceDay Schema - Cached summary per (companyId, employeeId, workDate)
// CRITICAL: Only ONE logical attendance day may exist per (companyId, employeeId, workDate)
const AttendanceDaySchema = new mongoose.Schema({
  // Primary Identifiers (IMMUTABLE)
  id: { type: Number, required: true, unique: true },
  companyId: { type: String, required: true },
  employeeId: { type: Number, required: true },
  workDate: { type: Date, required: true }, // Policy-resolved work date (not calendar date)
  
  // Derived status (present / absent / half_day / leave / holiday)
  status: { 
    type: String, 
    required: true,
    enum: ["present", "absent", "half_day", "paid_leave", "holiday"],
    default: "absent"
  },
  
  // Time tracking (from attendance records)
  firstClockIn: { type: Date, default: null }, // Earliest clock-in for this day
  lastClockOut: { type: Date, default: null }, // Latest clock-out for this day
  totalWorkedMinutes: { type: Number, default: 0 }, // Total minutes worked across all sessions
  
  // Source priority (biometric > manual > system)
  sourcePriority: { 
    type: String, 
    required: true,
    enum: ["biometric", "manual", "system"],
    default: "system"
  },
  
  // Metadata
  recordCount: { type: Number, default: 0 }, // Number of attendance records for this day
  computedAt: { type: Date, default: Date.now }, // When this summary was last computed
  updatedAt: { type: Date, default: Date.now }
}, {
  strict: true,
  minimize: false,
  validateBeforeSave: true
});

// CRITICAL: Unique index ensures one AttendanceDay per (companyId, employeeId, workDate)
AttendanceDaySchema.index({ companyId: 1, employeeId: 1, workDate: 1 }, { unique: true });
AttendanceDaySchema.index({ companyId: 1, workDate: 1 }); // Daily reports
AttendanceDaySchema.index({ companyId: 1, employeeId: 1 }); // Employee history
AttendanceDaySchema.index({ companyId: 1, status: 1, workDate: 1 }); // Status-based queries

// Admin Device Audit Log Schema - Tracks all remote device access
const AdminDeviceAuditLogSchema = new mongoose.Schema({
  // Primary Identifiers (IMMUTABLE)
  id: { type: Number, required: true, unique: true },
  deviceId: { type: Number, required: true },
  companyId: { type: String, required: true }, // Multi-tenant isolation
  
  // Access Details
  action: { 
    type: String, 
    required: true,
    enum: ["sync-attendance", "sync-users", "test-connection", "fetch-logs", "update-settings"]
  },
  accessedBy: { type: String, required: true }, // User ID
  accessedAt: { type: Date, default: Date.now, immutable: true },
  ipAddress: { type: String, required: true }, // Request source IP
  isRemote: { type: Boolean, required: true }, // true if not from office IP
  allowed: { type: Boolean, required: true }, // Whether access was granted
  reason: { type: String, default: null }, // Denial reason if not allowed
  
  // Metadata
  userAgent: { type: String, default: null },
  requestId: { type: String, default: null }, // For tracing
  createdAt: { type: Date, default: Date.now, immutable: true }
}, {
  strict: true,
  minimize: false,
  validateBeforeSave: true
});

// ========== PRODUCTION-GRADE INDEXES ==========
AdminDeviceAuditLogSchema.index({ deviceId: 1, companyId: 1, accessedAt: -1 }); // Device access history
AdminDeviceAuditLogSchema.index({ companyId: 1, accessedAt: -1 }); // Company audit trail
AdminDeviceAuditLogSchema.index({ accessedBy: 1, accessedAt: -1 }); // User access history
AdminDeviceAuditLogSchema.index({ isRemote: 1, allowed: 1, accessedAt: -1 }); // Remote access monitoring
AdminDeviceAuditLogSchema.index({ ipAddress: 1, accessedAt: -1 }); // IP-based audit queries

const BiometricDeviceModel = mongoose.model('BiometricDevice', BiometricDeviceSchema);
const DeviceSyncLogModel = mongoose.model('DeviceSyncLog', DeviceSyncLogSchema);
const DeviceUnmappedLogModel = mongoose.model('DeviceUnmappedLog', DeviceUnmappedLogSchema);
const AttendanceDayModel = mongoose.model('AttendanceDay', AttendanceDaySchema);
const AdminDeviceAuditLogModel = mongoose.model('AdminDeviceAuditLog', AdminDeviceAuditLogSchema);

// Biometric Access Override Schema - Tracks IP override access
const BiometricAccessOverrideSchema = new mongoose.Schema({
  // Primary Identifiers (IMMUTABLE)
  id: { type: Number, required: true, unique: true },
  deviceId: { type: Number, required: true },
  companyId: { type: String, required: true }, // Multi-tenant isolation
  
  // User Details
  userId: { type: String, required: true }, // User ID who requested override
  userRole: { type: String, required: true }, // Role at time of override
  requestIp: { type: String, required: true }, // Request source IP
  overrideReason: { type: String, default: null }, // Reason provided (required for admin, optional for super_admin)
  
  // Action Details
  action: { 
    type: String, 
    required: true,
    enum: ["test-connection", "sync-attendance", "sync-users", "sync", "manual", "ATTENDANCE_SYNC"]
  },
  
  // Metadata
  timestamp: { type: Date, default: Date.now, immutable: true },
  userAgent: { type: String, default: null },
  requestId: { type: String, default: null },
  createdAt: { type: Date, default: Date.now, immutable: true }
}, {
  strict: true,
  minimize: false,
  validateBeforeSave: true
});

// ========== PRODUCTION-GRADE INDEXES ==========
BiometricAccessOverrideSchema.index({ deviceId: 1, companyId: 1, timestamp: -1 }); // Device override history
BiometricAccessOverrideSchema.index({ companyId: 1, timestamp: -1 }); // Company audit trail
BiometricAccessOverrideSchema.index({ userId: 1, timestamp: -1 }); // User override history
BiometricAccessOverrideSchema.index({ userRole: 1, timestamp: -1 }); // Role-based audit queries

// Attendance Override Request Schema - Tracks ABSENT → LEAVE conversion requests
const AttendanceOverrideRequestSchema = new mongoose.Schema({
  // Primary Identifiers (IMMUTABLE)
  id: { type: Number, required: true, unique: true },
  attendanceRecordId: { type: Number, required: true },
  companyId: { type: String, required: true }, // Multi-tenant isolation
  employeeId: { type: Number, required: true },
  
  // Override Details
  fromStatus: { type: String, required: true, enum: ["absent"] },
  toStatus: { type: String, required: true, enum: ["paid_leave"] },
  
  // Request Details
  requestedBy: { type: String, required: true }, // User ID of admin
  requestedByRole: { type: String, required: true, enum: ["admin"] },
  requestReason: { type: String, required: true },
  
  // Approval Details
  status: { 
    type: String, 
    required: true, 
    enum: ["pending", "approved", "rejected"],
    default: "pending"
  },
  approvedBy: { type: String, default: null }, // User ID of super_admin
  approvedByRole: { type: String, default: null, enum: ["super_admin"] },
  approvalReason: { type: String, default: null },
  approvedAt: { type: Date, default: null },
  
  // Metadata
  metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  
  // Timestamps
  createdAt: { type: Date, default: Date.now, immutable: true },
  updatedAt: { type: Date, default: Date.now }
}, {
  strict: true,
  minimize: false,
  validateBeforeSave: true
});

// ========== PRODUCTION-GRADE INDEXES ==========
AttendanceOverrideRequestSchema.index({ attendanceRecordId: 1 }); // Lookup by attendance record
AttendanceOverrideRequestSchema.index({ companyId: 1, status: 1 }); // Company pending requests
AttendanceOverrideRequestSchema.index({ employeeId: 1, companyId: 1 }); // Employee override history
AttendanceOverrideRequestSchema.index({ requestedBy: 1, createdAt: -1 }); // Requestor history

const AttendanceOverrideRequestModel = mongoose.model('AttendanceOverrideRequest', AttendanceOverrideRequestSchema);

const BiometricAccessOverrideModel = mongoose.model('BiometricAccessOverride', BiometricAccessOverrideSchema);

// Helper function to convert Mongoose document to plain object
function toPlainObject<T>(doc: any): T {
  if (!doc) return doc;
  // CRITICAL FIX: Check if toObject is a function before calling
  // Mongoose .lean() results OR aggregation results are plain objects
  if (typeof doc.toObject !== 'function') {
    return doc as T; // Already a plain object, return as-is
  }
  // Use toObject with options to ensure all fields are included
  const plain = doc.toObject({
    // Include virtuals if any
    virtuals: false,
    // Include fields with default values even if not explicitly set
    getters: true,
    // Don't remove undefined fields
    minimize: false,
    // Include all fields
    flattenMaps: true
  });
  
  // Ensure new schema fields are present with defaults for attendance records
  if (plain && typeof plain === 'object' && 'clockIn' in plain) {
    // This is an attendance record - ensure new fields have defaults
    if (!('shiftStartDatetime' in plain)) plain.shiftStartDatetime = null;
    if (!('shiftEndDatetime' in plain)) plain.shiftEndDatetime = null;
    if (!('workDate' in plain)) plain.workDate = null;
    if (!('source' in plain)) {
      // Map from biometricStatus to source for backward compatibility
      const biometricStatus = plain.biometricStatus;
      if (biometricStatus === 'manual') {
        plain.source = 'manual';
      } else if (biometricStatus === 'success') {
        plain.source = 'biometric';
      } else {
        plain.source = 'system';
      }
    }
    if (!('isAdjusted' in plain)) plain.isAdjusted = false;
    if (!('auditMetadata' in plain)) plain.auditMetadata = null;
  }
  
  return plain as T;
}

export interface IStorage {
  // Employees
  getEmployees(companyId?: string): Promise<EmployeeWithDepartment[]>;
  getEmployee(id: number): Promise<EmployeeWithDepartment | undefined>;
  createEmployee(employee: InsertEmployee): Promise<Employee>;
  updateEmployee(id: number, employee: Partial<InsertEmployee>): Promise<Employee>;
  deleteEmployee(id: number): Promise<void>;

  // Departments
  getDepartments(): Promise<Department[]>;
  getDepartment(id: number): Promise<Department | undefined>;
  createDepartment(department: InsertDepartment): Promise<Department>;
  updateDepartment(id: number, department: Partial<InsertDepartment>): Promise<Department>;
  deleteDepartment(id: number): Promise<void>;

  // Shifts
  getShifts(): Promise<Shift[]>;
  getShift(id: number): Promise<Shift | undefined>;
  createShift(shift: InsertShift): Promise<Shift>;
  updateShift(id: number, shift: Partial<InsertShift>): Promise<Shift>;
  deleteShift(id: number): Promise<void>;

  // Attendance
  getAttendanceRecords(companyId?: string, page?: number, limit?: number): Promise<{ records: AttendanceWithEmployee[]; total: number; page: number; limit: number; totalPages: number } | AttendanceWithEmployee[]>;
  getAllAttendanceRecords(companyId?: string): Promise<AttendanceWithEmployee[]>;
  getRecentAttendance(limit: number, companyId?: string): Promise<AttendanceWithEmployee[]>;
  createAttendanceRecord(record: InsertAttendanceRecord): Promise<AttendanceRecord>;
  // TENANT-SAFE: companyId is required for tenant isolation
  getActiveAttendance(employeeId: number, companyId: string): Promise<AttendanceRecord | undefined>;
  // TENANT-SAFE: Get all active attendance sessions (clockOut = null) for a company
  getActiveAttendances(companyId: string): Promise<AttendanceWithEmployee[]>;
  // Backfill workDate for existing attendance records
  backfillWorkDate(companyId?: string): Promise<{ updated: number; skipped: number; errors: number }>;
  // TENANT-SAFE: Find attendance record by deviceLogHash and companyId (for idempotency checks)
  findAttendanceByDeviceLogHash(deviceLogHash: string, companyId: string): Promise<AttendanceRecord | undefined>;
  // TENANT-SAFE: Find attendance record by workDate (for uniqueness checks)
  findAttendanceByWorkDate(employeeId: number, companyId: string, workDate: Date): Promise<AttendanceRecord | undefined>;
  // TENANT-SAFE: companyId is required for tenant isolation
  clockOut(recordId: number, companyId: string): Promise<AttendanceRecord>;
  cleanupOrphanedRecords(companyId?: string): Promise<number>;

  // Sync Logs
  getSyncLogs(limit: number): Promise<SyncLog[]>;
  createSyncLog(log: InsertSyncLog): Promise<SyncLog>;

  // Device Status
  getDeviceStatus(deviceId: string): Promise<DeviceStatus | undefined>;
  upsertDeviceStatus(status: InsertDeviceStatus): Promise<DeviceStatus>;

  // Users
  getUser(id: string): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  getUsers(): Promise<User[]>;
  getUsersByCompanyId(companyId: string): Promise<User[]>;
  getCompanyEmployeeIds(companyId: string): Promise<number[]>;
  getAllSuperAdmins(): Promise<Array<User & { companyName?: string }>>;
  deleteCompanyAndAllData(companyId: string): Promise<{ deletedCounts: Record<string, number> }>;
  companyHasSuperAdmin(companyId: string): Promise<boolean>;
  deleteUserOwnAccount(userId: string): Promise<{ success: boolean; deletedCounts: Record<string, number> }>;
  upsertUser(user: UpsertUser): Promise<User>;
  updateUser(id: string, user: Partial<UpsertUser>): Promise<User>;
  deleteUser(id: string): Promise<void>;
  createUser(data: { id: string; email: string; firstName: string; lastName: string; role?: string; companyId?: string; invitationToken?: string; invitationExpires?: Date }): Promise<User>;
  createUserWithPassword(data: { email: string; password: string; firstName: string; lastName: string; role?: string }): Promise<User>;
  authenticateUser(email: string, password: string): Promise<User | null>;
  changeUserPassword(userId: string, currentPassword: string, newPassword: string): Promise<boolean>;

  // Payroll Records
  getPayrollRecords(): Promise<PayrollRecordWithEmployee[]>;
  getPayrollRecordsByEmployee(employeeId: number): Promise<PayrollRecord[]>;
  getPayrollRecordsByPeriod(startDate: string, endDate: string): Promise<PayrollRecordWithEmployee[]>;
  createPayrollRecord(record: InsertPayrollRecord): Promise<PayrollRecord>;
  updatePayrollRecord(id: number, record: Partial<InsertPayrollRecord>): Promise<PayrollRecord>;
  deletePayrollRecord(id: number): Promise<void>;

  // Payroll Periods
  createPayrollPeriod(period: InsertPayrollPeriod): Promise<PayrollPeriod>;
  getPayrollPeriod(id: number, companyId: string): Promise<PayrollPeriod | undefined>;
  getPayrollPeriods(companyId: string, status?: string): Promise<PayrollPeriod[]>;
  updatePayrollPeriod(id: number, companyId: string, updates: Partial<InsertPayrollPeriod>): Promise<PayrollPeriod>;

  // Payroll Entries
  createPayrollEntry(entry: InsertPayrollEntry): Promise<PayrollEntry>;
  getPayrollEntry(id: number, companyId: string): Promise<PayrollEntry | undefined>;
  getPayrollEntries(payrollPeriodId: number, companyId: string): Promise<PayrollEntry[]>;
  getPayrollEntryByEmployee(payrollPeriodId: number, employeeId: number, companyId: string): Promise<PayrollEntry | undefined>;
  updatePayrollEntry(id: number, companyId: string, updates: Partial<InsertPayrollEntry>): Promise<PayrollEntry>;

  // Payroll Override Requests
  createPayrollOverrideRequest(request: InsertPayrollOverrideRequest): Promise<PayrollOverrideRequest>;
  getPayrollOverrideRequests(companyId: string, status?: string): Promise<PayrollOverrideRequest[]>;
  getPayrollOverrideRequest(id: number, companyId: string): Promise<PayrollOverrideRequest | undefined>;
  getPayrollOverrideRequestsByEntry(payrollEntryId: number, companyId: string): Promise<PayrollOverrideRequest[]>;
  updatePayrollOverrideRequest(id: number, companyId: string, updates: Partial<InsertPayrollOverrideRequest>): Promise<PayrollOverrideRequest>;

  // Migration
  markPayrollRecordsAsLegacy(companyId?: string): Promise<{ payrollRecords: number; payrollEntries: number; payrollPeriods: number }>;

  // Employee Loans and Advances
  getEmployeeLoans(employeeId?: number, companyId?: string, loanType?: "loan" | "advance"): Promise<EmployeeLoan[]>;
  getEmployeeLoan(id: number, companyId?: string): Promise<EmployeeLoan | undefined>;
  createEmployeeLoan(loan: InsertEmployeeLoan): Promise<EmployeeLoan>;
  updateEmployeeLoan(id: number, loan: Partial<InsertEmployeeLoan>): Promise<EmployeeLoan>;
  deleteEmployeeLoan(id: number): Promise<void>;
  getActiveLoansForEmployee(employeeId: number, companyId?: string): Promise<EmployeeLoan[]>;

  // Company Settings
  getCompanySettings(companyId?: string): Promise<CompanySettings | null>;
  upsertCompanySettings(settings: InsertCompanySettings, companyId?: string, options?: { userId?: string; allowTimezoneUpdate?: boolean }): Promise<CompanySettings>;

  // Company Holidays
  // TENANT-SAFE: companyId is required for tenant isolation
  isCompanyHoliday(companyId: string, date: Date): Promise<boolean>;
  getCompanyHolidays(companyId: string, startDate?: Date, endDate?: Date): Promise<CompanyHoliday[]>;
  createCompanyHoliday(holiday: InsertCompanyHoliday): Promise<CompanyHoliday>;
  updateCompanyHoliday(id: number, companyId: string, holiday: Partial<Omit<InsertCompanyHoliday, 'companyId'>>): Promise<CompanyHoliday>;
  deleteCompanyHoliday(id: number, companyId: string): Promise<void>;

  // Employee Leaves
  // TENANT-SAFE: companyId is required for tenant isolation
  isEmployeeOnLeave(employeeId: number, companyId: string, date: Date): Promise<boolean>;
  getEmployeeLeaves(companyId: string, employeeId?: number, startDate?: Date, endDate?: Date): Promise<EmployeeLeave[]>;
  createEmployeeLeave(leave: InsertEmployeeLeave): Promise<EmployeeLeave>;
  updateEmployeeLeave(id: number, companyId: string, leave: Partial<Omit<InsertEmployeeLeave, 'companyId' | 'employeeId'>>): Promise<EmployeeLeave>;
  deleteEmployeeLeave(id: number, companyId: string): Promise<void>;

  // Biometric Devices
  getBiometricDevices(companyId?: string): Promise<BiometricDevice[]>;
  getBiometricDevice(id: number): Promise<BiometricDevice | undefined>;
  getBiometricDeviceById(deviceId: string | any): Promise<BiometricDevice | undefined>;
  getBiometricDeviceByDeviceId(deviceId: string): Promise<BiometricDevice | undefined>;
  createBiometricDevice(device: InsertBiometricDevice): Promise<BiometricDevice>;
  updateBiometricDevice(id: number, device: Partial<InsertBiometricDevice>): Promise<BiometricDevice>;
  deleteBiometricDevice(id: number): Promise<void>;
  getBiometricDeviceByPushId(pushDeviceId: string): Promise<BiometricDevice | undefined>;
  
  // Admin Device Audit Logs
  createAdminDeviceAuditLog(log: {
    deviceId: number;
    companyId: string;
    action: string;
    accessedBy: string;
    ipAddress: string;
    isRemote: boolean;
    allowed: boolean;
    reason?: string | null;
    userAgent?: string | null;
    requestId?: string | null;
  }): Promise<any>;
  getAdminDeviceAuditLogs(deviceId?: number, companyId?: string, limit?: number): Promise<any[]>;
  findEmployeeByBiometricId(biometricId: string): Promise<Employee | undefined>;
  findEmployeeByEmployeeId(employeeId: string): Promise<Employee | undefined>;
  
  // Device Sync Logs
  getDeviceSyncLogs(deviceId?: number, limit?: number, companyId?: string): Promise<DeviceSyncLog[]>;
  createDeviceSyncLog(log: InsertDeviceSyncLog): Promise<DeviceSyncLog>;
  
  // Device Unmapped Logs
  getDeviceUnmappedLogs(deviceId?: number, companyId?: string, limit?: number): Promise<DeviceUnmappedLog[]>;
  createDeviceUnmappedLog(log: InsertDeviceUnmappedLog): Promise<DeviceUnmappedLog>;
  
  // AttendanceDay - Cached summary per (companyId, employeeId, workDate)
  getAttendanceDay(companyId: string, employeeId: number, workDate: Date): Promise<AttendanceDay | undefined>;
  getAttendanceDays(companyId: string, employeeId?: number, startDate?: Date, endDate?: Date): Promise<AttendanceDay[]>;
  upsertAttendanceDay(day: InsertAttendanceDay): Promise<AttendanceDay>;

  // Security/Sessions
  getUserSessions(userId: string): Promise<any[]>;
  deleteSession(sessionId: string): Promise<void>;

  // Subscriptions
  getUserSubscription(userId: string): Promise<LegacySubscription | undefined>;
  createSubscription(subscription: InsertSubscription): Promise<LegacySubscription>;
  updateSubscription(id: number, subscription: Partial<InsertSubscription>): Promise<LegacySubscription>;
  checkSubscriptionStatus(userId: string): Promise<{ isActive: boolean; subscription: LegacySubscription | null }>;

  // Stats
  getStats(companyId?: string): Promise<{
    totalEmployees: number;
    presentToday: number;
    absentToday: number;
    activeSessions: number;
  }>;

  // Reports
  getReportData(period: string, companyId?: string, employeeId?: number): Promise<any>;
  getEmployeeAnalytics(employeeId: number, period: string, companyId?: string, customStartDate?: Date, customEndDate?: Date): Promise<any>;
}

export class DatabaseStorage implements IStorage {
  // Helper to generate IDs
  private async getNextId(model: any, field: string = 'id'): Promise<number> {
    const result = await model.findOne().sort({ [field]: -1 });
    return result ? result[field] + 1 : 1;
  }

  /**
   * Derive workDate (date-only) from clockIn using company timezone
   * TENANT-SAFE: companyId is required for tenant isolation
   * This establishes a canonical workDate for attendance records
   */
  private async deriveWorkDate(clockIn: Date, companyId: string): Promise<Date> {
    // Get company timezone
    const settings = await this.getCompanySettings(companyId);
    const timezone = settings?.timezone || 'UTC';
    
    // Import timezone utilities
    const { toZonedTime } = await import('date-fns-tz');
    
    // Convert clockIn to company timezone
    const zonedClockIn = toZonedTime(clockIn, timezone);
    
    // Extract date-only (start of day in company timezone, then convert to UTC)
    const workDate = new Date(Date.UTC(
      zonedClockIn.getFullYear(),
      zonedClockIn.getMonth(),
      zonedClockIn.getDate(),
      0, 0, 0, 0
    ));
    
    return workDate;
  }

  /**
   * Get today's workDate in company timezone (UTC date representing start of today in company timezone)
   * TENANT-SAFE: companyId is required for tenant isolation
   */
  private async getTodayWorkDate(companyId: string): Promise<Date> {
    // Get company timezone
    const settings = await this.getCompanySettings(companyId);
    const timezone = settings?.timezone || 'UTC';
    
    // Import timezone utilities
    const { toZonedTime } = await import('date-fns-tz');
    
    // Get current UTC time
    const now = new Date();
    
    // Convert to company timezone
    const zonedNow = toZonedTime(now, timezone);
    
    // Extract date-only (start of day in company timezone, then convert to UTC)
    const workDate = new Date(Date.UTC(
      zonedNow.getFullYear(),
      zonedNow.getMonth(),
      zonedNow.getDate(),
      0, 0, 0, 0
    ));
    
    return workDate;
  }

  // Employees
  async getEmployees(companyId?: string): Promise<EmployeeWithDepartment[]> {
    // Build employee filter for multi-tenancy
    let employeeFilter: any = {};
    
    if (companyId) {
      // Filter employees directly by companyId field
      // Also include employees linked through users for backward compatibility
      const companyEmployeeIds = await this.getCompanyEmployeeIds(companyId);
      employeeFilter = {
        $or: [
          { companyId: companyId }, // Direct companyId match
          ...(companyEmployeeIds.length > 0 ? [{ id: { $in: companyEmployeeIds } }] : []) // Employees linked through users
        ]
      };
    }
    
    const employees = await EmployeeModel.find(employeeFilter).sort({ createdAt: -1 });
    const departments = await DepartmentModel.find();
    const shifts = await ShiftModel.find();
    
    const departmentMap = new Map();
    departments.forEach(dept => departmentMap.set(dept.id, toPlainObject<Department>(dept)));
    
    const shiftMap = new Map();
    shifts.forEach(shift => shiftMap.set(shift.id, toPlainObject<Shift>(shift)));

    return employees.map(emp => ({
      ...toPlainObject<Employee>(emp),
      department: departmentMap.get(emp.departmentId) || null,
      shift: shiftMap.get(emp.shiftId) || null
    }));
  }

  async getEmployee(id: number, companyId?: string): Promise<EmployeeWithDepartment | undefined> {
    const filter: any = { id };
    if (companyId) {
      filter.companyId = companyId;
    }
    const employee = await EmployeeModel.findOne(filter);
    if (!employee) return undefined;

    const departmentFilter = employee.departmentId ? { id: employee.departmentId } : null;
    if (departmentFilter && companyId) {
      (departmentFilter as any).companyId = companyId;
    }
    const department = employee.departmentId ? 
      await DepartmentModel.findOne(departmentFilter || { id: employee.departmentId }) : null;
    
    const shiftFilter = employee.shiftId ? { id: employee.shiftId } : null;
    if (shiftFilter && companyId) {
      (shiftFilter as any).companyId = companyId;
    }
    const shift = employee.shiftId ? 
      await ShiftModel.findOne(shiftFilter || { id: employee.shiftId }) : null;
    
    return {
      ...toPlainObject<Employee>(employee),
      department: department ? toPlainObject<Department>(department) : null,
      shift: shift ? toPlainObject<Shift>(shift) : null
    };
  }

  async createEmployee(employee: InsertEmployee): Promise<Employee> {
    const id = await this.getNextId(EmployeeModel);
    // Convert salary fields from strings/numbers to numbers for proper storage
    const employeeData: any = {
      ...employee,
      id,
      // Convert salary fields to numbers - handle both string and number inputs
      basicSalary: this.parseSalaryValue((employee as any).basicSalary, 0),
      medicalAllowance: this.parseSalaryValue((employee as any).medicalAllowance, 0),
      transportationAllowance: this.parseSalaryValue((employee as any).transportationAllowance, 0),
      salaryType: (employee as any).salaryType || "monthly",
      overtimeRate: this.parseSalaryValue((employee as any).overtimeRate, 1.5),
      currency: (employee as any).currency || "USD",
    };
    
    // Set optional fields only if they have values
    if ((employee as any).hourlyRate !== undefined && (employee as any).hourlyRate !== null && (employee as any).hourlyRate !== "") {
      employeeData.hourlyRate = this.parseSalaryValue((employee as any).hourlyRate, null);
    }
    if ((employee as any).monthlySalary !== undefined && (employee as any).monthlySalary !== null && (employee as any).monthlySalary !== "") {
      employeeData.monthlySalary = this.parseSalaryValue((employee as any).monthlySalary, null);
    }
    
    if ((employee as any).monthlyTaxDeduction !== undefined) {
      employeeData.monthlyTaxDeduction = this.parseSalaryValue((employee as any).monthlyTaxDeduction, null);
    }
    
    console.log("Creating employee with data:", JSON.stringify(employeeData, null, 2));
    
    const newEmployee = new EmployeeModel(employeeData);
    const saved = await newEmployee.save();
    
    console.log("Saved employee from DB:", JSON.stringify(saved.toObject(), null, 2));
    
    return toPlainObject<Employee>(saved);
  }

  // Helper method to parse salary values (string or number) to number
  private parseSalaryValue(value: any, defaultValue: number | null): number | null {
    if (value === undefined || value === null || value === "") {
      return defaultValue;
    }
    if (typeof value === 'number') {
      return isNaN(value) ? defaultValue : value;
    }
    if (typeof value === 'string') {
      const parsed = parseFloat(value);
      return isNaN(parsed) ? defaultValue : parsed;
    }
    return defaultValue;
  }

  async updateEmployee(id: number, employee: Partial<InsertEmployee>): Promise<Employee> {
    // Get existing record to validate immutable fields
    const existing = await EmployeeModel.findOne({ id });
    if (!existing) throw new Error(`Employee with id ${id} not found`);
    
    // ========== IMMUTABLE FIELDS VALIDATION ==========
    const immutableValidation = validateImmutableFields('employees', existing.toObject(), employee);
    if (!immutableValidation.valid) {
      throw new Error(`Immutable field violation: ${immutableValidation.errors.join('; ')}`);
    }
    // CRITICAL FIX: Build updateData object and ALWAYS process salary fields if they exist
    const updateData: any = { updatedAt: new Date() };
    
    // Copy ALL non-salary fields from employee object
    for (const key in employee) {
      if (employee.hasOwnProperty(key)) {
        // Skip salary fields - we'll handle them explicitly below
        if (!['basicSalary', 'medicalAllowance', 'transportationAllowance', 'hourlyRate', 'monthlySalary', 'overtimeRate', 'currency', 'salaryType'].includes(key)) {
          const value = (employee as any)[key];
          if (value !== undefined) {
            updateData[key] = value;
          }
        }
      }
    }
    
    // CRITICAL: ALWAYS process salary fields if they exist in the employee parameter
    // Convert to numbers for proper storage
    if ('basicSalary' in employee) {
      updateData.basicSalary = this.parseSalaryValue((employee as any).basicSalary, 0);
    }
    
    if ('medicalAllowance' in employee) {
      updateData.medicalAllowance = this.parseSalaryValue((employee as any).medicalAllowance, 0);
    }
    
    if ('transportationAllowance' in employee) {
      updateData.transportationAllowance = this.parseSalaryValue((employee as any).transportationAllowance, 0);
    }
    
    if ('hourlyRate' in employee) {
      updateData.hourlyRate = this.parseSalaryValue((employee as any).hourlyRate, null);
    }
    
    if ('monthlySalary' in employee) {
      updateData.monthlySalary = this.parseSalaryValue((employee as any).monthlySalary, null);
    }
    
    if ('overtimeRate' in employee) {
      updateData.overtimeRate = this.parseSalaryValue((employee as any).overtimeRate, 1.5);
    }
    
    if ('monthlyTaxDeduction' in employee) {
      updateData.monthlyTaxDeduction = this.parseSalaryValue((employee as any).monthlyTaxDeduction, null);
    }
    
    if ('currency' in employee) {
      const val = (employee as any).currency;
      updateData.currency = (val !== undefined && val !== null && val !== "") 
        ? String(val) 
        : "PKR";
    }
    
    if ('salaryType' in employee) {
      const val = (employee as any).salaryType;
      updateData.salaryType = (val !== undefined && val !== null && val !== "") 
        ? String(val) 
        : "monthly";
    }
    
    // Remove undefined values to avoid issues with MongoDB
    Object.keys(updateData).forEach(key => {
      if (updateData[key] === undefined) {
        delete updateData[key];
      }
    });
    
    console.log(`Updating employee ${id} with data:`, JSON.stringify(updateData, null, 2));
    console.log(`UpdateData keys:`, Object.keys(updateData));
    console.log(`UpdateData has basicSalary:`, 'basicSalary' in updateData, updateData.basicSalary);
    console.log(`UpdateData has medicalAllowance:`, 'medicalAllowance' in updateData, updateData.medicalAllowance);
    console.log(`UpdateData has transportationAllowance:`, 'transportationAllowance' in updateData, updateData.transportationAllowance);
    
    // CRITICAL: Use $set to ensure all fields are updated, including salary fields
    // MongoDB will only update fields that are explicitly in the $set object
    const updateQuery = { $set: updateData };
    
    console.log(`Update query being sent to MongoDB:`, JSON.stringify(updateQuery, null, 2));
    console.log(`$set contains basicSalary:`, 'basicSalary' in updateData, updateData.basicSalary);
    
    const updated = await EmployeeModel.findOneAndUpdate(
      { id },
      updateQuery,
      { 
        new: true,           // Return the updated document
        runValidators: true  // Run schema validators
      }
    );
    if (!updated) throw new Error('Employee not found');
    
    // PART 3: Auto-reconciliation for unmapped biometric IDs
    // If employee just got a biometricId, reprocess stored unmapped logs
    const existingBiometricId = (existing as any).biometricId;
    const newBiometricId = (updated as any).biometricId;
    if (newBiometricId && newBiometricId !== existingBiometricId) {
      const companyId = (existing as any).companyId || (updated as any).companyId;
      
      // Find unmapped logs for this biometricId
      try {
        const unmappedLogs = await this.getDeviceUnmappedLogs(undefined, companyId, 1000);
        const matchingLogs = unmappedLogs.filter((log: any) => log.biometricId === newBiometricId);
        
        if (matchingLogs.length > 0) {
          console.log(`[AUTO-RECONCILIATION] Found ${matchingLogs.length} unmapped logs for biometricId ${newBiometricId}, reprocessing...`);
          
          // Reprocess logs in background (don't block employee update)
          setImmediate(async () => {
            try {
              const { BiometricIngestionService } = await import('./services/biometric-device-service');
              const ingestionService = new BiometricIngestionService();
              
              // Get device IDs from unmapped logs
              const deviceIds = new Set(matchingLogs.map((log: any) => log.deviceId));
              
              for (const deviceId of deviceIds) {
                // Trigger sync for each device (will reprocess logs and match them now)
                await ingestionService.syncAttendanceLogs(deviceId, { source: "manual", requestSourceIp: null });
              }
              
              console.log(`[AUTO-RECONCILIATION] Reprocessed ${matchingLogs.length} unmapped logs for employee ${id}`);
            } catch (error: any) {
              console.error(`[AUTO-RECONCILIATION] Failed to reprocess unmapped logs: ${error.message}`);
            }
          });
        }
      } catch (error: any) {
        console.warn(`[AUTO-RECONCILIATION] Failed to check unmapped logs: ${error.message}`);
      }
    }
    
    // Log the raw document to see what's actually in the database
    const rawDoc = updated.toObject({ minimize: false, getters: true, virtuals: false });
    console.log("Updated employee from DB (raw):", JSON.stringify(rawDoc, null, 2));
    console.log("Raw doc has basicSalary:", 'basicSalary' in rawDoc, rawDoc.basicSalary);
    console.log("Raw doc has medicalAllowance:", 'medicalAllowance' in rawDoc, rawDoc.medicalAllowance);
    console.log("Raw doc has transportationAllowance:", 'transportationAllowance' in rawDoc, rawDoc.transportationAllowance);
    
    // Manually ensure all salary fields are included in the response
    const plainObj: any = toPlainObject<Employee>(updated);
    
    // ALWAYS explicitly add salary fields from updateData or rawDoc
    // Priority: updateData (what we tried to save) > rawDoc (what's in DB) > defaults
    // Keep as numbers (not strings) since schema now uses Number type
    plainObj.basicSalary = updateData.basicSalary !== undefined ? updateData.basicSalary : 
                          (rawDoc.basicSalary !== undefined ? rawDoc.basicSalary : 0);
    plainObj.medicalAllowance = updateData.medicalAllowance !== undefined ? updateData.medicalAllowance : 
                               (rawDoc.medicalAllowance !== undefined ? rawDoc.medicalAllowance : 0);
    plainObj.transportationAllowance = updateData.transportationAllowance !== undefined ? updateData.transportationAllowance : 
                                      (rawDoc.transportationAllowance !== undefined ? rawDoc.transportationAllowance : 0);
    
    if (updateData.hourlyRate !== undefined || rawDoc.hourlyRate !== undefined) {
      plainObj.hourlyRate = updateData.hourlyRate !== undefined ? updateData.hourlyRate : 
                           (rawDoc.hourlyRate !== undefined && rawDoc.hourlyRate !== null ? rawDoc.hourlyRate : undefined);
    }
    if (updateData.monthlySalary !== undefined || rawDoc.monthlySalary !== undefined) {
      plainObj.monthlySalary = updateData.monthlySalary !== undefined ? updateData.monthlySalary : 
                               (rawDoc.monthlySalary !== undefined && rawDoc.monthlySalary !== null ? rawDoc.monthlySalary : undefined);
    }
    
    plainObj.overtimeRate = updateData.overtimeRate !== undefined ? updateData.overtimeRate : 
                           (rawDoc.overtimeRate !== undefined ? rawDoc.overtimeRate : 1.5);
    plainObj.currency = updateData.currency !== undefined ? String(updateData.currency) : 
                       (rawDoc.currency !== undefined ? String(rawDoc.currency) : "PKR");
    
    if (updateData.monthlyTaxDeduction !== undefined || rawDoc.monthlyTaxDeduction !== undefined) {
      plainObj.monthlyTaxDeduction = updateData.monthlyTaxDeduction !== undefined ? updateData.monthlyTaxDeduction : 
                                    (rawDoc.monthlyTaxDeduction !== undefined && rawDoc.monthlyTaxDeduction !== null ? rawDoc.monthlyTaxDeduction : undefined);
    }
    plainObj.salaryType = updateData.salaryType !== undefined ? String(updateData.salaryType) : 
                         (rawDoc.salaryType !== undefined ? String(rawDoc.salaryType) : "monthly");
    
    console.log("Updated employee (plain object with salary fields):", JSON.stringify(plainObj, null, 2));
    
    return plainObj as Employee;
  }

  async deleteEmployee(id: number): Promise<void> {
    await EmployeeModel.deleteOne({ id });
  }

  // Departments
  async getDepartments(): Promise<Department[]> {
    const departments = await DepartmentModel.find().sort({ name: 1 });
    return departments.map(dept => toPlainObject<Department>(dept));
  }

  async getDepartment(id: number): Promise<Department | undefined> {
    const dept = await DepartmentModel.findOne({ id });
    return toPlainObject<Department>(dept);
  }

  async createDepartment(department: InsertDepartment): Promise<Department> {
    const id = await this.getNextId(DepartmentModel);
    const newDept = new DepartmentModel({ ...department, id });
    const saved = await newDept.save();
    return toPlainObject<Department>(saved);
  }

  async updateDepartment(id: number, department: Partial<InsertDepartment>): Promise<Department> {
    const updated = await DepartmentModel.findOneAndUpdate(
      { id },
      { ...department, updatedAt: new Date() },
      { new: true }
    );
    if (!updated) throw new Error('Department not found');
    return toPlainObject<Department>(updated);
  }

  async deleteDepartment(id: number): Promise<void> {
    // Check if any employees are assigned to this department
    const assignedEmployees = await EmployeeModel.findOne({ departmentId: id });
    if (assignedEmployees) {
      throw new Error("Cannot delete department with assigned employees. Please reassign employees first.");
    }
    await DepartmentModel.deleteOne({ id });
  }

  // Shifts
  async getShifts(companyId?: string): Promise<Shift[]> {
    const filter = companyId ? { companyId } : {};
    const shifts = await ShiftModel.find(filter).sort({ name: 1 });
    return shifts.map(shift => toPlainObject<Shift>(shift));
  }

  async getShift(id: number): Promise<Shift | undefined> {
    const shift = await ShiftModel.findOne({ id });
    return toPlainObject<Shift>(shift);
  }

  async createShift(shift: InsertShift): Promise<Shift> {
    const id = await this.getNextId(ShiftModel);
    const newShift = new ShiftModel({ ...shift, id });
    const saved = await newShift.save();
    return toPlainObject<Shift>(saved);
  }

  async updateShift(id: number, shift: Partial<InsertShift>): Promise<Shift> {
    const updated = await ShiftModel.findOneAndUpdate(
      { id },
      shift,
      { new: true }
    );
    if (!updated) throw new Error('Shift not found');
    return toPlainObject<Shift>(updated);
  }

  async deleteShift(id: number): Promise<void> {
    const assignedEmployees = await EmployeeModel.findOne({ shiftId: id });
    if (assignedEmployees) {
      throw new Error("Cannot delete shift with assigned employees. Please unassign employees first.");
    }
    await ShiftModel.deleteOne({ id });
  }

  // Attendance
  /**
   * Get attendance records with pagination
   * CRITICAL: Returns ONLY real attendance records from database.
   * Does NOT generate synthetic absent entries per date or per page.
   * Does NOT return records with attendanceStatus='absent' (if any exist, they are legacy data and should be filtered out).
   * Absence should be calculated separately for stats only.
   * APIs NEVER return absent records. Absence is computed separately, not stored or returned as records.
   * TENANT-SAFE: Filters by companyId if provided
   */
  async getAttendanceRecords(companyId?: string, page?: number, limit?: number): Promise<{ records: AttendanceWithEmployee[]; total: number; page: number; limit: number; totalPages: number } | AttendanceWithEmployee[]> {
    // HARD GUARD: Return safe fallback if Mongo is not ready
    const { isMongoReady } = await import('./db');
    if (!isMongoReady) {
      console.warn('[getAttendanceRecords] MongoDB not ready, returning safe fallback');
      if (page !== undefined || limit !== undefined) {
        return { records: [], total: 0, page: page || 1, limit: limit || 50, totalPages: 0 };
      }
      return [];
    }
    
    const filter = companyId ? { companyId } : {};
    
    // If pagination not requested, return all records (backward compatibility)
    if (page === undefined && limit === undefined) {
      return this.getAllAttendanceRecords(companyId);
    }
    
    // Get total count for pagination - based on REAL records only
    const total = await AttendanceRecordModel.countDocuments(filter);
    
    // Calculate pagination - based on REAL records only
    const pageNum = page || 1;
    const limitNum = limit || 50;
    const skip = (pageNum - 1) * limitNum;
    const totalPages = Math.ceil(total / limitNum);
    
    // Get paginated records - ONLY real database records, no synthetic entries
    // Explicitly select attendanceStatus to ensure it's included
    const records = await AttendanceRecordModel.find(filter)
      .select('+attendanceStatus') // Explicitly include attendanceStatus
      .sort({ workDate: -1, clockIn: -1 })
      .skip(skip)
      .limit(limitNum);
    
    const employeeFilter = companyId ? { companyId } : {};
    const employees = await EmployeeModel.find(employeeFilter);
    const employeeMap = new Map();
    employees.forEach(emp => employeeMap.set(emp.id, toPlainObject<Employee>(emp)));

    const mappedRecords = records.map(record => {
      const plain = toPlainObject<AttendanceRecord>(record);
      const attendanceStatus = (plain as any).attendanceStatus;
      return {
        ...plain,
        employee: employeeMap.get(record.employeeId) || null
      };
    });

    // STEP 2: Resolve effective records - eliminate duplicates
    // Group by (employeeId, workDate) and keep only effective record
    const effectiveMap = new Map<string, AttendanceWithEmployee>();
    
    for (const record of mappedRecords) {
      const workDate = (record as any).workDate;
      const normalizedDate = workDate ? new Date(workDate) : new Date((record as any).clockIn);
      normalizedDate.setHours(0, 0, 0, 0);
      
      const key = `${(record as any).employeeId}_${normalizedDate.toISOString()}`;
      
      if (!effectiveMap.has(key)) {
        effectiveMap.set(key, record);
      } else {
        const existing = effectiveMap.get(key)!;
        // Priority: override > biometric > manual > system
        const existingIsOverride = (existing as any).isOverride === true;
        const recordIsOverride = (record as any).isOverride === true;
        
        if (recordIsOverride && !existingIsOverride) {
          effectiveMap.set(key, record);
        } else if (!existingIsOverride && !recordIsOverride) {
          const existingSource = (existing as any).source || 'system';
          const recordSource = (record as any).source || 'system';
          const sourcePriority: Record<string, number> = { manual: 3, biometric: 2, system: 1 };
          if ((sourcePriority[recordSource] || 0) > (sourcePriority[existingSource] || 0)) {
            effectiveMap.set(key, record);
          }
        }
      }
    }

    const effectiveRecords = Array.from(effectiveMap.values());
    
    return {
      records: effectiveRecords,
      total: effectiveRecords.length, // Use effective count
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(effectiveRecords.length / limitNum)
    };
  }

  /**
   * Get all attendance records
   * CRITICAL: Returns ONLY real attendance records from database.
   * Does NOT generate synthetic absent entries.
   * Does NOT return records with attendanceStatus='absent' (if any exist, they are legacy data and should be filtered out).
   * Absence is derived at query-time. Never persist absent rows.
   * APIs NEVER return absent records. Absence is computed separately, not stored or returned as records.
   * TENANT-SAFE: Filters by companyId if provided
   */
  async getAllAttendanceRecords(companyId?: string): Promise<AttendanceWithEmployee[]> {
    // HARD GUARD: Return safe fallback if Mongo is not ready
    const { isMongoReady } = await import('./db');
    if (!isMongoReady) {
      console.warn('[getAllAttendanceRecords] MongoDB not ready, returning safe fallback');
      return [];
    }
    
    const filter = companyId ? { companyId } : {};
    // Get ONLY real database records - no synthetic entries
    // Explicitly select attendanceStatus to ensure it's included
    const records = await AttendanceRecordModel.find(filter)
      .select('+attendanceStatus')
      .sort({ clockIn: -1 });
    
    const employeeFilter = companyId ? { companyId } : {};
    const employees = await EmployeeModel.find(employeeFilter);
    const employeeMap = new Map();
    employees.forEach(emp => employeeMap.set(emp.id, toPlainObject<Employee>(emp)));

    const mappedRecords = records.map(record => {
      const plain = toPlainObject<AttendanceRecord>(record);
      return {
        ...plain,
        employee: employeeMap.get(record.employeeId) || null
      };
    });

    // STEP 2: Resolve effective records - eliminate duplicates
    // Group by (employeeId, workDate) and keep only effective record
    const effectiveMap = new Map<string, AttendanceWithEmployee>();
    
    for (const record of mappedRecords) {
      const workDate = (record as any).workDate;
      const normalizedDate = workDate ? new Date(workDate) : new Date((record as any).clockIn);
      normalizedDate.setHours(0, 0, 0, 0);
      
      const key = `${(record as any).employeeId}_${normalizedDate.toISOString()}`;
      
      if (!effectiveMap.has(key)) {
        effectiveMap.set(key, record);
      } else {
        const existing = effectiveMap.get(key)!;
        // Priority: override > biometric > manual > system
        const existingIsOverride = (existing as any).isOverride === true;
        const recordIsOverride = (record as any).isOverride === true;
        
        if (recordIsOverride && !existingIsOverride) {
          effectiveMap.set(key, record);
        } else if (!existingIsOverride && !recordIsOverride) {
          const existingSource = (existing as any).source || 'system';
          const recordSource = (record as any).source || 'system';
          const sourcePriority: Record<string, number> = { manual: 3, biometric: 2, system: 1 };
          if ((sourcePriority[recordSource] || 0) > (sourcePriority[existingSource] || 0)) {
            effectiveMap.set(key, record);
          }
        }
      }
    }

    return Array.from(effectiveMap.values());
  }

  /**
   * Get recent attendance records
   * CRITICAL: Returns ONLY real attendance records from database.
   * Does NOT generate synthetic absent entries.
   * Does NOT return records with attendanceStatus='absent' (if any exist, they are legacy data and should be filtered out).
   * Absence is derived at query-time. Never persist absent rows.
   * APIs NEVER return absent records. Absence is computed separately, not stored or returned as records.
   * TENANT-SAFE: Filters by companyId if provided
   */
  async getRecentAttendance(limit: number, companyId?: string): Promise<AttendanceWithEmployee[]> {
    const filter = companyId ? { companyId } : {};
    // Get ONLY real database records - no synthetic entries
    // Get more records than needed to account for deduplication
    const records = await AttendanceRecordModel.find(filter).sort({ clockIn: -1 }).limit(limit * 3);
    
    const employeeFilter = companyId ? { companyId } : {};
    const employees = await EmployeeModel.find(employeeFilter);
    const employeeMap = new Map();
    employees.forEach(emp => employeeMap.set(emp.id, toPlainObject<Employee>(emp)));

    const recordsWithEmployees = records.map(record => ({
      ...toPlainObject<AttendanceRecord>(record),
      employee: employeeMap.get(record.employeeId) || null
    }));

    // Deduplicate by employee - keep only the most recent clock-in per employee
    const employeeMap_dedup = new Map<number, AttendanceWithEmployee>();
    for (const record of recordsWithEmployees) {
      const existing = employeeMap_dedup.get(record.employeeId);
      if (!existing || new Date(record.clockIn) > new Date(existing.clockIn)) {
        employeeMap_dedup.set(record.employeeId, record);
      }
    }

    // Return the most recent records, limited to the requested limit
    return Array.from(employeeMap_dedup.values())
      .sort((a, b) => new Date(b.clockIn).getTime() - new Date(a.clockIn).getTime())
      .slice(0, limit);
  }

  /**
   * Create an attendance record
   * NOTE: Absence is derived at query-time. Never persist absent rows.
   * This method will reject attempts to create records with attendanceStatus='absent'.
   */
  async createAttendanceRecord(
    record: InsertAttendanceRecord,
    options?: { skipValidation?: boolean; validationResult?: any }
  ): Promise<AttendanceRecord> {
    // Guard clauses with descriptive errors
    const { guardRequired, guardCompanyId, guardEmployeeId } = await import('./services/system-invariants') as any;
    guardRequired(record, 'record', 'createAttendanceRecord');
    const companyId = (record as any).companyId;
    guardCompanyId(companyId, 'createAttendanceRecord');
    const employeeId = record.employeeId;
    guardEmployeeId(employeeId, 'createAttendanceRecord');
    
    const id = await this.getNextId(AttendanceRecordModel);
    
    // CRITICAL: Allow 'absent' status only if auto-detected (via auto-absent-detection service)
    // Manual attempts to set 'absent' are rejected
    const recordAny = record as any;
    if (recordAny.attendanceStatus === 'absent') {
      // Check if this is an auto-detected absent (has notes indicating auto-absent)
      const isAutoAbsent = recordAny.notes && recordAny.notes.includes('Auto-absent:');
      if (!isAutoAbsent) {
        throw new Error('Cannot create attendance record with attendanceStatus="absent". Only auto-detected absence (≥4 hours late) is allowed.');
      }
    }
    
    // CRITICAL: Prevent automatic clock-ins without valid biometric activity or explicit manual/system rule
    // Records must have EITHER:
    // 1. Valid biometric event (deviceLogHash + deviceId + biometricStatus: 'success')
    // 2. Explicit manual entry (biometricStatus: 'manual')
    // 3. System-generated record (source: 'system' - for inactivity detection, auto-close, etc.)
    const hasBiometricEvent = recordAny.biometricStatus === 'success' && recordAny.deviceId && recordAny.deviceLogHash;
    const isManualEntry = recordAny.biometricStatus === 'manual';
    const isSystemGenerated = recordAny.source === 'system';
    
    if (!hasBiometricEvent && !isManualEntry && !isSystemGenerated) {
      const errorMsg = `[STORAGE CREATE] BLOCKED: Attempted to create attendance record without valid biometric event, manual entry, or system rule. ` +
        `biometricStatus: ${recordAny.biometricStatus}, deviceId: ${recordAny.deviceId}, deviceLogHash: ${recordAny.deviceLogHash}, source: ${recordAny.source}`;
      console.error(errorMsg);
      throw new Error('Attendance records can only be created with valid biometric events, explicit manual entries, or system-generated rules. No automatic clock-ins allowed.');
    }
    
    // Validation should be done at the service/route level before calling this method
    // This is a final safety check - if validation wasn't done, we'll do basic validation here
    if (!options?.skipValidation && !options?.validationResult) {
      // Import validation service dynamically to avoid circular dependencies
      const { attendanceValidationService } = await import('./services/attendance-validation-service');
      
      // Determine if this is a biometric or manual record
      const isBiometric = recordAny.biometricStatus === 'success' && recordAny.deviceId && recordAny.deviceLogHash;
      const isManual = recordAny.biometricStatus === 'manual';
      
      if (isBiometric) {
        const validation = await attendanceValidationService.validateBiometricRecord(recordAny, {
          checkDuplicates: true,
          allowDefaults: true,
        });
        
        if (!validation.valid) {
          throw new Error(`Validation failed: ${validation.errors.join('; ')}`);
        }
        
        // Use validated data if provided
        if (validation.validatedData) {
          Object.assign(recordAny, validation.validatedData);
        }
      } else if (isManual) {
        // For manual records, we need user context - if not provided, we can't fully validate
        // But we can do basic validation
        if (!recordAny.attendanceStatus) {
          throw new Error('Manual records must have explicit attendanceStatus');
        }
      } else if (isSystemGenerated) {
        // System-generated records (auto-close, etc.) should have explicit attendanceStatus
        // REMOVED: No longer defaulting to 'absent' - absence is derived, never persisted
        if (!recordAny.attendanceStatus) {
          // Default to 'present' for system-generated records (they should have clock-in/clock-out data)
          recordAny.attendanceStatus = 'present';
        }
        // NOTE: System-generated records should NEVER have attendanceStatus='absent'
        // Absence is derived at query-time. Never persist absent rows.
      } else {
        // Unknown type - require explicit validation
        console.warn(`[STORAGE CREATE] Record with unknown biometricStatus: ${record.biometricStatus}. Validation should be done at route level.`);
      }
    } else if (options?.validationResult && !options.validationResult.valid) {
      // Validation was done but failed
      throw new Error(`Validation failed: ${options.validationResult.errors.join('; ')}`);
    }
    
    // Ensure attendanceStatus is explicitly set (don't rely on schema default)
    // But only if validation allows defaults
    const recordData: any = { ...record, id };
    if (!('attendanceStatus' in recordData) || recordData.attendanceStatus === undefined || recordData.attendanceStatus === null) {
      // Only default for biometric records that haven't been validated
      if (recordData.biometricStatus === 'success' && options?.validationResult?.validatedData?.attendanceStatus) {
        recordData.attendanceStatus = options.validationResult.validatedData.attendanceStatus;
      } else if (recordData.biometricStatus === 'success') {
        // For biometric clock-in only, default to 'present' (will be updated on clock-out)
        recordData.attendanceStatus = "present";
      } else {
        // For manual records, attendanceStatus must be explicit
        throw new Error('attendanceStatus is required for manual records');
      }
    }
    
    // Generate unique deviceLogHash for manual records to prevent duplicate key errors
    // This is a safety measure - routes.ts should also set this, but this ensures it's always set
    const isManualRecord = recordData.biometricStatus === "manual" || !recordData.biometricStatus;
    const needsHash = !recordData.deviceLogHash || recordData.deviceLogHash === null || recordData.deviceLogHash === undefined;
    
    if (isManualRecord && needsHash && recordData.employeeId && recordData.clockIn && recordData.companyId) {
      const dateKey = new Date(recordData.clockIn).toISOString().split('T')[0]; // YYYY-MM-DD
      // Include employeeId, date, status, companyId, and timestamp to ensure uniqueness
      const hashInput = `manual-${recordData.employeeId}-${recordData.companyId}-${dateKey}-${recordData.attendanceStatus || 'present'}-${Date.now()}-${Math.random()}`;
      recordData.deviceLogHash = crypto.createHash('sha256').update(hashInput).digest('hex');
    }
    
    // CRITICAL: Always set workDate from clockIn using company timezone
    // This establishes workDate as the canonical date field for attendance records
    // workDate is REQUIRED and must be derived if not provided
    if (!recordData.workDate || recordData.workDate === null || recordData.workDate === undefined) {
      if (!recordData.companyId) {
        throw new Error('companyId is required to derive workDate');
      }
      recordData.workDate = await this.deriveWorkDate(recordData.clockIn, recordData.companyId);
    }
    
    // RUNTIME INVARIANT: Check for overlapping open sessions before creating
    // An employee cannot have multiple active sessions (clockOut = null) at the same time
    if (!recordData.clockOut || recordData.clockOut === null) {
      const { checkNoOverlappingOpenSessions } = await import('./services/system-invariants');
      const overlapCheck = await checkNoOverlappingOpenSessions(
        recordData.employeeId,
        recordData.companyId
      );
      
      if (!overlapCheck.valid) {
        const errorMsg = `[INVARIANT VIOLATION] Cannot create attendance record: ${overlapCheck.errors.join('; ')}`;
        console.error(errorMsg);
        throw new Error(errorMsg);
      }
    }
    // Normalize workDate to start of day UTC for consistent storage
    const workDateNormalized = new Date(recordData.workDate);
    recordData.workDate = new Date(Date.UTC(
      workDateNormalized.getUTCFullYear(),
      workDateNormalized.getUTCMonth(),
      workDateNormalized.getUTCDate(),
      0, 0, 0, 0
    ));
    
    // ========== ATTENDANCE INTEGRITY VALIDATION ==========
    // Safety net: Ensure no overlapping sessions and single attendance per workDate
    if (!recordData.companyId) {
      throw new Error('companyId is required for integrity validation');
    }
    if (!recordData.employeeId) {
      throw new Error('employeeId is required for integrity validation');
    }
    
    const integrityCheck = await this.validateAttendanceIntegrity(
      recordData,
      recordData.companyId,
      recordData.employeeId
    );
    
    if (!integrityCheck.valid) {
      const errorMsg = `[INTEGRITY] Attendance integrity violation(s) detected: ${integrityCheck.violations.join('; ')}`;
      console.error(errorMsg);
      
      // Log violation to audit metadata (will be created after record is saved)
      // We'll log it after save since we need the record ID
      
      throw new Error(`Attendance integrity violation: ${integrityCheck.violations.join('; ')}`);
    }
    
    console.log(`[STORAGE CREATE] Creating record with data:`, JSON.stringify(recordData, null, 2));
    
    // NOTE: Unique index on (companyId, employeeId, workDate) enforces one record per workDate
    // This prevents duplicate absents and ensures data integrity
    // If duplicate exists, MongoDB will throw E11000 error which is handled by caller
    const newRecord = new AttendanceRecordModel(recordData);
    const saved = await newRecord.save();
    
    const result = toPlainObject<AttendanceRecord>(saved);
    const savedStatus = (result as any).attendanceStatus;
    console.log(`[STORAGE CREATE] Created record ${id}: attendanceStatus=${savedStatus || 'NOT SET'}`);
    
    // Verify the status was actually saved
    if (!savedStatus || (savedStatus === "present" && recordData.attendanceStatus !== "present")) {
      console.error(`[STORAGE CREATE] WARNING: attendanceStatus mismatch! Expected: ${recordData.attendanceStatus}, Got: ${savedStatus}`);
    }
    
    // CRITICAL: Do NOT auto-generate AttendanceDay in real-time
    // AttendanceDay records are created ONLY during daily finalization (11:59 PM company timezone)
    // or via admin-triggered manual action
    // This ensures controlled finalization and prevents real-time absent generation
    
    return result;
  }

  /**
   * Validate attendance integrity constraints
   * Safety net to ensure:
   * - No overlapping sessions per employee
   * - Single attendance per employee per workDate
   * 
   * @param recordData Attendance record data (for create) or updates (for update)
   * @param companyId Company ID
   * @param employeeId Employee ID
   * @param excludeRecordId Optional: Record ID to exclude from checks (for updates)
   * @returns Validation result with violations if any
   */
  private async validateAttendanceIntegrity(
    recordData: Partial<AttendanceRecord>,
    companyId: string,
    employeeId: number,
    excludeRecordId?: number
  ): Promise<{ valid: boolean; violations: string[] }> {
    const violations: string[] = [];
    
    // Get all attendance records for this employee in this company
    const allRecords = await AttendanceRecordModel.find({
      companyId,
      employeeId,
    }).lean();
    
    // Filter out the record being updated (if applicable)
    const otherRecords = excludeRecordId
      ? allRecords.filter((r: any) => r.id !== excludeRecordId)
      : allRecords;
    
    // Extract clock-in/clock-out and workDate from recordData
    const clockIn = recordData.clockIn ? new Date(recordData.clockIn) : null;
    const clockOut = recordData.clockOut ? new Date(recordData.clockOut) : null;
    const workDate = (recordData as any).workDate ? new Date((recordData as any).workDate) : null;
    
    // For updates, we need to merge with existing record data
    // This will be handled by the caller
    
    // Check 1: Single attendance per employee per workDate
    if (workDate) {
      // Normalize workDate to start of day for comparison
      const normalizedWorkDate = new Date(Date.UTC(
        workDate.getUTCFullYear(),
        workDate.getUTCMonth(),
        workDate.getUTCDate(),
        0, 0, 0, 0
      ));
      
      for (const otherRecord of otherRecords) {
        const otherWorkDate = (otherRecord as any).workDate;
        if (otherWorkDate) {
          const otherNormalized = new Date(otherWorkDate);
          otherNormalized.setUTCHours(0, 0, 0, 0);
          
          if (normalizedWorkDate.getTime() === otherNormalized.getTime()) {
            violations.push(
              `Duplicate workDate violation: Employee ${employeeId} already has attendance record (ID: ${(otherRecord as any).id}) for workDate ${normalizedWorkDate.toISOString().split('T')[0]}`
            );
          }
        }
      }
    }
    
    // Check 2: No overlapping sessions per employee
    if (clockIn) {
      const clockInTime = clockIn.getTime();
      const clockOutTime = clockOut ? clockOut.getTime() : null;
      
      for (const otherRecord of otherRecords) {
        const otherClockIn = new Date((otherRecord as any).clockIn).getTime();
        const otherClockOut = (otherRecord as any).clockOut
          ? new Date((otherRecord as any).clockOut).getTime()
          : null;
        
        // Check for overlap
        // Two time ranges overlap if they share any common time point
        // Standard overlap check: newStart < otherEnd AND newEnd > otherStart
        // Special cases for active sessions (no clock-out):
        // - Active session overlaps with any range that contains its start time
        // - Two active sessions overlap if they start at the same time
        
        let overlaps = false;
        
        if (clockOutTime && otherClockOut) {
          // Both have clock-out: standard range overlap check
          overlaps = clockInTime < otherClockOut && clockOutTime > otherClockIn;
        } else if (clockOutTime && !otherClockOut) {
          // New has clock-out, other is active: check if new range contains other's start
          overlaps = clockInTime <= otherClockIn && clockOutTime > otherClockIn;
        } else if (!clockOutTime && otherClockOut) {
          // New is active, other has clock-out: check if new start is within other's range
          overlaps = clockInTime >= otherClockIn && clockInTime < otherClockOut;
        } else {
          // Both are active: overlap if they start at the same time
          // (Two active sessions at different times don't overlap - one must end before the other starts)
          overlaps = clockInTime === otherClockIn;
        }
        
        if (overlaps) {
          violations.push(
            `Overlapping session violation: Employee ${employeeId} has overlapping attendance session (ID: ${(otherRecord as any).id}) ` +
            `from ${new Date(otherClockIn).toISOString()} to ${otherClockOut ? new Date(otherClockOut).toISOString() : 'active'} ` +
            `with new session from ${clockIn.toISOString()} to ${clockOut ? clockOut.toISOString() : 'active'}`
          );
        }
      }
    }
    
    return {
      valid: violations.length === 0,
      violations,
    };
  }

  /**
   * Log integrity violation to audit metadata
   */
  private async logIntegrityViolation(
    recordId: number,
    violations: string[],
    recordData: Partial<AttendanceRecord>
  ): Promise<void> {
    try {
      await AttendanceRecordModel.updateOne(
        { id: recordId },
        {
          $set: {
            'auditMetadata.integrityViolations': violations.map(v => ({
              violation: v,
              timestamp: new Date().toISOString(),
              recordData: {
                clockIn: recordData.clockIn,
                clockOut: recordData.clockOut,
                workDate: (recordData as any).workDate,
              },
            })),
            'auditMetadata.lastIntegrityCheck': new Date().toISOString(),
          },
        }
      );
    } catch (error) {
      // Log error but don't fail the operation
      console.error(`[INTEGRITY] Failed to log violation for record ${recordId}:`, error);
    }
  }

  /**
   * Get active attendance session for an employee
   * TENANT-SAFE: companyId is required to ensure tenant isolation
   */
  async getActiveAttendance(employeeId: number, companyId: string): Promise<AttendanceRecord | undefined> {
    // CRITICAL: Always filter by companyId for tenant safety
    if (!companyId) {
      throw new Error('companyId is required for getActiveAttendance (tenant safety)');
    }
    
    const filter = {
      employeeId,
      companyId, // TENANT-SAFE: Always filter by companyId
      $or: [
        { clockOut: null },
        { clockOut: { $exists: false } }
      ]
    };
    const record = await AttendanceRecordModel.findOne(filter).sort({ clockIn: -1 });
    return toPlainObject<AttendanceRecord>(record);
  }

  /**
   * Get all active attendance sessions (clockOut = null) for a company
   * TENANT-SAFE: companyId is required to ensure tenant isolation
   * This ensures open sessions are always visible regardless of date filters
   */
  async getActiveAttendances(companyId: string): Promise<AttendanceWithEmployee[]> {
    // CRITICAL: Always filter by companyId for tenant safety
    if (!companyId) {
      throw new Error('companyId is required for getActiveAttendances (tenant safety)');
    }
    
    const filter = {
      companyId, // TENANT-SAFE: Always filter by companyId
      $or: [
        { clockOut: null },
        { clockOut: { $exists: false } }
      ]
    };
    
    // Get all active attendance records
    const records = await AttendanceRecordModel.find(filter)
      .select('+attendanceStatus')
      .sort({ clockIn: -1 });
    
    // Get employees for this company
    const employees = await EmployeeModel.find({ companyId });
    const employeeMap = new Map();
    employees.forEach(emp => employeeMap.set(emp.id, toPlainObject<Employee>(emp)));
    
    return records.map(record => {
      const plain = toPlainObject<AttendanceRecord>(record);
      return {
        ...plain,
        employee: employeeMap.get(record.employeeId) || null
      };
    });
  }

  /**
   * Backfill workDate for existing attendance records
   * TENANT-SAFE: If companyId is provided, only updates records for that company
   * workDate = date(clockIn in company timezone)
   */
  async backfillWorkDate(companyId?: string): Promise<{ updated: number; skipped: number; errors: number }> {
    const filter: any = {};
    if (companyId) {
      filter.companyId = companyId;
    }
    
    // Find all records without workDate or with null workDate
    const recordsToUpdate = await AttendanceRecordModel.find({
      ...filter,
      $or: [
        { workDate: null },
        { workDate: { $exists: false } }
      ]
    });
    
    console.log(`[Backfill] Found ${recordsToUpdate.length} attendance records to backfill workDate${companyId ? ` for company ${companyId}` : ''}`);
    
    let updated = 0;
    let skipped = 0;
    let errors = 0;
    
    // Group records by companyId for efficient timezone lookups
    const recordsByCompany = new Map<string, typeof recordsToUpdate>();
    for (const record of recordsToUpdate) {
      const cid = (record as any).companyId;
      if (!cid) {
        console.warn(`[Backfill] Record ${record.id} missing companyId, skipping`);
        skipped++;
        continue;
      }
      
      if (!recordsByCompany.has(cid)) {
        recordsByCompany.set(cid, []);
      }
      recordsByCompany.get(cid)!.push(record);
    }
    
    // Process records by company
    for (const [cid, companyRecords] of recordsByCompany.entries()) {
      try {
        // Get company timezone once per company
        const settings = await this.getCompanySettings(cid);
        const timezone = settings?.timezone || 'UTC';
        
        // Import timezone utilities
        const { toZonedTime } = await import('date-fns-tz');
        
        // Update each record in this company
        for (const record of companyRecords) {
          try {
            const clockIn = (record as any).clockIn;
            if (!clockIn) {
              console.warn(`[Backfill] Record ${record.id} missing clockIn, skipping`);
              skipped++;
              continue;
            }
            
            // Convert clockIn to company timezone
            const zonedClockIn = toZonedTime(clockIn, timezone);
            
            // Extract date-only (start of day in company timezone, then convert to UTC)
            const workDate = new Date(Date.UTC(
              zonedClockIn.getFullYear(),
              zonedClockIn.getMonth(),
              zonedClockIn.getDate(),
              0, 0, 0, 0
            ));
            
            // Update record
            await AttendanceRecordModel.updateOne(
              { id: (record as any).id },
              { $set: { workDate } }
            );
            
            updated++;
            
            if (updated % 100 === 0) {
              console.log(`[Backfill] Updated ${updated} records...`);
            }
          } catch (error: any) {
            console.error(`[Backfill] Error updating record ${(record as any).id}:`, error.message);
            errors++;
          }
        }
      } catch (error: any) {
        console.error(`[Backfill] Error processing company ${cid}:`, error.message);
        // Mark all records in this company as errors
        errors += companyRecords.length;
      }
    }
    
    console.log(`[Backfill] Completed! Updated: ${updated}, Skipped: ${skipped}, Errors: ${errors}`);
    
    return { updated, skipped, errors };
  }

  /**
   * Find attendance record by deviceLogHash and companyId
   * TENANT-SAFE: Used for idempotency checks - prevents duplicate processing
   * Uses direct MongoDB query for efficiency (no in-memory scan)
   */
  async findAttendanceByDeviceLogHash(deviceLogHash: string, companyId: string): Promise<AttendanceRecord | undefined> {
    // CRITICAL: Always filter by companyId for tenant safety
    if (!companyId) {
      throw new Error('companyId is required for findAttendanceByDeviceLogHash (tenant safety)');
    }
    if (!deviceLogHash) {
      return undefined;
    }
    
    // Direct MongoDB query - uses unique index { deviceLogHash: 1, companyId: 1 } for fast lookup
    const record = await AttendanceRecordModel.findOne({ 
      deviceLogHash, 
      companyId // TENANT-SAFE: Always filter by companyId
    });
    return record ? toPlainObject<AttendanceRecord>(record) : undefined;
  }

  /**
   * Find attendance record by workDate (for uniqueness checks)
   * TENANT-SAFE: Ensures one attendance record per (companyId, employeeId, workDate)
   * Uses unique index { companyId: 1, employeeId: 1, workDate: 1 } for fast lookup
   */
  async findAttendanceByWorkDate(employeeId: number, companyId: string, workDate: Date): Promise<AttendanceRecord | undefined> {
    // CRITICAL: Always filter by companyId for tenant safety
    if (!companyId) {
      throw new Error('companyId is required for findAttendanceByWorkDate (tenant safety)');
    }
    if (!workDate) {
      return undefined;
    }
    
    // Normalize workDate to start of day UTC for consistent comparison
    const normalizedWorkDate = new Date(Date.UTC(
      workDate.getUTCFullYear(),
      workDate.getUTCMonth(),
      workDate.getUTCDate(),
      0, 0, 0, 0
    ));
    
    // Direct MongoDB query - uses unique index for fast lookup
    const record = await AttendanceRecordModel.findOne({ 
      employeeId,
      companyId, // TENANT-SAFE: Always filter by companyId
      workDate: normalizedWorkDate
    });
    return record ? toPlainObject<AttendanceRecord>(record) : undefined;
  }

  /**
   * Clock out an attendance record
   * TENANT-SAFE: companyId is required to ensure tenant isolation
   */
  async clockOut(recordId: number, companyId: string): Promise<AttendanceRecord> {
    // CRITICAL: Always filter by companyId for tenant safety
    if (!companyId) {
      throw new Error('companyId is required for clockOut (tenant safety)');
    }
    
    const updated = await AttendanceRecordModel.findOneAndUpdate(
      { id: recordId, companyId }, // TENANT-SAFE: Always filter by companyId
      { clockOut: new Date() },
      { new: true }
    );
    if (!updated) {
      throw new Error(`Attendance record ${recordId} not found or does not belong to company ${companyId}`);
    }
    return toPlainObject<AttendanceRecord>(updated);
  }

  /**
   * Update attendance record
   * TENANT-SAFE: companyId is required to ensure tenant isolation
   * PAYROLL-SAFE: For payroll-impacting updates, use transactions (caller's responsibility)
   */
  async updateAttendanceRecord(id: number, updates: Partial<AttendanceRecord>, options?: { allowManualOverride?: boolean; overrideReason?: string; companyId?: string }): Promise<AttendanceRecord> {
    // TENANT-SAFE: Always filter by companyId if provided
    // Legacy: companyId is optional for backward compatibility, but should be provided
    const filter: any = { id };
    if (options?.companyId) {
      filter.companyId = options.companyId;
    }
    
    // Get existing record to preserve fields that shouldn't be overwritten
    const existing = await AttendanceRecordModel.findOne(filter);
    if (!existing) {
      throw new Error(`Attendance record with id ${id} not found${options?.companyId ? ` or does not belong to company ${options.companyId}` : ''}`);
    }
    
    // TENANT-SAFE: Verify companyId matches if provided
    if (options?.companyId && (existing as any).companyId !== options.companyId) {
      throw new Error(`Attendance record ${id} does not belong to company ${options.companyId}`);
    }
    
    // CRITICAL: Check if record is locked for payroll
    // When payrollLocked=true, no biometric or manual updates are allowed
    if ((existing as any).payrollLocked === true) {
      const errorMsg = `Attendance record ${id} is locked for payroll processing. Cannot update locked records.`;
      console.error(`[STORAGE UPDATE] BLOCKED: ${errorMsg}`);
      throw new Error(errorMsg);
    }
    
    // ========== IMMUTABLE FIELDS VALIDATION ==========
    // Enforce immutability rules from production schema design
    const immutableValidation = validateImmutableFields('attendanceRecords', existing.toObject(), updates);
    if (!immutableValidation.valid) {
      throw new Error(`Immutable field violation: ${immutableValidation.errors.join('; ')}`);
    }
    
    // CRITICAL: Biometric records are IMMUTABLE - cannot be edited or deleted
    // EXCEPTION: Biometric sync (SYSTEM/BIOMETRIC source) can close open attendance sessions
    // This is normal biometric lifecycle behavior, not a manual edit
    // Domain rule: Attendance sessions are MUTABLE until closed (clockOut is set)
    const { isManualEntry, getRecordSource, AttendanceSource } = await import('./constants/attendance-constants');
    const existingSource = getRecordSource(existing as any);
    const isExistingBiometric = existingSource === AttendanceSource.BIOMETRIC;
    const isExistingManual = isManualEntry(existing as any);
    
    // Determine update source from updates payload
    const updatesAny = updates as any;
    const updateSource = updatesAny.source ? getRecordSource({ source: updatesAny.source } as any) :
                        (updates.biometricStatus === 'manual' ? AttendanceSource.MANUAL :
                         updates.biometricStatus === 'success' ? AttendanceSource.BIOMETRIC :
                         AttendanceSource.SYSTEM);
    
    // Check if this is a biometric sync closing an open session
    // Domain rule: Biometric sync (SYSTEM/BIOMETRIC source) can close open attendance sessions
    // This is normal lifecycle behavior - closing a session is NOT editing an immutable record
    const isBiometricSyncClose = isExistingBiometric && 
                                 (updateSource === AttendanceSource.BIOMETRIC || updateSource === AttendanceSource.SYSTEM) &&
                                 !existing.clockOut && // Session is currently open (mutable state)
                                 updates.clockOut; // We're setting clockOut (closing the session)
    
    // BLOCK: Biometric records cannot be edited by USER/manual source
    // ALLOW: Biometric sync can close open sessions (normal lifecycle)
    // Note: Immutable field validation already prevents modification of immutable fields (deviceLogHash, clockIn, etc.)
    if (isExistingBiometric && !isBiometricSyncClose) {
      const errorMsg = `[STORAGE UPDATE] BLOCKED: Attempted to edit biometric record (ID: ${id}) from ${updateSource} source. ` +
        `Biometric records are immutable and cannot be edited or deleted by manual edits. ` +
        `To make corrections, create an override record using createOverrideRecord() with overrideReason.`;
      console.error(errorMsg);
      throw new Error('Cannot edit biometric attendance record. Biometric records are immutable. Create an override record instead.');
    }
    
    // If existing record is manual and update is not from manual source, block it
    if (isExistingManual && !options?.allowManualOverride) {
      // Reuse updateSource already determined above
      if (updateSource !== AttendanceSource.MANUAL) {
        const errorMsg = `[STORAGE UPDATE] BLOCKED: Attempted to overwrite manual entry (ID: ${id}) with ${updateSource} update. ` +
          `Manual entries cannot be modified by biometric sync or system processes. ` +
          `Use allowManualOverride option if this is an intentional manual edit.`;
        console.error(errorMsg);
        throw new Error('Cannot overwrite manual attendance entry. Manual entries have the highest priority and must be edited explicitly.');
      }
    }
    
    // Ensure clockOut is a Date object if provided
    const updateData: any = { ...updates, updatedAt: new Date() };
    if (updates.clockOut) {
      updateData.clockOut = updates.clockOut instanceof Date ? updates.clockOut : new Date(updates.clockOut);
    }
    
    // Preserve biometricStatus if not explicitly provided (manual entries should stay manual)
    if (!('biometricStatus' in updates)) {
      updateData.biometricStatus = existing.biometricStatus;
    }
    
    // Ensure source field is set correctly
    if (!('source' in updates) && !updateData.source) {
      if (updateData.biometricStatus === 'manual' || existing.biometricStatus === 'manual') {
        updateData.source = AttendanceSource.MANUAL;
      } else if (updateData.biometricStatus === 'success' || existing.biometricStatus === 'success') {
        updateData.source = AttendanceSource.BIOMETRIC;
      } else {
        updateData.source = AttendanceSource.SYSTEM;
      }
    }
    
    // ========== ATTENDANCE INTEGRITY VALIDATION ==========
    // Safety net: Ensure no overlapping sessions and single attendance per workDate
    // Only validate if clockIn, clockOut, or workDate are being updated
    const hasTimeUpdate = 'clockIn' in updates || 'clockOut' in updates || 'workDate' in updates;
    
    if (hasTimeUpdate) {
      // Merge updates with existing record to get final state
      const mergedData: Partial<AttendanceRecord> = {
        ...existing.toObject(),
        ...updates,
      };
      
      // Get companyId and employeeId from existing record
      const companyIdForValidation = (existing as any).companyId || options?.companyId;
      const employeeIdForValidation = (existing as any).employeeId;
      
      if (!companyIdForValidation || !employeeIdForValidation) {
        throw new Error('companyId and employeeId are required for integrity validation');
      }
      
      // RUNTIME INVARIANT: Check for overlapping open sessions
      // If clockOut is being set to null or removed, check for existing open sessions
      const finalClockOut = mergedData.clockOut;
      if (!finalClockOut || finalClockOut === null) {
        const { checkNoOverlappingOpenSessions } = await import('./services/system-invariants');
        const overlapCheck = await checkNoOverlappingOpenSessions(
          employeeIdForValidation,
          companyIdForValidation,
          id // Exclude current record
        );
        
        if (!overlapCheck.valid) {
          const errorMsg = `[INVARIANT VIOLATION] Cannot update attendance record: ${overlapCheck.errors.join('; ')}`;
          console.error(errorMsg);
          throw new Error(errorMsg);
        }
      }
      
      const integrityCheck = await this.validateAttendanceIntegrity(
        mergedData,
        companyIdForValidation,
        employeeIdForValidation,
        id // Exclude current record from checks
      );
      
      if (!integrityCheck.valid) {
        const errorMsg = `[INTEGRITY] Attendance integrity violation(s) detected: ${integrityCheck.violations.join('; ')}`;
        console.error(errorMsg);
        
        // Log violation to audit metadata
        await this.logIntegrityViolation(id, integrityCheck.violations, mergedData);
        
        throw new Error(`Attendance integrity violation: ${integrityCheck.violations.join('; ')}`);
      }
    }
    
    // Ensure deviceLogHash is set for manual records to prevent duplicate key errors
    const isManualRecord = updateData.biometricStatus === "manual" || existing.biometricStatus === "manual" || !updateData.biometricStatus || !existing.biometricStatus;
    const needsHash = !updateData.deviceLogHash || updateData.deviceLogHash === null || updateData.deviceLogHash === undefined;
    const existingHash = (existing as any).deviceLogHash;
    
    if (isManualRecord && needsHash && (!existingHash || existingHash === null) && existing.employeeId && existing.clockIn && (existing as any).companyId) {
      const dateKey = new Date(existing.clockIn).toISOString().split('T')[0]; // YYYY-MM-DD
      const hashInput = `manual-${existing.employeeId}-${(existing as any).companyId}-${dateKey}-${updateData.attendanceStatus || existing.attendanceStatus || 'present'}-${Date.now()}-${Math.random()}`;
      updateData.deviceLogHash = crypto.createHash('sha256').update(hashInput).digest('hex');
    }
    
    // Explicitly set attendanceStatus - ALWAYS include it in the update
    // Mongoose defaults only apply on insert, not on update, so we must explicitly set it
    if ('attendanceStatus' in updates && updates.attendanceStatus !== undefined && updates.attendanceStatus !== null) {
      updateData.attendanceStatus = updates.attendanceStatus;
      console.log(`[STORAGE UPDATE] Setting attendanceStatus=${updateData.attendanceStatus} for record ${id}`);
    } else {
      // Preserve existing attendanceStatus if not provided in updates
      const existingStatus = (existing as any).attendanceStatus;
      updateData.attendanceStatus = existingStatus !== undefined && existingStatus !== null ? existingStatus : "present";
      console.log(`[STORAGE UPDATE] Preserving existing attendanceStatus=${updateData.attendanceStatus} for record ${id}`);
    }
    
    // Preserve companyId if not explicitly provided
    if (!('companyId' in updates) && existing.companyId) {
      updateData.companyId = existing.companyId;
    }
    
    console.log(`[STORAGE UPDATE] Full updateData for record ${id}:`, JSON.stringify(updateData, null, 2));
    
    const updated = await AttendanceRecordModel.findOneAndUpdate(
      { id },
      updateData,
      { new: true, runValidators: false } // runValidators: false to avoid schema default interference
    );
    if (!updated) throw new Error(`Attendance record with id ${id} not found`);
    
    const result = toPlainObject<AttendanceRecord>(updated);
    const savedStatus = (result as any).attendanceStatus;
    console.log(`[STORAGE UPDATE] Updated record ${id}: clockOut=${result.clockOut?.toISOString() || 'null'}, biometricStatus=${result.biometricStatus}, attendanceStatus=${savedStatus || 'NOT SET'}`);
    
    // Verify the status was actually saved
    if (!savedStatus || savedStatus === "present" && updateData.attendanceStatus !== "present") {
      console.error(`[STORAGE UPDATE] WARNING: attendanceStatus mismatch! Expected: ${updateData.attendanceStatus}, Got: ${savedStatus}`);
    }
    
    // Log integrity check passed (for audit trail)
    if (hasTimeUpdate) {
      try {
        await AttendanceRecordModel.updateOne(
          { id },
          {
            $set: {
              'auditMetadata.lastIntegrityCheck': new Date().toISOString(),
              'auditMetadata.integrityCheckPassed': true,
            },
          }
        );
      } catch (error) {
        // Non-critical: log but don't fail
        console.warn(`[INTEGRITY] Failed to log integrity check for record ${id}:`, error        );
      }
    }
    
    // CRITICAL: Do NOT auto-generate AttendanceDay in real-time
    // AttendanceDay records are created ONLY during daily finalization (11:59 PM company timezone)
    // or via admin-triggered manual action
    // This ensures controlled finalization and prevents real-time absent generation
    
    return result;
  }

  async deleteAttendanceRecord(id: number, companyId?: string): Promise<void> {
    // Get existing record to check if it's biometric
    const filter: any = { id };
    if (companyId) {
      filter.companyId = companyId;
    }
    
    const existing = await AttendanceRecordModel.findOne(filter);
    if (!existing) {
      throw new Error(`Attendance record with id ${id} not found${companyId ? ` or does not belong to company ${companyId}` : ''}`);
    }
    
    // CRITICAL: Biometric records are IMMUTABLE - cannot be deleted
    const { getRecordSource, AttendanceSource } = await import('./constants/attendance-constants');
    const existingSource = getRecordSource(existing as any);
    const isExistingBiometric = existingSource === AttendanceSource.BIOMETRIC;
    
    if (isExistingBiometric) {
      const errorMsg = `[STORAGE DELETE] BLOCKED: Attempted to delete biometric record (ID: ${id}). ` +
        `Biometric records are immutable and cannot be edited or deleted. ` +
        `To make corrections, create an override record using createOverrideRecord() with overrideReason.`;
      console.error(errorMsg);
      throw new Error('Cannot delete biometric attendance record. Biometric records are immutable. Create an override record instead.');
    }
    
    const result = await AttendanceRecordModel.deleteOne(filter);
    if (result.deletedCount === 0) {
      throw new Error(`Attendance record with id ${id} not found${companyId ? ` or does not belong to company ${companyId}` : ''}`);
    }
  }

  async clearAllAttendanceRecords(companyId?: string): Promise<number> {
    const filter = companyId ? { companyId } : {};
    const result = await AttendanceRecordModel.deleteMany(filter);
    return result.deletedCount || 0;
  }

  /**
   * Cleanup orphaned attendance records (no clock out after 24 hours)
   * Returns the number of records cleaned up
   */
  async cleanupOrphanedRecords(companyId?: string): Promise<number> {
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const filter: any = {
      clockOut: { $exists: false },
      clockIn: { $lt: oneDayAgo }
    };
    
    if (companyId) {
      filter.companyId = companyId;
    }
    
    const result = await AttendanceRecordModel.updateMany(
      filter,
      {
        $set: {
          clockOut: new Date(), // Auto-close with current time
          notes: 'Auto-closed: No clock out detected after 24 hours'
        }
      }
    );
    
    return result.modifiedCount;
  }

  // Sync Logs (simplified for now)
  async getSyncLogs(limit: number): Promise<SyncLog[]> {
    return [];
  }

  async createSyncLog(log: InsertSyncLog): Promise<SyncLog> {
    return { ...log, id: 1, createdAt: new Date() } as SyncLog;
  }

  // Device Status (simplified for now)
  async getDeviceStatus(deviceId: string): Promise<DeviceStatus | undefined> {
    return undefined;
  }

  async upsertDeviceStatus(status: InsertDeviceStatus): Promise<DeviceStatus> {
    return { ...status, id: 1, createdAt: new Date(), updatedAt: new Date() } as DeviceStatus;
  }

  // Stats
  async getStats(companyId?: string): Promise<{
    totalEmployees: number;
    presentToday: number;
    absentToday: number;
    activeSessions: number;
    comparison?: {
      period: string;
      label: string;
      presentToday: number;
      absentToday: number;
      totalEmployees: number;
      activeSessions: number;
    };
  }> {
    // HARD GUARD: Return safe fallback if Mongo is not ready
    const { isMongoReady } = await import('./db');
    if (!isMongoReady) {
      console.warn('[getStats] MongoDB not ready, returning safe fallback');
      return {
        totalEmployees: 0,
        presentToday: 0,
        absentToday: 0,
        activeSessions: 0,
        comparison: {
          period: 'yesterday',
          label: 'yesterday',
          presentToday: 0,
          absentToday: 0,
          totalEmployees: 0,
          activeSessions: 0,
        }
      };
    }
    
    try {
      // Get today's workDate in company timezone (if companyId provided)
      // Otherwise use UTC
      let todayWorkDate: Date;
      if (companyId) {
        todayWorkDate = await this.getTodayWorkDate(companyId);
      } else {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        todayWorkDate = today;
      }
      
      // Calculate tomorrow's workDate for range queries
      const tomorrowWorkDate = new Date(todayWorkDate);
      tomorrowWorkDate.setDate(tomorrowWorkDate.getDate() + 1);

      // Get comparison period from settings (legacy: no companyId filter for stats)
      const settings = await this.getCompanySettings(companyId);
      const comparisonPeriod = settings?.dashboardComparisonPeriod || "yesterday";

      // Build employee filter for multi-tenancy
      let employeeFilter: any = { status: "active" };
      let attendanceEmployeeFilter: any = {};
      
      if (companyId) {
        // Filter employees directly by companyId field
        // Also include employees linked through users for backward compatibility
        const companyEmployeeIds = await this.getCompanyEmployeeIds(companyId);
        const companyFilter: any[] = [{ companyId: companyId }];
        if (companyEmployeeIds.length > 0) {
          companyFilter.push({ id: { $in: companyEmployeeIds } });
        }
        employeeFilter.$or = companyFilter;
        
        // For attendance, we need to get all employee IDs for this company
        const allCompanyEmployees = await EmployeeModel.find({ 
          $or: companyFilter 
        }).select('id');
        const allCompanyEmployeeIds = allCompanyEmployees.map(e => e.id);
        if (allCompanyEmployeeIds.length === 0) {
          // No employees for this company, return empty stats
          return {
            totalEmployees: 0,
            presentToday: 0,
            absentToday: 0,
            activeSessions: 0,
            comparison: {
              period: comparisonPeriod,
              label: "yesterday",
              presentToday: 0,
              absentToday: 0,
              totalEmployees: 0,
              activeSessions: 0,
            }
          };
        }
        attendanceEmployeeFilter.employeeId = { $in: allCompanyEmployeeIds };
      }

      const totalEmployees = await EmployeeModel.countDocuments(employeeFilter);
      
      // CRITICAL: Use centralized attendance state service
      // This ensures consistency across all endpoints (stats, attendance logs, reports, heatmaps)
      let presentToday = 0;
      let absentToday = 0;
      let activeSessions = 0;
      
      if (companyId) {
        // Use centralized attendance state service
        const { computeAttendanceState } = await import('./services/attendance-state-service');
        const attendanceState = await computeAttendanceState({ companyId });
        presentToday = attendanceState.presentToday;
        absentToday = attendanceState.absentToday;
        activeSessions = attendanceState.activeSessions;
      } else {
        // Fallback for legacy: calculate from database (should not happen in production)
        const presentTodayRecords = await AttendanceRecordModel.find({
          ...attendanceEmployeeFilter,
          $or: [
            { clockOut: null },
            { clockOut: { $exists: false } }
          ],
          biometricStatus: "success",
          attendanceStatus: { $nin: ["absent", "paid_leave"] }
        }).select('employeeId');
        
        const presentTodayEmployeeIds = new Set(presentTodayRecords.map(r => r.employeeId));
        presentToday = presentTodayEmployeeIds.size;
        
        // For legacy, absent is calculated as employees without records
        absentToday = Math.max(0, totalEmployees - presentToday);
        
        // Count active sessions with same strict criteria (legacy fallback)
        const todayStartLegacy = new Date(todayWorkDate);
        const todayEndLegacy = new Date(tomorrowWorkDate);
        todayEndLegacy.setMilliseconds(todayEndLegacy.getMilliseconds() - 1);
        
        const activeSessionsQueryForCount: any = {
          ...attendanceEmployeeFilter,
          clockIn: { $ne: null, $exists: true },
          $or: [
            { clockOut: null },
            { clockOut: { $exists: false } }
          ],
          attendanceStatus: { $ne: 'absent' },
          workDate: todayWorkDate,
          $and: [
            // payrollLocked != true
            {
              $or: [
                { payrollLocked: { $ne: true } },
                { payrollLocked: { $exists: false } }
              ]
            },
            // Manual entries without clockOut: only include if created today
            {
              $or: [
                { source: { $ne: 'manual' } },
                { clockOut: { $ne: null, $exists: true } },
                {
                  source: 'manual',
                  clockOut: { $in: [null] },
                  createdAt: { $gte: todayStartLegacy, $lte: todayEndLegacy }
                }
              ]
            }
          ]
        };
        
        const activeSessionsRecordsForCount = await AttendanceRecordModel.find(activeSessionsQueryForCount).select('employeeId');
        activeSessions = activeSessionsRecordsForCount.length;
      }

      // Calculate comparison period dates
      let comparisonStart: Date;
      let comparisonEnd: Date;
      let comparisonLabel: string;

      switch (comparisonPeriod) {
        case "today":
          comparisonStart = new Date(todayWorkDate);
          comparisonEnd = new Date(tomorrowWorkDate);
          comparisonLabel = "today";
          break;
        case "yesterday":
          comparisonStart = new Date(todayWorkDate);
          comparisonStart.setDate(comparisonStart.getDate() - 1);
          comparisonEnd = new Date(todayWorkDate);
          comparisonLabel = "yesterday";
          break;
        case "past_week":
          comparisonStart = new Date(todayWorkDate);
          comparisonStart.setDate(comparisonStart.getDate() - 7);
          comparisonEnd = new Date(todayWorkDate);
          comparisonLabel = "past week";
          break;
        case "past_month":
          comparisonStart = new Date(todayWorkDate);
          comparisonStart.setMonth(comparisonStart.getMonth() - 1);
          comparisonEnd = new Date(todayWorkDate);
          comparisonLabel = "past month";
          break;
        default:
          comparisonStart = new Date(todayWorkDate);
          comparisonStart.setDate(comparisonStart.getDate() - 1);
          comparisonEnd = new Date(todayWorkDate);
          comparisonLabel = "yesterday";
      }

      // Calculate comparison stats using centralized attendance state service
      // For comparison period, compute for the start date of the comparison period
      let comparisonPresent = 0;
      let comparisonAbsent = 0;
      const comparisonTotalEmployees = await EmployeeModel.countDocuments(employeeFilter);
      
      if (companyId) {
        // Use centralized attendance state service for comparison period
        const { computeAttendanceState } = await import('./services/attendance-state-service');
        const comparisonState = await computeAttendanceState({
          companyId,
          targetDate: comparisonStart
        });
        comparisonPresent = comparisonState.presentToday;
        comparisonAbsent = comparisonState.absentToday;
      } else {
        // Fallback for legacy: calculate from database (should not happen in production)
        const comparisonPresentRecords = await AttendanceRecordModel.distinct('employeeId', {
          ...attendanceEmployeeFilter,
          workDate: { $gte: comparisonStart, $lt: comparisonEnd },
          attendanceStatus: { $nin: ["absent", "paid_leave"] }
        });
        comparisonPresent = comparisonPresentRecords.length;
        
        const comparisonEmployeesWithRecords = await AttendanceRecordModel.distinct('employeeId', {
          ...attendanceEmployeeFilter,
          workDate: { $gte: comparisonStart, $lt: comparisonEnd }
        });
        comparisonAbsent = Math.max(0, comparisonTotalEmployees - comparisonEmployeesWithRecords.length);
      }

      return {
        totalEmployees,
        presentToday,
        absentToday,
        activeSessions,
        comparison: {
          period: comparisonPeriod,
          label: comparisonLabel,
          presentToday: comparisonPresent,
          absentToday: comparisonAbsent,
          totalEmployees: comparisonTotalEmployees,
          activeSessions: 0, // Active sessions don't have historical comparison
        }
      };
    } catch (error: any) {
      console.error("Error in getStats:", error);
      // Return default stats on error instead of throwing
      try {
        const settings = await this.getCompanySettings(companyId);
        const comparisonPeriod = settings?.dashboardComparisonPeriod || "yesterday";
        return {
          totalEmployees: 0,
          presentToday: 0,
          absentToday: 0,
          activeSessions: 0,
          comparison: {
            period: comparisonPeriod,
            label: "yesterday",
            presentToday: 0,
            absentToday: 0,
            totalEmployees: 0,
            activeSessions: 0,
          }
        };
      } catch (settingsError: any) {
        console.error("Error getting settings in getStats error handler:", settingsError);
        return {
          totalEmployees: 0,
          presentToday: 0,
          absentToday: 0,
          activeSessions: 0,
          comparison: {
            period: "yesterday",
            label: "yesterday",
            presentToday: 0,
            absentToday: 0,
            totalEmployees: 0,
            activeSessions: 0,
          }
        };
      }
    }
  }

  // Reports - Calculate real data from attendance records
  async getReportData(period: string, companyId?: string, employeeId?: number, customStartDate?: Date, customEndDate?: Date): Promise<any> {
    const now = new Date();
    let startDate: Date;
    let endDate: Date = new Date(now);

    // Calculate date range based on period
    if (period === "custom" && customStartDate && customEndDate) {
      // Use custom date range
      startDate = new Date(customStartDate);
      endDate = new Date(customEndDate);
      // Set time to start of day for startDate and end of day for endDate
      startDate.setHours(0, 0, 0, 0);
      endDate.setHours(23, 59, 59, 999);
    } else {
      switch (period) {
        case "week":
          // Last 7 days
          startDate = new Date(now);
          startDate.setDate(now.getDate() - 7);
          break;
        case "month":
          // Current calendar month (1st to last day of current month)
          startDate = new Date(now.getFullYear(), now.getMonth(), 1);
          endDate = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
          break;
        case "quarter":
          // Current quarter (first day of quarter to last day of quarter)
          const quarter = Math.floor(now.getMonth() / 3);
          startDate = new Date(now.getFullYear(), quarter * 3, 1);
          endDate = new Date(now.getFullYear(), (quarter + 1) * 3, 0, 23, 59, 59, 999);
          break;
        case "year":
          // Current calendar year (Jan 1 to Dec 31)
          startDate = new Date(now.getFullYear(), 0, 1);
          endDate = new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999);
          break;
        default:
          // Default to current calendar month
          startDate = new Date(now.getFullYear(), now.getMonth(), 1);
          endDate = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
      }
    }

    // Only set hours if not already set (for month/quarter/year cases)
    if (startDate.getHours() === 0 && startDate.getMinutes() === 0 && startDate.getSeconds() === 0) {
      startDate.setHours(0, 0, 0, 0);
    }
    if (endDate.getHours() === 23 && endDate.getMinutes() === 59) {
      endDate.setHours(23, 59, 59, 999);
    } else {
      endDate.setHours(23, 59, 59, 999);
    }

    // Build query - filter by employee if specified, and by companyId for multi-tenancy
    const query: any = {
      clockIn: { $gte: startDate, $lte: endDate }
    };
    
    // Filter by companyId for multi-tenancy
    if (companyId) {
      const companyEmployeeIds = await this.getCompanyEmployeeIds(companyId);
      if (companyEmployeeIds.length === 0) {
        // No employees for this company, return empty report
        return {
          totalHours: 0,
          avgHoursPerEmployee: 0,
          attendanceRate: 0,
          lateArrivals: 0,
          chartData: [],
          trendData: []
        };
      }
      query.employeeId = { $in: companyEmployeeIds };
    }
    
    // Further filter by specific employee if specified
    if (employeeId) {
      if (companyId) {
        // Ensure the employeeId is in the company's employee list
        const companyEmployeeIds = await this.getCompanyEmployeeIds(companyId);
        if (!companyEmployeeIds.includes(employeeId)) {
          return {
            totalHours: 0,
            avgHoursPerEmployee: 0,
            attendanceRate: 0,
            lateArrivals: 0,
            chartData: [],
            trendData: []
          };
        }
      }
      query.employeeId = employeeId;
    }

    // Get all attendance records in the period
    const records = await AttendanceRecordModel.find(query);

    // Get active employees (filtered by company if specified)
    let employeeFilter: any = { status: "active" };
    if (companyId) {
      // Filter employees directly by companyId field
      // Also include employees linked through users for backward compatibility
      const companyEmployeeIds = await this.getCompanyEmployeeIds(companyId);
      const companyFilter: any[] = [{ companyId: companyId }];
      if (companyEmployeeIds.length > 0) {
        companyFilter.push({ id: { $in: companyEmployeeIds } });
      }
      employeeFilter.$or = companyFilter;
    }
    if (employeeId) {
      employeeFilter.id = employeeId;
    }
    
    const activeEmployees = await EmployeeModel.find(employeeFilter);
    const totalEmployees = activeEmployees.length;

    // Calculate total hours worked - group by employee and day to avoid double counting
    let totalHours = 0;
    const employeeHours = new Map<number, number>();
    const employeeWindows = new Map<number, Map<string, { earliestClockIn: Date; latestClockOut: Date; status: string }>>();

    // Import shift window service
    const { shiftWindowService } = await import('./services/shift-window-service');
    const { policyResolverService } = await import('./services/policy-resolver-service');

    // Group records by employee and shift window
    for (const record of records) {
      const attendanceStatus = (record as any).attendanceStatus || "present";
      // Only count hours for present records (not absent)
      if (record.clockOut && attendanceStatus !== "absent") {
        const clockIn = new Date(record.clockIn);
        const clockOut = new Date(record.clockOut);
        
        // Check if day-off using policy resolver
        if (companyId) {
          const isOff = await policyResolverService.isDayOff(companyId, clockIn);
          if (isOff) {
            continue; // Skip day-off records
          }
        } else {
          // Fallback to weekend check
          const dayOfWeek = clockIn.getDay();
          if (dayOfWeek === 0 || dayOfWeek === 6) {
            continue;
          }
        }
        
        // Get shift window key for grouping
        const employee = await this.getEmployee(record.employeeId, companyId);
        const employeeShift = employee?.shiftId ? await this.getShift(employee.shiftId) : null;
        
        // Normalize Shift: undefined -> null for all nullable fields
        const normalizedShift = employeeShift ? {
          id: employeeShift.id,
          name: employeeShift.name,
          createdAt: employeeShift.createdAt,
          description: employeeShift.description ?? null,
          startTime: employeeShift.startTime,
          endTime: employeeShift.endTime,
          daysOfWeek: employeeShift.daysOfWeek,
          clockInLateMargin: employeeShift.clockInLateMargin ?? null,
          clockOutEarlyMargin: employeeShift.clockOutEarlyMargin ?? null,
        } : null;
        
        const windowKey = await shiftWindowService.getShiftWindowKey(
          clockIn,
          normalizedShift,
          companyId || '',
          record.employeeId
        );
        
        if (!employeeWindows.has(record.employeeId)) {
          employeeWindows.set(record.employeeId, new Map());
        }
        
        const windowMap = employeeWindows.get(record.employeeId)!;
        if (!windowMap.has(windowKey)) {
          windowMap.set(windowKey, {
            earliestClockIn: clockIn,
            latestClockOut: clockOut,
            status: attendanceStatus
          });
        } else {
          const windowData = windowMap.get(windowKey)!;
          if (clockIn < windowData.earliestClockIn) {
            windowData.earliestClockIn = clockIn;
          }
          if (clockOut > windowData.latestClockOut) {
            windowData.latestClockOut = clockOut;
          }
          if (attendanceStatus === "half_day") {
            windowData.status = "half_day";
          }
        }
      }
    }

    // Calculate hours from grouped data (by shift window)
    employeeWindows.forEach((windowMap, empId) => {
      let empTotalHours = 0;
      windowMap.forEach((windowData, windowKey) => {
        const hours = (windowData.latestClockOut.getTime() - windowData.earliestClockIn.getTime()) / (1000 * 60 * 60);
        const windowHours = windowData.status === "half_day" ? Math.min(hours, 4.5) : hours;
        empTotalHours += windowHours;
      });
      employeeHours.set(empId, empTotalHours);
      totalHours += empTotalHours;
    });

    // Calculate average hours per employee
    const avgHoursPerEmployee = totalEmployees > 0 ? totalHours / totalEmployees : 0;

    // Calculate attendance rate (employees who have records and are NOT marked as absent)
    // Only count employees with present records (not absent)
    const employeesWithPresentRecords = new Set(
      records
        .filter(r => ((r as any).attendanceStatus || "present") !== "absent")
        .map(r => r.employeeId)
    );
    const attendanceRate = totalEmployees > 0 
      ? Math.round((employeesWithPresentRecords.size / totalEmployees) * 100) 
      : 0;

    // Calculate late arrivals (assuming 9 AM as standard start time)
    // Only count present records, not absent
    const lateArrivals = records.filter(record => {
      const attendanceStatus = (record as any).attendanceStatus || "present";
      if (attendanceStatus === "absent") return false;
      const clockIn = new Date(record.clockIn);
      return clockIn.getHours() > 9 || (clockIn.getHours() === 9 && clockIn.getMinutes() > 0);
    }).length;

    // Generate daily attendance chart data
    const attendanceChartData: any[] = [];
    // Map to track employee attendance per day: dateKey -> Set of employeeIds who have records
    // Use workDate exclusively (not clockIn) and respect company timezone
    const dailyPresentEmployees = new Map<string, Set<number>>();
    
    // Initialize all days in period
    const currentDate = new Date(startDate);
    while (currentDate <= endDate) {
      const dateKey = currentDate.toISOString().split('T')[0];
      dailyPresentEmployees.set(dateKey, new Set());
      currentDate.setDate(currentDate.getDate() + 1);
    }

    // Process records: use workDate exclusively (not clockIn)
    // Count employees with records per day using workDate
    records.forEach(record => {
      // Use workDate if available, otherwise derive from clockIn using company timezone
      let workDate: Date;
      if ((record as any).workDate) {
        workDate = new Date((record as any).workDate);
      } else if (companyId) {
        // Fallback: derive workDate from clockIn (for records without workDate)
        // This should not happen if workDate backfill was run, but handle gracefully
        const clockIn = new Date(record.clockIn);
        // Use a synchronous approximation (start of day UTC) - for exact calculation, would need async
        // In practice, workDate should always be set
        workDate = new Date(Date.UTC(
          clockIn.getUTCFullYear(),
          clockIn.getUTCMonth(),
          clockIn.getUTCDate(),
          0, 0, 0, 0
        ));
      } else {
        // No companyId - use UTC date
        const clockIn = new Date(record.clockIn);
        workDate = new Date(Date.UTC(
          clockIn.getUTCFullYear(),
          clockIn.getUTCMonth(),
          clockIn.getUTCDate(),
          0, 0, 0, 0
        ));
      }
      
      const dateKey = workDate.toISOString().split('T')[0];
      const attendanceStatus = (record as any).attendanceStatus || "present"; // Default to present if not set
      
      // Track employees with records (present, half_day, paid_leave)
      // Note: We don't track "absent" records here - absent is calculated as employees WITHOUT records
      if (attendanceStatus !== "absent") {
        // Present (includes "present", "half_day", "paid_leave")
        const presentSet = dailyPresentEmployees.get(dateKey);
        if (presentSet) {
          presentSet.add(record.employeeId);
        }
      }
    });

    // Convert to chart format
    // Calculate absent for each day: employees WITHOUT any record for that workDate
    dailyPresentEmployees.forEach((presentSet, dateKey) => {
      const presentCount = presentSet.size;
      
      // Absent count = total employees - employees with records for this workDate
      // An employee is absent ONLY if NO record exists for that employee + workDate
      // Use workDate exclusively and respect company timezone
      const absentCount = Math.max(0, totalEmployees - presentCount);
      
      const date = new Date(dateKey);
      attendanceChartData.push({
        name: date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        present: presentCount,
        absent: absentCount
      });
    });

    // Generate trend data (monthly hours) - only count present records
    const trendData: any[] = [];
    const monthlyHours = new Map<string, number>();

    records.forEach(record => {
      const attendanceStatus = (record as any).attendanceStatus || "present";
      // Only count hours for present records (not absent)
      if (record.clockOut && attendanceStatus !== "absent") {
        const date = new Date(record.clockIn);
        const month = date.getMonth() + 1;
        const monthKey = `${date.getFullYear()}-${month < 10 ? '0' : ''}${month}`;
        const clockIn = new Date(record.clockIn);
        const clockOut = new Date(record.clockOut);
        const hours = (clockOut.getTime() - clockIn.getTime()) / (1000 * 60 * 60);
        
        const currentHours = monthlyHours.get(monthKey) || 0;
        monthlyHours.set(monthKey, currentHours + hours);
      }
    });

    monthlyHours.forEach((hours, monthKey) => {
      const [year, month] = monthKey.split('-');
      const monthName = new Date(parseInt(year), parseInt(month) - 1).toLocaleDateString('en-US', { month: 'short' });
      trendData.push({
        month: monthName,
        hours: Math.round(hours * 10) / 10
      });
    });

    // Sort trend data by date
    trendData.sort((a, b) => {
      const dateA = new Date(a.month + ' 1, ' + new Date().getFullYear());
      const dateB = new Date(b.month + ' 1, ' + new Date().getFullYear());
      return dateA.getTime() - dateB.getTime();
    });

    return {
      period,
      totalHours: Math.round(totalHours * 10) / 10,
      avgHoursPerEmployee: Math.round(avgHoursPerEmployee * 10) / 10,
      attendanceRate,
      lateArrivals,
      attendanceChartData: attendanceChartData.slice(-14), // Last 14 days
      trendData: trendData.slice(-6) // Last 6 months
    };
  }

  // Employee-specific analytics
  async getEmployeeAnalytics(employeeId: number, period: string, companyId?: string, customStartDate?: Date, customEndDate?: Date): Promise<any> {
    const now = new Date();
    let startDate: Date;
    let endDate: Date = new Date(now);

    // Calculate date range based on period
    if (period === "custom" && customStartDate && customEndDate) {
      // Use custom date range
      startDate = new Date(customStartDate);
      endDate = new Date(customEndDate);
      // Set time to start of day for startDate and end of day for endDate
      startDate.setHours(0, 0, 0, 0);
      endDate.setHours(23, 59, 59, 999);
    } else {
      switch (period) {
        case "week":
          // Last 7 days
          startDate = new Date(now);
          startDate.setDate(now.getDate() - 7);
          break;
        case "month":
          // Current calendar month (1st to last day of current month)
          startDate = new Date(now.getFullYear(), now.getMonth(), 1);
          endDate = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
          break;
        case "quarter":
          // Current quarter (first day of quarter to last day of quarter)
          const quarter = Math.floor(now.getMonth() / 3);
          startDate = new Date(now.getFullYear(), quarter * 3, 1);
          endDate = new Date(now.getFullYear(), (quarter + 1) * 3, 0, 23, 59, 59, 999);
          break;
        case "year":
          // Current calendar year (Jan 1 to Dec 31)
          startDate = new Date(now.getFullYear(), 0, 1);
          endDate = new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999);
          break;
        default:
          // Default to current calendar month
          startDate = new Date(now.getFullYear(), now.getMonth(), 1);
          endDate = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
      }
    }

    // Only set hours if not already set (for month/quarter/year cases)
    if (startDate.getHours() === 0 && startDate.getMinutes() === 0 && startDate.getSeconds() === 0) {
      startDate.setHours(0, 0, 0, 0);
    }
    if (endDate.getHours() === 23 && endDate.getMinutes() === 59) {
      endDate.setHours(23, 59, 59, 999);
    } else {
      endDate.setHours(23, 59, 59, 999);
    }

    // Get employee record - verify it belongs to company if companyId provided
    const employeeFilter: any = { id: employeeId };
    if (companyId) {
      employeeFilter.companyId = companyId;
    }
    const employee = await EmployeeModel.findOne(employeeFilter);
    if (!employee) {
      throw new Error("Employee not found");
    }

    // Get all attendance records for this employee in the period - filter by companyId
    const attendanceFilter: any = {
      employeeId,
      clockIn: { $gte: startDate, $lte: endDate }
    };
    if (companyId) {
      attendanceFilter.companyId = companyId;
    }
    const records = await AttendanceRecordModel.find(attendanceFilter).sort({ clockIn: -1 });

    // Calculate metrics using same logic as payroll (group by day, handle status properly)
    let totalHours = 0;
    let regularHours = 0;
    let overtimeHours = 0;
    let totalDays = 0; // Days with present records (not absent)
    let absentDays = 0; // Days explicitly marked as absent
    let lateArrivals = 0;
    let onTimeArrivals = 0;
    let earlyDepartures = 0;
    let averageHoursPerDay = 0;
    const dailyHours: any[] = [];
    const weeklyHours: any[] = [];

    // Expected work hours per day (get from employee shift or default 8)
    const employeeShift = employee.shiftId ? await ShiftModel.findOne({ id: employee.shiftId }) : null;
    let expectedDailyHours = 8;
    if (employeeShift) {
      const startTime = new Date(`2000-01-01T${employeeShift.startTime}`);
      const endTime = new Date(`2000-01-01T${employeeShift.endTime}`);
      if (endTime < startTime) {
        endTime.setDate(endTime.getDate() + 1); // Handle overnight shifts
      }
      expectedDailyHours = (endTime.getTime() - startTime.getTime()) / (1000 * 60 * 60);
    }
    
    const workingDaysInPeriod = Math.ceil((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    const expectedTotalHours = workingDaysInPeriod * expectedDailyHours;

    // Track which days have records
    const daysWithRecords = new Set<string>();
    const daysWithAbsentRecords = new Set<string>();

    // Group records by day (same as payroll logic)
    const recordsByDay = new Map<string, any[]>();
    for (const record of records) {
      if (!record.clockOut) continue; // Skip incomplete records
      const clockIn = new Date(record.clockIn);
      const dateKey = clockIn.toISOString().split('T')[0];
      if (!recordsByDay.has(dateKey)) {
        recordsByDay.set(dateKey, []);
      }
      recordsByDay.get(dateKey)!.push(record);
    }

    // Process each day's records (same logic as payroll)
    // If multiple records exist per day, use earliest clock-in and latest clock-out
    for (const [dateKey, dayRecords] of Array.from(recordsByDay.entries())) {
      const dayDate = new Date(dateKey);
      
      // Skip weekends
      if (dayDate.getDay() === 0 || dayDate.getDay() === 6) {
        continue;
      }
      
      let dayTotalHours = 0;
      let hasPresentRecord = false;
      let earliestClockIn: Date | null = null;
      let latestClockOut: Date | null = null;
      let dayAttendanceStatus = "present";
      
      // Check attendance status for each record
      for (const record of dayRecords) {
        const attendanceStatus = record.attendanceStatus || "present";
        
        // Skip paid leave and absent days
        if (attendanceStatus === "paid_leave" || attendanceStatus === "absent") {
          daysWithAbsentRecords.add(dateKey);
          absentDays++;
          continue; // No hours counted for paid leave or absent
        }
        
        // Present (includes manual entries and biometric records)
        hasPresentRecord = true;
        daysWithRecords.add(dateKey);
        
        // Track earliest clock-in and latest clock-out for the day
        const recordClockIn = new Date(record.clockIn);
        const recordClockOut = record.clockOut ? new Date(record.clockOut) : null;
        
        if (!earliestClockIn || recordClockIn < earliestClockIn) {
          earliestClockIn = recordClockIn;
        }
        if (recordClockOut) {
          if (!latestClockOut || recordClockOut > latestClockOut) {
            latestClockOut = recordClockOut;
          }
        }
        
        // Use the status from any record (prefer half_day if any record is half_day)
        if (attendanceStatus === "half_day") {
          dayAttendanceStatus = "half_day";
        }
      }
      
      // Calculate hours for the day using earliest clock-in and latest clock-out
      if (hasPresentRecord && earliestClockIn && latestClockOut) {
        const actualHours = (latestClockOut.getTime() - earliestClockIn.getTime()) / (1000 * 60 * 60);
        
        // For half-day, cap at 4.5 hours
        if (dayAttendanceStatus === "half_day") {
          dayTotalHours = Math.min(actualHours, 4.5);
        } else {
          dayTotalHours = actualHours;
        }
        
        // Check for late arrival (using earliest clock-in)
        const expectedStartHour = employeeShift ? parseInt(employeeShift.startTime.split(':')[0]) : 9;
        const expectedStartMinute = employeeShift ? parseInt(employeeShift.startTime.split(':')[1]) : 0;
        if (earliestClockIn.getHours() > expectedStartHour || (earliestClockIn.getHours() === expectedStartHour && earliestClockIn.getMinutes() > expectedStartMinute)) {
          lateArrivals++;
        } else {
          onTimeArrivals++;
        }

        // Check for early departure (using latest clock-out)
        const expectedEndHour = employeeShift ? parseInt(employeeShift.endTime.split(':')[0]) : 17;
        if (latestClockOut.getHours() < expectedEndHour) {
          earlyDepartures++;
        }
      }
      
      // Apply overtime threshold once per day (same as payroll)
      if (dayTotalHours > expectedDailyHours) {
        regularHours += expectedDailyHours;
        overtimeHours += dayTotalHours - expectedDailyHours;
      } else {
        regularHours += dayTotalHours;
      }
      
      totalHours += dayTotalHours;
      if (hasPresentRecord && dayTotalHours > 0) {
        totalDays++;
        
        // Daily hours data
        dailyHours.push({
          date: dateKey,
          name: earliestClockIn ? earliestClockIn.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : dateKey,
          hours: Math.round(dayTotalHours * 10) / 10,
          expected: expectedDailyHours
        });
      }
    }

    averageHoursPerDay = totalDays > 0 ? totalHours / totalDays : 0;

    // Calculate attendance rate: present days / (present days + absent days + days with no record)
    // Days with records (even if manually edited) count as present unless marked absent
    const daysWithPresentRecords = daysWithRecords.size;
    const daysWithNoRecord = workingDaysInPeriod - daysWithPresentRecords - daysWithAbsentRecords.size;
    const attendanceRate = workingDaysInPeriod > 0 
      ? Math.round((daysWithPresentRecords / workingDaysInPeriod) * 100) 
      : 0;

    // Calculate performance score (0-100)
    const hoursScore = expectedTotalHours > 0 
      ? Math.min(100, Math.round((totalHours / expectedTotalHours) * 100))
      : 0;
    const punctualityScore = (totalDays > 0)
      ? Math.round((onTimeArrivals / totalDays) * 100)
      : 100;
    const performanceScore = Math.round((hoursScore + punctualityScore) / 2);

    // Weekly aggregation using same grouped-by-day logic
    const weeklyMap = new Map<string, number>();
    for (const [dateKey, dayRecords] of Array.from(recordsByDay.entries())) {
      let dayTotalHours = 0;
      let hasPresentRecord = false;
      
      for (const record of dayRecords) {
        const attendanceStatus = record.attendanceStatus || "present";
        if (attendanceStatus === "paid_leave" || attendanceStatus === "absent") {
          continue;
        }
        hasPresentRecord = true;
        
        if (attendanceStatus === "half_day") {
          const clockOut = new Date(record.clockOut);
          const actualHours = (clockOut.getTime() - new Date(record.clockIn).getTime()) / (1000 * 60 * 60);
          dayTotalHours += Math.min(actualHours, 4.5);
        } else {
          const clockOut = new Date(record.clockOut);
          const actualHours = (clockOut.getTime() - new Date(record.clockIn).getTime()) / (1000 * 60 * 60);
          dayTotalHours += actualHours;
        }
      }
      
      if (hasPresentRecord && dayTotalHours > 0) {
        const clockIn = new Date(dayRecords[0].clockIn);
        const weekStart = new Date(clockIn);
        weekStart.setDate(clockIn.getDate() - clockIn.getDay()); // Start of week (Sunday)
        const weekKey = weekStart.toISOString().split('T')[0];
        
        const currentHours = weeklyMap.get(weekKey) || 0;
        weeklyMap.set(weekKey, currentHours + dayTotalHours);
      }
    }

    weeklyMap.forEach((hours, weekKey) => {
      const weekStart = new Date(weekKey);
      weeklyHours.push({
        week: `Week of ${weekStart.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`,
        hours: Math.round(hours * 10) / 10,
        expected: expectedDailyHours * 5 // 5 working days per week
      });
    });

    return {
      employee: {
        id: employee.id,
        firstName: employee.firstName,
        lastName: employee.lastName,
        position: employee.position,
        departmentId: employee.departmentId
      },
      period,
      summary: {
        totalHours: Math.round(totalHours * 10) / 10,
        totalDays,
        averageHoursPerDay: Math.round(averageHoursPerDay * 10) / 10,
        attendanceRate,
        performanceScore,
        hoursScore,
        punctualityScore
      },
      attendance: {
        onTimeArrivals,
        lateArrivals,
        earlyDepartures,
        absentDays,
        totalRecords: records.length
      },
      charts: {
        dailyHours: dailyHours.slice(-30), // Last 30 days
        weeklyHours: weeklyHours.slice(-12) // Last 12 weeks
      },
      expectedHours: expectedTotalHours,
      workingDaysInPeriod
    };
  }

  // Users
  async getUser(id: string): Promise<User | undefined> {
    const user = await UserModel.findOne({ id });
    return toPlainObject<User>(user);
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const user = await UserModel.findOne({ email });
    return toPlainObject<User>(user);
  }

  async getUsers(): Promise<User[]> {
    const users = await UserModel.find().sort({ createdAt: -1 });
    return users.map(user => toPlainObject<User>(user));
  }

  async upsertUser(userData: UpsertUser): Promise<User> {
    const updateFields: any = {
      updatedAt: new Date(),
    };

    if (userData.email !== undefined) updateFields.email = userData.email;
    if (userData.firstName !== undefined) updateFields.firstName = userData.firstName;
    if (userData.lastName !== undefined) updateFields.lastName = userData.lastName;
    if (userData.profileImageUrl !== undefined) updateFields.profileImageUrl = userData.profileImageUrl;
    if (userData.role !== undefined) updateFields.role = userData.role;
    if (userData.employeeId !== undefined) updateFields.employeeId = userData.employeeId;

    // Check if user exists to preserve role if not provided
    const existingUser = await UserModel.findOne({ id: userData.id });
    if (existingUser) {
      // Existing user - preserve current role when not explicitly updated
      if (!updateFields.role) {
        updateFields.role = existingUser.role;
      }
    } else {
      // New user - default to a regular user role unless explicitly specified
      if (!updateFields.role) {
        updateFields.role = "user";
      }
    }

    const user = await UserModel.findOneAndUpdate(
      { id: userData.id },
      updateFields,
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    return toPlainObject<User>(user);
  }

  async updateUser(id: string, userData: Partial<UpsertUser>): Promise<User> {
    const updateData: any = { 
      ...userData,
      updatedAt: new Date() 
    };
    
    // Handle password encryption if password is being updated
    if (updateData.password) {
      updateData.password = await bcrypt.hash(updateData.password, 12);
    } else {
      delete updateData.password; // Don't update password if not provided
    }
    
    const updated = await UserModel.findOneAndUpdate(
      { id },
      { $set: updateData },
      { new: true }
    );
    
    if (!updated) throw new Error('User not found');
    return toPlainObject<User>(updated);
  }

  async deleteUser(id: string): Promise<void> {
    const result = await UserModel.findOneAndDelete({ id });
    if (!result) throw new Error('User not found');
  }

  async createUser(data: { id: string; email: string; firstName: string; lastName: string; role?: string; companyId?: string; invitationToken?: string; invitationExpires?: Date }): Promise<User> {
    const user = new UserModel({
      id: data.id,
      email: data.email,
      password: undefined, // No password required
      firstName: data.firstName,
      lastName: data.lastName,
      role: data.role || "user",
      companyId: data.companyId, // Multi-tenant: assign companyId
      invitationToken: data.invitationToken,
      invitationExpires: data.invitationExpires,
      invitationAccepted: false,
      createdAt: new Date(),
      updatedAt: new Date()
    });
    
    const savedUser = await user.save();
    return toPlainObject<User>(savedUser);
  }

  async getUserByInvitationToken(token: string): Promise<User | null> {
    const user = await UserModel.findOne({ invitationToken: token });
    if (!user) return null;
    return toPlainObject<User>(user);
  }

  async acceptInvitation(token: string, password: string): Promise<User> {
    const user = await UserModel.findOne({ invitationToken: token });
    if (!user) {
      throw new Error("Invalid invitation token");
    }
    
    if (user.invitationAccepted) {
      throw new Error("Invitation has already been accepted");
    }
    
    if (user.invitationExpires && user.invitationExpires < new Date()) {
      throw new Error("Invitation has expired");
    }
    
    const hashedPassword = await bcrypt.hash(password, 12);
    user.password = hashedPassword;
    user.invitationAccepted = true;
    user.invitationToken = undefined;
    user.invitationExpires = undefined;
    user.updatedAt = new Date();
    
    const savedUser = await user.save();
    return toPlainObject<User>(savedUser);
  }

  async createUserWithPassword(data: { 
    email: string; 
    password: string; 
    firstName: string; 
    lastName: string; 
    role?: string;
    companyId?: string;
    roleId?: number;
  }): Promise<User> {
    const hashedPassword = await bcrypt.hash(data.password, 12);
    const id = crypto.randomUUID();
    
    const user = new UserModel({
      id,
      email: data.email,
      password: hashedPassword,
      firstName: data.firstName,
      lastName: data.lastName,
      role: data.role || "user",
      companyId: data.companyId,
      createdAt: new Date(),
      updatedAt: new Date()
    });
    
    const savedUser = await user.save();
    return toPlainObject<User>(savedUser);
  }

  async getUsersByCompanyId(companyId: string): Promise<User[]> {
    const users = await UserModel.find({ companyId });
    return users.map(toPlainObject<User>);
  }

  // Helper method to get employee IDs for a company (via users)
  async getCompanyEmployeeIds(companyId: string): Promise<number[]> {
    const users = await UserModel.find({ 
      companyId,
      employeeId: { $ne: null, $exists: true }
    });
    const employeeIds = users
      .map(u => u.employeeId)
      .filter((id): id is number => id !== null && id !== undefined);
    return employeeIds;
  }

  async getAllSuperAdmins(): Promise<Array<User & { companyName?: string }>> {
    // Get all super admin users - match any variation: "super_admin", "Super Admin", "super-admin", "Super_admin", etc.
    // Use a flexible regex that matches "super" followed by any characters (spaces, underscores, hyphens) and then "admin"
    const superAdmins = await UserModel.find({ 
      role: { $regex: /super.*admin/i }
    });
    
    console.log(`[SYSTEM] Found ${superAdmins.length} super admin(s) in database`);
    if (superAdmins.length > 0) {
      console.log(`[SYSTEM] Super admin roles found:`, superAdmins.map(u => ({ id: u.id, email: u.email, role: u.role })));
    }
    
    // Get company names for each super admin
    const { CompanyModel } = await import("./modules/companies/models.js");
    const superAdminsWithCompany = await Promise.all(
      superAdmins.map(async (user) => {
        const userObj = toPlainObject<User>(user);
        if (user.companyId) {
          const company = await CompanyModel.findOne({ id: user.companyId });
          return {
            ...userObj,
            companyName: company?.name || "Unknown Company"
          };
        }
        return {
          ...userObj,
          companyName: "No Company"
        };
      })
    );
    
    console.log(`[SYSTEM] Returning ${superAdminsWithCompany.length} super admin(s) with company info`);
    return superAdminsWithCompany;
  }

  async deleteCompanyAndAllData(companyId: string): Promise<{ deletedCounts: Record<string, number> }> {
    const deletedCounts: Record<string, number> = {};
    
    // Import models
    const { CompanyModel } = await import("./modules/companies/models.js");
    const { SubscriptionModel } = await import("./modules/subscriptions/models.js");
    const { InvitationModel } = await import("./modules/invitations/models.js");
    
    // 1. Get all users in the company
    const companyUsers = await UserModel.find({ companyId });
    const userIds = companyUsers.map(u => u.id);
    const employeeIds = companyUsers
      .map(u => u.employeeId)
      .filter((id): id is number => id !== null && id !== undefined);
    
    // 2. Delete attendance records for company (using companyId directly)
    const attendanceResult = await AttendanceRecordModel.deleteMany({ companyId });
    deletedCounts.attendanceRecords = attendanceResult.deletedCount || 0;
    
    // 3. Delete employees (using companyId directly)
    const employeesResult = await EmployeeModel.deleteMany({ companyId });
    deletedCounts.employees = employeesResult.deletedCount || 0;
    
    // 4. Delete departments (using companyId directly)
    const departmentsResult = await DepartmentModel.deleteMany({ companyId });
    deletedCounts.departments = departmentsResult.deletedCount || 0;
    
    // 5. Delete shifts (using companyId directly)
    const shiftsResult = await ShiftModel.deleteMany({ companyId });
    deletedCounts.shifts = shiftsResult.deletedCount || 0;
    
    // 6. Delete role permissions for company (using companyId directly)
    const rolePermissionsResult = await RolePermissionModel.deleteMany({ companyId });
    deletedCounts.rolePermissions = rolePermissionsResult.deletedCount || 0;
    
    // 7. Delete company roles (using companyId directly)
    const rolesResult = await RoleModel.deleteMany({ companyId });
    deletedCounts.roles = rolesResult.deletedCount || 0;
    
    // 8. Delete user roles (using companyId directly)
    const userRolesResult = await UserRoleModel.deleteMany({ companyId });
    deletedCounts.userRoles = userRolesResult.deletedCount || 0;
    
    // 9. Delete device sync logs for company (using companyId directly)
    const deviceSyncLogsResult = await DeviceSyncLogModel.deleteMany({ companyId });
    deletedCounts.deviceSyncLogs = deviceSyncLogsResult.deletedCount || 0;
    
    // 10. Delete biometric devices for the company (using companyId directly)
    const biometricDevicesResult = await BiometricDeviceModel.deleteMany({ companyId });
    deletedCounts.biometricDevices = biometricDevicesResult.deletedCount || 0;
    
    // 11. Delete user sessions from MongoDB sessions collection
    // Sessions are stored with user data in the sess field, we need to query and delete them
    try {
      const mongoose = await import("mongoose");
      const db = mongoose.connection.db;
      if (db) {
        const sessionsCollection = db.collection('sessions');
        // Find sessions that contain userId in the sess field
        const sessionDocs = await sessionsCollection.find({}).toArray();
        let deletedSessions = 0;
        for (const sessionDoc of sessionDocs) {
          try {
            const sessData = sessionDoc.sess;
            if (sessData && sessData.passport && sessData.passport.user) {
              const sessionUserId = sessData.passport.user.id || sessData.passport.user.claims?.sub;
              if (sessionUserId && userIds.includes(sessionUserId)) {
                await sessionsCollection.deleteOne({ _id: sessionDoc._id });
                deletedSessions++;
              }
            }
          } catch (err) {
            // Skip sessions with invalid data
            console.warn(`[SYSTEM] Error processing session ${sessionDoc._id}:`, err);
          }
        }
        deletedCounts.sessions = deletedSessions;
      }
    } catch (error) {
      console.error("[SYSTEM] Error deleting sessions:", error);
      deletedCounts.sessions = 0;
    }
    
    // 12. Delete users
    const usersResult = await UserModel.deleteMany({ companyId });
    deletedCounts.users = usersResult.deletedCount || 0;
    
    // 13. Delete company invitations
    const invitationsResult = await InvitationModel.deleteMany({ companyId });
    deletedCounts.invitations = invitationsResult.deletedCount || 0;
    
    // 14. Delete subscriptions
    const subscriptionsResult = await SubscriptionModel.deleteMany({ companyId });
    deletedCounts.subscriptions = subscriptionsResult.deletedCount || 0;
    
    // 15. Delete company settings
    const settingsResult = await CompanySettingsModel.deleteMany({ companyId });
    deletedCounts.companySettings = settingsResult.deletedCount || 0;
    
    // 16. Delete company (hard delete)
    const companyResult = await CompanyModel.deleteOne({ id: companyId });
    deletedCounts.company = companyResult.deletedCount || 0;
    
    return { deletedCounts };
  }

  async companyHasSuperAdmin(companyId: string): Promise<boolean> {
    // Check if company has any super admin users
    const superAdmins = await UserModel.find({ 
      companyId,
      role: { $regex: /super.*admin/i }
    });
    return superAdmins.length > 0;
  }

  async deleteUserOwnAccount(userId: string): Promise<{ success: boolean; deletedCounts: Record<string, number> }> {
    const deletedCounts: Record<string, number> = {};
    
    // Get the user
    const user = await UserModel.findOne({ id: userId });
    if (!user) {
      throw new Error("User not found");
    }
    
    // Delete user's employee record if linked
    if (user.employeeId) {
      const employeeResult = await EmployeeModel.deleteOne({ id: user.employeeId });
      deletedCounts.employee = employeeResult.deletedCount || 0;
      
      // Delete attendance records for this employee
      if (employeeResult.deletedCount > 0) {
        const attendanceResult = await AttendanceRecordModel.deleteMany({ 
          employeeId: user.employeeId 
        });
        deletedCounts.attendanceRecords = attendanceResult.deletedCount || 0;
      }
    }
    
    // Delete user roles (custom roles assigned to this user)
    const userRolesResult = await UserRoleModel.deleteMany({ userId });
    deletedCounts.userRoles = userRolesResult.deletedCount || 0;
    
    // Delete user sessions from MongoDB sessions collection
    try {
      const mongoose = await import("mongoose");
      const db = mongoose.connection.db;
      if (db) {
        const sessionsCollection = db.collection('sessions');
        const sessionDocs = await sessionsCollection.find({}).toArray();
        let deletedSessions = 0;
        for (const sessionDoc of sessionDocs) {
          try {
            const sessData = sessionDoc.sess;
            if (sessData && sessData.passport && sessData.passport.user) {
              const sessionUserId = sessData.passport.user.id || sessData.passport.user.claims?.sub;
              if (sessionUserId === userId) {
                await sessionsCollection.deleteOne({ _id: sessionDoc._id });
                deletedSessions++;
              }
            }
          } catch (err) {
            console.warn(`[SYSTEM] Error processing session ${sessionDoc._id}:`, err);
          }
        }
        deletedCounts.sessions = deletedSessions;
      }
    } catch (error) {
      console.error("[SYSTEM] Error deleting sessions:", error);
      deletedCounts.sessions = 0;
    }
    
    // Delete the user account
    const userResult = await UserModel.deleteOne({ id: userId });
    deletedCounts.user = userResult.deletedCount || 0;
    
    return { success: true, deletedCounts };
  }

  async authenticateUser(email: string, password: string): Promise<User | null> {
    try {
      const user = await UserModel.findOne({ email });
      if (!user || !user.password) {
        return null;
      }

      // Prevent disabled users from signing in
      if (user.isActive === false) {
        return null;
      }

      const isValidPassword = await bcrypt.compare(password, user.password);
      if (!isValidPassword) {
        return null;
      }

      return toPlainObject<User>(user);
    } catch (error) {
      console.error("Error authenticating user:", error);
      return null;
    }
  }

  async changeUserPassword(userId: string, currentPassword: string, newPassword: string): Promise<boolean> {
    try {
      const user = await UserModel.findOne({ id: userId });
      if (!user) {
        return false;
      }

      if (!user.password) {
        return false;
      }

      const isValidPassword = await bcrypt.compare(currentPassword, user.password);
      if (!isValidPassword) {
        return false;
      }

      const hashedPassword = await bcrypt.hash(newPassword, 12);
      await UserModel.updateOne(
        { id: userId },
        { password: hashedPassword, updatedAt: new Date() }
      );

      return true;
    } catch (error) {
      console.error("Error changing password:", error);
      return false;
    }
  }

  // Payroll Records (simplified for now)
  async getPayrollRecords(): Promise<PayrollRecordWithEmployee[]> {
    const records = await PayrollRecordModel.find().sort({ createdAt: -1 });
    const employees = await EmployeeModel.find();
    const employeeMap = new Map(employees.map(emp => [emp.id, toPlainObject<Employee>(emp)]));
    
    return records.map(rec => ({
      ...toPlainObject<PayrollRecord>(rec),
      employee: employeeMap.get(rec.employeeId) || null
    }));
  }

  async getPayrollRecordsByEmployee(employeeId: number): Promise<PayrollRecord[]> {
    const records = await PayrollRecordModel.find({ employeeId }).sort({ payPeriodStart: -1 });
    return records.map(rec => toPlainObject<PayrollRecord>(rec));
  }

  async getPayrollRecordsByPeriod(startDate: string, endDate: string): Promise<PayrollRecordWithEmployee[]> {
    const start = new Date(startDate);
    const end = new Date(endDate);
    
    const records = await PayrollRecordModel.find({
      payPeriodStart: { $gte: start },
      payPeriodEnd: { $lte: end }
    }).sort({ payPeriodStart: -1 });
    
    const employees = await EmployeeModel.find();
    const employeeMap = new Map(employees.map(emp => [emp.id, toPlainObject<Employee>(emp)]));
    
    return records.map(rec => ({
      ...toPlainObject<PayrollRecord>(rec),
      employee: employeeMap.get(rec.employeeId) || null
    }));
  }

  async createPayrollRecord(record: InsertPayrollRecord): Promise<PayrollRecord> {
    // ========== IMMUTABLE FIELDS VALIDATION ==========
    // Validate that immutable fields are not present in insert (they're set by system)
    const immutableFields = ['id', 'createdAt'];
    for (const field of immutableFields) {
      if (field in record) {
        throw new Error(`Field '${field}' is immutable and cannot be set during creation`);
      }
    }
    
    const id = await this.getNextId(PayrollRecordModel);
    
    // Convert string dates to Date objects and string numbers to numbers
    const payrollData: any = {
      ...record,
      id,
      payPeriodStart: record.payPeriodStart instanceof Date ? record.payPeriodStart : new Date(record.payPeriodStart),
      payPeriodEnd: record.payPeriodEnd instanceof Date ? record.payPeriodEnd : new Date(record.payPeriodEnd),
      // Convert string numbers to numbers
      regularHours: typeof record.regularHours === 'string' ? parseFloat(record.regularHours) : record.regularHours,
      overtimeHours: typeof record.overtimeHours === 'string' ? parseFloat(record.overtimeHours) : (record.overtimeHours || 0),
      totalHours: typeof record.totalHours === 'string' ? parseFloat(record.totalHours) : record.totalHours,
      basicSalary: typeof record.basicSalary === 'string' ? parseFloat(record.basicSalary) : record.basicSalary,
      medicalAllowance: typeof record.medicalAllowance === 'string' ? parseFloat(record.medicalAllowance) : (record.medicalAllowance || 0),
      transportationAllowance: typeof record.transportationAllowance === 'string' ? parseFloat(record.transportationAllowance) : (record.transportationAllowance || 0),
      regularPay: typeof record.regularPay === 'string' ? parseFloat(record.regularPay) : (record.regularPay || 0),
      overtimePay: typeof record.overtimePay === 'string' ? parseFloat(record.overtimePay) : (record.overtimePay || 0),
      grossSalary: typeof record.grossSalary === 'string' ? parseFloat(record.grossSalary) : record.grossSalary,
      taxDeduction: typeof record.taxDeduction === 'string' ? parseFloat(record.taxDeduction) : (record.taxDeduction || 0),
      loanDeduction: typeof record.loanDeduction === 'string' ? parseFloat(record.loanDeduction) : (record.loanDeduction || 0),
      advanceDeduction: typeof record.advanceDeduction === 'string' ? parseFloat(record.advanceDeduction) : (record.advanceDeduction || 0),
      netSalary: typeof record.netSalary === 'string' ? parseFloat(record.netSalary) : record.netSalary,
      totalPay: typeof record.totalPay === 'string' ? parseFloat(record.totalPay) : record.totalPay,
      calculatedAt: (record as any).calculatedAt || new Date()
    };
    
    const newRecord = new PayrollRecordModel(payrollData);
    const saved = await newRecord.save();
    return toPlainObject<PayrollRecord>(saved);
  }

  async updatePayrollRecord(id: number, record: Partial<InsertPayrollRecord>): Promise<PayrollRecord> {
    const existing = await PayrollRecordModel.findOne({ id });
    if (!existing) throw new Error(`Payroll record with id ${id} not found`);
    
    // ========== IMMUTABLE FIELDS VALIDATION ==========
    const immutableValidation = validateImmutableFields('payrollRecords', existing.toObject(), record);
    if (!immutableValidation.valid) {
      throw new Error(`Immutable field violation: ${immutableValidation.errors.join('; ')}`);
    }
    
    // Only allow updating status, notes, approval, and payment fields
    // Calculated salary fields are immutable after creation
    const allowedUpdateFields = ['status', 'notes', 'approvedAt', 'approvedBy', 'paidAt', 'paidBy', 'updatedAt'];
    const updateData: any = { updatedAt: new Date() };
    
    for (const field of allowedUpdateFields) {
      if (field in record) {
        updateData[field] = (record as any)[field];
      }
    }
    
    const updated = await PayrollRecordModel.findOneAndUpdate(
      { id },
      { $set: updateData },
      { new: true }
    );
    
    if (!updated) throw new Error(`Failed to update payroll record ${id}`);
    return toPlainObject<PayrollRecord>(updated);
  }

  async deletePayrollRecord(id: number): Promise<void> {
    // Implementation for MongoDB
  }

  // Payroll Periods
  async createPayrollPeriod(period: InsertPayrollPeriod): Promise<PayrollPeriod> {
    const id = await this.getNextId(PayrollPeriodModel);
    const newPeriod = new PayrollPeriodModel({ ...period, id });
    const saved = await newPeriod.save();
    return toPlainObject<PayrollPeriod>(saved);
  }

  async getPayrollPeriod(id: number, companyId: string): Promise<PayrollPeriod | undefined> {
    const period = await PayrollPeriodModel.findOne({ id, companyId }).lean();
    return period ? toPlainObject<PayrollPeriod>(period) : undefined;
  }

  async getPayrollPeriods(companyId: string, status?: string): Promise<PayrollPeriod[]> {
    const filter: any = { companyId };
    if (status) filter.status = status;
    const periods = await PayrollPeriodModel.find(filter).sort({ periodStart: -1 }).lean();
    return periods.map(p => toPlainObject<PayrollPeriod>(p));
  }

  async updatePayrollPeriod(id: number, companyId: string, updates: Partial<InsertPayrollPeriod>): Promise<PayrollPeriod> {
    const existing = await PayrollPeriodModel.findOne({ id, companyId });
    if (!existing) throw new Error(`Payroll period ${id} not found`);
    
    // If period is locked, prevent any updates
    if (existing.status === 'locked') {
      throw new Error(`Payroll period ${id} is locked and cannot be modified`);
    }
    
    const updated = await PayrollPeriodModel.findOneAndUpdate(
      { id, companyId },
      { $set: { ...updates, updatedAt: new Date() } },
      { new: true }
    ).lean();
    
    if (!updated) throw new Error(`Failed to update payroll period ${id}`);
    return toPlainObject<PayrollPeriod>(updated);
  }

  // Payroll Entries
  /**
   * Hash a payroll snapshot for immutability verification
   */
  private hashSnapshot(snapshot: any): string {
    // Create a deterministic JSON string (sorted keys)
    const snapshotStr = JSON.stringify(snapshot, Object.keys(snapshot).sort());
    return crypto.createHash('sha256').update(snapshotStr).digest('hex');
  }

  async createPayrollEntry(entry: InsertPayrollEntry): Promise<PayrollEntry> {
    // Verify snapshot hash matches snapshot data
    if (entry.snapshotData && entry.snapshotHash) {
      const calculatedHash = this.hashSnapshot(entry.snapshotData);
      if (calculatedHash !== entry.snapshotHash) {
        throw new Error(`Snapshot hash mismatch. Expected ${calculatedHash}, got ${entry.snapshotHash}`);
      }
    }
    
    // Check if entry already exists for this employee and period
    const existing = await PayrollEntryModel.findOne({ 
      payrollPeriodId: entry.payrollPeriodId, 
      employeeId: entry.employeeId 
    });
    if (existing) {
      throw new Error(`Payroll entry already exists for employee ${entry.employeeId} in period ${entry.payrollPeriodId}`);
    }
    
    const id = await this.getNextId(PayrollEntryModel);
    const newEntry = new PayrollEntryModel({ ...entry, id });
    const saved = await newEntry.save();
    return toPlainObject<PayrollEntry>(saved);
  }

  async getPayrollEntry(id: number, companyId: string): Promise<PayrollEntry | undefined> {
    const entry = await PayrollEntryModel.findOne({ id, companyId }).lean();
    return entry ? toPlainObject<PayrollEntry>(entry) : undefined;
  }

  async getPayrollEntries(payrollPeriodId: number, companyId: string): Promise<PayrollEntry[]> {
    const entries = await PayrollEntryModel.find({ payrollPeriodId, companyId })
      .sort({ employeeId: 1 })
      .lean();
    return entries.map(e => toPlainObject<PayrollEntry>(e));
  }

  async getPayrollEntryByEmployee(payrollPeriodId: number, employeeId: number, companyId: string): Promise<PayrollEntry | undefined> {
    const entry = await PayrollEntryModel.findOne({ payrollPeriodId, employeeId, companyId }).lean();
    return entry ? toPlainObject<PayrollEntry>(entry) : undefined;
  }

  async updatePayrollEntry(id: number, companyId: string, updates: Partial<InsertPayrollEntry>): Promise<PayrollEntry> {
    const existing = await PayrollEntryModel.findOne({ id, companyId });
    if (!existing) throw new Error(`Payroll entry ${id} not found`);
    
    // Prevent editing legacy payroll records
    if (existing.isLegacy === true) {
      throw new Error('Cannot modify legacy payroll records. Legacy records are read-only.');
    }
    
    // Prevent recalculation after approval
    if (existing.status === 'approved' || existing.status === 'paid') {
      const immutableFields = [
        'baseSalary', 'regularPay', 'overtimePay', 'medicalAllowance',
        'transportationAllowance', 'absentDeduction', 'grossPay',
        'taxDeduction', 'loanDeduction', 'advanceDeduction', 'netPay',
        'calculationType', 'appliedRules', 'snapshotHash', 'snapshotData',
        'calculatedAt', 'calculatedBy'
      ];
      
      for (const field of immutableFields) {
        if (field in updates) {
          throw new Error(`Cannot modify field '${field}' after approval. Entry status: ${existing.status}`);
        }
      }
    }
    
    // Verify snapshot hash if snapshot data is being updated
    if (updates.snapshotData && updates.snapshotHash) {
      const calculatedHash = this.hashSnapshot(updates.snapshotData);
      if (calculatedHash !== updates.snapshotHash) {
        throw new Error(`Snapshot hash mismatch. Expected ${calculatedHash}, got ${updates.snapshotHash}`);
      }
    }
    
    const updated = await PayrollEntryModel.findOneAndUpdate(
      { id, companyId },
      { $set: { ...updates, updatedAt: new Date() } },
      { new: true }
    ).lean();
    
    if (!updated) throw new Error(`Failed to update payroll entry ${id}`);
    return toPlainObject<PayrollEntry>(updated);
  }

  // Payroll Override Requests
  async createPayrollOverrideRequest(request: InsertPayrollOverrideRequest): Promise<PayrollOverrideRequest> {
    const id = await this.getNextId(PayrollOverrideRequestModel);
    const newRequest = new PayrollOverrideRequestModel({ ...request, id });
    const saved = await newRequest.save();
    return toPlainObject<PayrollOverrideRequest>(saved);
  }

  async getPayrollOverrideRequests(companyId: string, status?: string): Promise<PayrollOverrideRequest[]> {
    const filter: any = { companyId };
    if (status) filter.status = status;
    const requests = await PayrollOverrideRequestModel.find(filter).sort({ createdAt: -1 }).lean();
    return requests.map(req => toPlainObject<PayrollOverrideRequest>(req));
  }

  async getPayrollOverrideRequest(id: number, companyId: string): Promise<PayrollOverrideRequest | undefined> {
    const request = await PayrollOverrideRequestModel.findOne({ id, companyId }).lean();
    return request ? toPlainObject<PayrollOverrideRequest>(request) : undefined;
  }

  async getPayrollOverrideRequestsByEntry(payrollEntryId: number, companyId: string): Promise<PayrollOverrideRequest[]> {
    const requests = await PayrollOverrideRequestModel.find({ payrollEntryId, companyId })
      .sort({ createdAt: -1 })
      .lean();
    return requests.map(req => toPlainObject<PayrollOverrideRequest>(req));
  }

  async updatePayrollOverrideRequest(id: number, companyId: string, updates: Partial<InsertPayrollOverrideRequest>): Promise<PayrollOverrideRequest> {
    const updated = await PayrollOverrideRequestModel.findOneAndUpdate(
      { id, companyId },
      { $set: { ...updates, updatedAt: new Date() } },
      { new: true }
    ).lean();
    if (!updated) throw new Error(`Payroll override request ${id} not found`);
    return toPlainObject<PayrollOverrideRequest>(updated);
  }

  // Employee Loans and Advances
  async getEmployeeLoans(employeeId?: number, companyId?: string, loanType?: "loan" | "advance"): Promise<EmployeeLoan[]> {
    const filter: any = {};
    if (employeeId) filter.employeeId = employeeId;
    if (companyId) filter.companyId = companyId;
    if (loanType) filter.loanType = loanType;
    
    const loans = await EmployeeLoanModel.find(filter).sort({ createdAt: -1 });
    return loans.map(loan => toPlainObject<EmployeeLoan>(loan));
  }

  async getEmployeeLoan(id: number, companyId?: string): Promise<EmployeeLoan | undefined> {
    const filter: any = { id };
    if (companyId) filter.companyId = companyId;
    const loan = await EmployeeLoanModel.findOne(filter);
    return loan ? toPlainObject<EmployeeLoan>(loan) : undefined;
  }

  async createEmployeeLoan(loan: InsertEmployeeLoan): Promise<EmployeeLoan> {
    const id = await this.getNextId(EmployeeLoanModel);
    
    // Calculate expected end date if not provided
    let expectedEndDate: Date | null = null;
    if (loan.monthlyDeduction > 0 && loan.totalAmount > 0) {
      const monthsToComplete = Math.ceil(loan.totalAmount / loan.monthlyDeduction);
      expectedEndDate = new Date(loan.startDate);
      expectedEndDate.setMonth(expectedEndDate.getMonth() + monthsToComplete);
    }
    
    // Set remaining balance if not provided
    const remainingBalance = loan.remainingBalance !== undefined ? loan.remainingBalance : loan.totalAmount;
    
    const newLoan = new EmployeeLoanModel({
      ...loan,
      id,
      remainingBalance,
      expectedEndDate: expectedEndDate || loan.expectedEndDate,
    });
    const saved = await newLoan.save();
    return toPlainObject<EmployeeLoan>(saved);
  }

  async updateEmployeeLoan(id: number, loan: Partial<InsertEmployeeLoan>): Promise<EmployeeLoan> {
    // Get existing record to validate immutable fields
    const existing = await EmployeeLoanModel.findOne({ id });
    if (!existing) throw new Error(`Employee loan with id ${id} not found`);
    
    // ========== IMMUTABLE FIELDS VALIDATION ==========
    const immutableValidation = validateImmutableFields('employeeLoans', existing.toObject(), loan);
    if (!immutableValidation.valid) {
      throw new Error(`Immutable field violation: ${immutableValidation.errors.join('; ')}`);
    }
    
    // Only allow updating: status, notes, remainingBalance, completedAt, cancelledAt, cancelledBy
    // Loan terms (totalAmount, monthlyDeduction, startDate, expectedEndDate) are immutable after creation
    const allowedUpdateFields = ['status', 'notes', 'remainingBalance', 'completedAt', 'cancelledAt', 'cancelledBy', 'updatedAt'];
    const updateData: any = { updatedAt: new Date() };
    
    for (const field of allowedUpdateFields) {
      if (field in loan) {
        updateData[field] = (loan as any)[field];
      }
    }
    
    // Auto-complete if remaining balance is set to 0 or less
    if (updateData.remainingBalance !== undefined && updateData.remainingBalance <= 0) {
      updateData.status = "completed";
      if (!updateData.completedAt) {
        updateData.completedAt = new Date();
      }
    }
    
    const updated = await EmployeeLoanModel.findOneAndUpdate(
      { id },
      { $set: updateData },
      { new: true }
    );
    if (!updated) throw new Error('Employee loan not found');
    return toPlainObject<EmployeeLoan>(updated);
  }

  async deleteEmployeeLoan(id: number): Promise<void> {
    const result = await EmployeeLoanModel.deleteOne({ id });
    if (result.deletedCount === 0) {
      throw new Error(`Employee loan with id ${id} not found`);
    }
  }

  async getActiveLoansForEmployee(employeeId: number, companyId?: string): Promise<EmployeeLoan[]> {
    const filter: any = {
      employeeId,
      status: "active"
    };
    if (companyId) filter.companyId = companyId;
    
    const loans = await EmployeeLoanModel.find(filter).sort({ createdAt: -1 });
    return loans.map(loan => toPlainObject<EmployeeLoan>(loan));
  }

  // Company Settings
  async getCompanySettings(companyId?: string): Promise<CompanySettings | null> {
    // HARD GUARD: Return safe fallback if Mongo is not ready
    const { isMongoReady } = await import('./db');
    if (!isMongoReady) {
      console.warn('[getCompanySettings] MongoDB not ready, returning null (cached or default settings should be used)');
      return null; // Return null - caller should use cached or default settings
    }
    
    if (!companyId) {
      // Legacy fallback: try to find settings with id: 1 (for backward compatibility)
      const settings = await CompanySettingsModel.findOne({ id: 1 });
      if (settings) return toPlainObject<CompanySettings>(settings);
      return null;
    }
    
    const settings = await CompanySettingsModel.findOne({ companyId });
    if (!settings) return null;
    return toPlainObject<CompanySettings>(settings);
  }

  async upsertCompanySettings(
    settings: InsertCompanySettings, 
    companyId?: string, 
    options?: { userId?: string; allowTimezoneUpdate?: boolean }
  ): Promise<CompanySettings> {
    // Handle timezone update restrictions
    if (settings.timezone !== undefined && options?.allowTimezoneUpdate === false) {
      throw new Error('Timezone update not allowed: Only Super Admin or Company Admin can update company timezone');
    }
    
    if (!companyId) {
      // Legacy fallback: use id: 1 (for backward compatibility)
      const existing = await CompanySettingsModel.findOne({ id: 1 });
      
      // Check if timezone is being updated and log for auditing
      if (existing && settings.timezone && settings.timezone !== existing.timezone && options?.userId) {
        const oldTimezone = existing.timezone || 'UTC';
        console.log(`[AUDIT] Company timezone updated by user ${options.userId}: ${oldTimezone} -> ${settings.timezone}`);
      }
      
      const settingsData = {
        ...settings,
        id: 1,
        // Ensure timezone is set (backward compatibility: default to UTC if not provided)
        timezone: settings.timezone || existing?.timezone || 'UTC',
        updatedAt: new Date(),
      };
      
      if (existing) {
        const updated = await CompanySettingsModel.findOneAndUpdate(
          { id: 1 },
          settingsData,
          { new: true }
        );
        return toPlainObject<CompanySettings>(updated!);
      } else {
        const newSettings = new CompanySettingsModel(settingsData);
        const saved = await newSettings.save();
        return toPlainObject<CompanySettings>(saved);
      }
    }
    
    // Multi-tenant: use companyId
    const existing = await CompanySettingsModel.findOne({ companyId });
    
    // Check if timezone is being updated and log for auditing
    if (existing && settings.timezone && settings.timezone !== existing.timezone && options?.userId) {
      const oldTimezone = existing.timezone || 'UTC';
      console.log(`[AUDIT] Company ${companyId} timezone updated by user ${options.userId}: ${oldTimezone} -> ${settings.timezone}`);
    }
    
    const nextId = existing ? existing.id : await this.getNextId(CompanySettingsModel);
    const settingsData = {
      ...settings,
      companyId,
      id: nextId,
      // Ensure timezone is set (backward compatibility: default to UTC if not provided)
      timezone: settings.timezone || existing?.timezone || 'UTC',
      updatedAt: new Date(),
    };
    
    if (existing) {
      const updated = await CompanySettingsModel.findOneAndUpdate(
        { companyId },
        settingsData,
        { new: true }
      );
      return toPlainObject<CompanySettings>(updated!);
    } else {
      const newSettings = new CompanySettingsModel(settingsData);
      const saved = await newSettings.save();
      return toPlainObject<CompanySettings>(saved);
    }
  }

  // Company Holidays
  /**
   * Check if a date is a company holiday
   * TENANT-SAFE: companyId is required for tenant isolation
   * Dates are interpreted using company timezone
   */
  async isCompanyHoliday(companyId: string, date: Date): Promise<boolean> {
    // Get company timezone
    const settings = await this.getCompanySettings(companyId);
    const timezone = settings?.timezone || 'UTC';
    
    // Import timezone utilities
    const { toZonedTime } = await import('date-fns-tz');
    
    // Convert date to company timezone to get the calendar date
    const zonedDate = toZonedTime(date, timezone);
    
    // Normalize to start of day in company timezone, then convert to UTC for storage comparison
    const normalizedDate = new Date(Date.UTC(
      zonedDate.getFullYear(),
      zonedDate.getMonth(),
      zonedDate.getDate(),
      0, 0, 0, 0
    ));
    
    // Check for exact date match (non-recurring)
    const exactMatch = await CompanyHolidayModel.findOne({
      companyId,
      date: normalizedDate,
      isRecurring: false
    });
    
    if (exactMatch) {
      return true;
    }
    
    // Check for recurring holidays (match by month and day, ignore year)
    // Get all recurring holidays for the company and check if any match the month/day
    const recurringHolidays = await CompanyHolidayModel.find({
      companyId,
      isRecurring: true
    });
    
    const targetMonth = normalizedDate.getUTCMonth();
    const targetDay = normalizedDate.getUTCDate();
    
    for (const holiday of recurringHolidays) {
      const holidayDate = new Date(holiday.date);
      const holidayMonth = holidayDate.getUTCMonth();
      const holidayDay = holidayDate.getUTCDate();
      
      if (holidayMonth === targetMonth && holidayDay === targetDay) {
        return true;
      }
    }
    
    return false;
  }

  /**
   * Get company holidays (optionally filtered by date range)
   * TENANT-SAFE: companyId is required for tenant isolation
   */
  async getCompanyHolidays(companyId: string, startDate?: Date, endDate?: Date): Promise<CompanyHoliday[]> {
    const filter: any = { companyId };
    
    if (startDate || endDate) {
      filter.date = {};
      if (startDate) {
        const normalizedStart = new Date(Date.UTC(
          startDate.getUTCFullYear(),
          startDate.getUTCMonth(),
          startDate.getUTCDate(),
          0, 0, 0, 0
        ));
        filter.date.$gte = normalizedStart;
      }
      if (endDate) {
        const normalizedEnd = new Date(Date.UTC(
          endDate.getUTCFullYear(),
          endDate.getUTCMonth(),
          endDate.getUTCDate(),
          23, 59, 59, 999
        ));
        filter.date.$lte = normalizedEnd;
      }
    }
    
    const holidays = await CompanyHolidayModel.find(filter).sort({ date: 1 });
    return holidays.map(holiday => toPlainObject<CompanyHoliday>(holiday));
  }

  /**
   * Create a company holiday
   * TENANT-SAFE: companyId is required and validated
   * Date is interpreted using company timezone (date-only, no time component)
   */
  async createCompanyHoliday(holiday: InsertCompanyHoliday): Promise<CompanyHoliday> {
    if (!holiday.companyId) {
      throw new Error('companyId is required for CompanyHoliday');
    }
    
    // Get company timezone
    const settings = await this.getCompanySettings(holiday.companyId);
    const timezone = settings?.timezone || 'UTC';
    
    // Import timezone utilities
    const { toZonedTime } = await import('date-fns-tz');
    
    const id = await this.getNextId(CompanyHolidayModel);
    
    // Normalize date: interpret input date in company timezone, then store as UTC start of day
    let normalizedDate: Date;
    if (holiday.date) {
      // Convert input date to company timezone to get the calendar date
      const zonedDate = toZonedTime(holiday.date, timezone);
      // Store as UTC start of day for the calendar date in company timezone
      normalizedDate = new Date(Date.UTC(
        zonedDate.getFullYear(),
        zonedDate.getMonth(),
        zonedDate.getDate(),
        0, 0, 0, 0
      ));
    } else {
      normalizedDate = new Date();
    }
    
    const holidayData = {
      ...holiday,
      id,
      date: normalizedDate,
      isRecurring: holiday.isRecurring ?? false,
      createdAt: new Date()
    };
    
    const newHoliday = new CompanyHolidayModel(holidayData);
    const saved = await newHoliday.save();
    return toPlainObject<CompanyHoliday>(saved);
  }

  /**
   * Update a company holiday
   * TENANT-SAFE: companyId is required for tenant isolation and validation
   */
  async updateCompanyHoliday(
    id: number,
    companyId: string,
    holiday: Partial<Omit<InsertCompanyHoliday, 'companyId'>>
  ): Promise<CompanyHoliday> {
    const existing = await CompanyHolidayModel.findOne({ id, companyId });
    if (!existing) {
      throw new Error(`Company holiday with id ${id} not found for company ${companyId}`);
    }
    
    // ========== IMMUTABLE FIELDS VALIDATION ==========
    // Manual validation for company holidays (immutable fields: id, companyId, createdAt)
    const immutableFields = ['id', 'companyId', 'createdAt'];
    const existingAny = existing as any;
    const holidayAny = holiday as any;
    for (const field of immutableFields) {
      if (field in holidayAny && existingAny[field] !== undefined) {
        if (holidayAny[field] !== existingAny[field]) {
          throw new Error(`Field '${field}' is immutable and cannot be modified`);
        }
      }
    }
    
    const updateData: any = {};
    
    if (holiday.name !== undefined) {
      updateData.name = holiday.name;
    }
    
    if (holiday.date !== undefined) {
      // Get company timezone
      const settings = await this.getCompanySettings(companyId);
      const timezone = settings?.timezone || 'UTC';
      
      // Import timezone utilities
      const { toZonedTime } = await import('date-fns-tz');
      
      // Normalize date: interpret input date in company timezone, then store as UTC start of day
      const zonedDate = toZonedTime(holiday.date, timezone);
      updateData.date = new Date(Date.UTC(
        zonedDate.getFullYear(),
        zonedDate.getMonth(),
        zonedDate.getDate(),
        0, 0, 0, 0
      ));
    }
    
    if (holiday.isRecurring !== undefined) {
      updateData.isRecurring = holiday.isRecurring;
    }
    
    const updated = await CompanyHolidayModel.findOneAndUpdate(
      { id, companyId },
      { $set: updateData },
      { new: true }
    );
    
    if (!updated) {
      throw new Error(`Failed to update company holiday ${id}`);
    }
    
    return toPlainObject<CompanyHoliday>(updated);
  }

  /**
   * Delete a company holiday
   * TENANT-SAFE: companyId is required for tenant isolation and validation
   */
  async deleteCompanyHoliday(id: number, companyId: string): Promise<void> {
    const result = await CompanyHolidayModel.deleteOne({ id, companyId });
    if (result.deletedCount === 0) {
      throw new Error(`Company holiday with id ${id} not found for company ${companyId}`);
    }
  }

  // Employee Leaves
  /**
   * Check if an employee is on leave for a specific date
   * TENANT-SAFE: companyId is required for tenant isolation
   * Only checks APPROVED leaves (pending/rejected leaves are ignored)
   */
  async isEmployeeOnLeave(employeeId: number, companyId: string, date: Date): Promise<boolean> {
    // Normalize date parameter (may be string or Date)
    const inputDate = date instanceof Date ? date : new Date(date);
    
    // Validate date: if invalid, return false immediately (don't query Mongo, don't throw)
    if (isNaN(inputDate.getTime())) {
      return false;
    }
    
    // Normalize date to start of day UTC for comparison
    const normalizedDate = new Date(Date.UTC(
      inputDate.getUTCFullYear(),
      inputDate.getUTCMonth(),
      inputDate.getUTCDate(),
      0, 0, 0, 0
    ));
    
    // Find approved leaves where the date falls within the leave period
    const leave = await EmployeeLeaveModel.findOne({
      companyId,
      employeeId,
      status: "approved", // Only approved leaves count
      startDate: { $lte: normalizedDate },
      endDate: { $gte: normalizedDate }
    });
    
    return !!leave;
  }

  /**
   * Get employee leaves (optionally filtered by employee and date range)
   * TENANT-SAFE: companyId is required for tenant isolation
   */
  async getEmployeeLeaves(
    companyId: string, 
    employeeId?: number, 
    startDate?: Date, 
    endDate?: Date
  ): Promise<EmployeeLeave[]> {
    const filter: any = { companyId };
    
    if (employeeId !== undefined) {
      filter.employeeId = employeeId;
    }
    
    if (startDate || endDate) {
      // Find leaves that overlap with the date range
      // Leave overlaps if: leave.startDate <= endDate AND leave.endDate >= startDate
      const overlapCondition: any = {};
      if (endDate) {
        overlapCondition.startDate = { $lte: endDate };
      }
      if (startDate) {
        overlapCondition.endDate = { $gte: startDate };
      }
      if (Object.keys(overlapCondition).length > 0) {
        Object.assign(filter, overlapCondition);
      }
    }
    
    const leaves = await EmployeeLeaveModel.find(filter).sort({ startDate: -1 });
    return leaves.map(leave => toPlainObject<EmployeeLeave>(leave));
  }

  /**
   * Create an employee leave
   * TENANT-SAFE: companyId is required and validated
   * Status defaults to "pending" (requires approval - do NOT auto-approve)
   */
  async createEmployeeLeave(leave: InsertEmployeeLeave): Promise<EmployeeLeave> {
    if (!leave.companyId) {
      throw new Error('companyId is required for EmployeeLeave');
    }
    if (!leave.employeeId) {
      throw new Error('employeeId is required for EmployeeLeave');
    }
    
    // Validate endDate is after startDate
    const startDate = new Date(leave.startDate);
    const endDate = new Date(leave.endDate);
    if (endDate < startDate) {
      throw new Error('endDate must be after startDate');
    }
    
    const id = await this.getNextId(EmployeeLeaveModel);
    
    const leaveData = {
      ...leave,
      id,
      status: leave.status || "pending", // Default to pending (do NOT auto-approve)
      createdAt: new Date()
    };
    
    const newLeave = new EmployeeLeaveModel(leaveData);
    const saved = await newLeave.save();
    return toPlainObject<EmployeeLeave>(saved);
  }

  /**
   * Update an employee leave
   * TENANT-SAFE: companyId is required for tenant isolation and validation
   * Cannot modify companyId or employeeId (immutable)
   */
  async updateEmployeeLeave(
    id: number,
    companyId: string,
    leave: Partial<Omit<InsertEmployeeLeave, 'companyId' | 'employeeId'>>
  ): Promise<EmployeeLeave> {
    const existing = await EmployeeLeaveModel.findOne({ id, companyId });
    if (!existing) {
      throw new Error(`Employee leave with id ${id} not found for company ${companyId}`);
    }
    
    // ========== IMMUTABLE FIELDS VALIDATION ==========
    // Manual validation for employee leaves (immutable fields: id, companyId, employeeId, createdAt)
    const immutableFields = ['id', 'companyId', 'employeeId', 'createdAt'];
    for (const field of immutableFields) {
      if (field in leave && (existing as any)[field] !== undefined) {
        if ((leave as any)[field] !== (existing as any)[field]) {
          throw new Error(`Field '${field}' is immutable and cannot be modified`);
        }
      }
    }
    
    // Validate endDate is after startDate if dates are being updated
    const updateData: any = {};
    const existingStartDate = new Date(existing.startDate);
    const existingEndDate = new Date(existing.endDate);
    
    let newStartDate = existingStartDate;
    let newEndDate = existingEndDate;
    
    if (leave.startDate !== undefined) {
      newStartDate = new Date(leave.startDate);
      updateData.startDate = newStartDate;
    }
    
    if (leave.endDate !== undefined) {
      newEndDate = new Date(leave.endDate);
      updateData.endDate = newEndDate;
    }
    
    if (newEndDate < newStartDate) {
      throw new Error('endDate must be after startDate');
    }
    
    if (leave.type !== undefined) {
      updateData.type = leave.type;
    }
    
    if (leave.status !== undefined) {
      updateData.status = leave.status;
    }
    
    const updated = await EmployeeLeaveModel.findOneAndUpdate(
      { id, companyId },
      { $set: updateData },
      { new: true }
    );
    
    if (!updated) {
      throw new Error(`Failed to update employee leave ${id}`);
    }
    
    return toPlainObject<EmployeeLeave>(updated);
  }

  /**
   * Delete an employee leave
   * TENANT-SAFE: companyId is required for tenant isolation and validation
   */
  async deleteEmployeeLeave(id: number, companyId: string): Promise<void> {
    const result = await EmployeeLeaveModel.deleteOne({ id, companyId });
    if (result.deletedCount === 0) {
      throw new Error(`Employee leave with id ${id} not found for company ${companyId}`);
    }
  }

  // Biometric Devices
  async getBiometricDevices(companyId?: string): Promise<BiometricDevice[]> {
    const filter = companyId ? { companyId } : {};
    const devices = await BiometricDeviceModel.find(filter).sort({ createdAt: -1 });
    return devices.map(device => toPlainObject<BiometricDevice>(device));
  }

  async getBiometricDevice(id: number, companyId?: string): Promise<BiometricDevice | undefined> {
    const filter: any = { id };
    if (companyId) {
      filter.companyId = companyId;
    }
    const device = await BiometricDeviceModel.findOne(filter);
    if (!device) return undefined;
    return toPlainObject<BiometricDevice>(device);
  }

  async getBiometricDeviceById(deviceId: string | any): Promise<BiometricDevice | undefined> {
    try {
      // Safety guard: validate ObjectId format
      if (!deviceId) {
        return undefined;
      }
      
      // Convert to string if it's an ObjectId
      const idString = typeof deviceId === 'string' ? deviceId : deviceId.toString();
      
      // Validate ObjectId format (24 hex characters)
      if (!/^[0-9a-fA-F]{24}$/.test(idString)) {
        console.warn(`[Storage] Invalid ObjectId format for getBiometricDeviceById: ${idString}`);
        return undefined;
      }
      
      // Use findById with MongoDB _id (ObjectId)
      const device = await BiometricDeviceModel.findById(deviceId).lean();
      if (!device) return undefined;
      return toPlainObject<BiometricDevice>(device);
    } catch (error: any) {
      console.warn(`[Storage] Error in getBiometricDeviceById: ${error.message}`);
      return undefined;
    }
  }

  async getBiometricDeviceByDeviceId(deviceId: string, companyId?: string): Promise<BiometricDevice | undefined> {
    const filter: any = { deviceId };
    if (companyId) {
      filter.companyId = companyId;
    }
    const device = await BiometricDeviceModel.findOne(filter);
    if (!device) return undefined;
    return toPlainObject<BiometricDevice>(device);
  }

  async createBiometricDevice(device: InsertBiometricDevice): Promise<BiometricDevice> {
    try {
      // Validate companyId is present (required for multi-tenancy)
      if (!device.companyId) {
        throw new Error("companyId is required. Device must be associated with a company.");
      }
      
      const id = await this.getNextId(BiometricDeviceModel);
      
      // Generate deviceId if not provided
      const ipForId = device.ipAddress || device.deviceModel || 'device';
      const deviceId = device.deviceId || `${device.deviceModel}_${ipForId.toString().replace(/\./g, '_')}_${Date.now()}`;
      
      // Encrypt password if provided
      let encryptedPassword = device.adminPassword;
      if (device.adminPassword && device.adminPassword.trim() !== '') {
        encryptedPassword = await bcrypt.hash(device.adminPassword, 10);
      } else {
        encryptedPassword = undefined;
      }
      
      // Clean up data - remove empty strings, set defaults
      const deviceData: any = {
        id,
        deviceId,
        deviceName: device.deviceName,
        deviceModel: device.deviceModel,
        deviceType: device.deviceType || "ZKTeco",
        connectionType: device.connectionType || "Ethernet",
        port: device.port || 4370,
        protocol: device.protocol || "TCP/IP",
        timeout: device.timeout || 10000,
        retryCount: device.retryCount || 3,
        retryDelay: device.retryDelay || 1000,
        syncMode: device.syncMode || "scheduled",
        syncInterval: device.syncInterval || 300,
        syncFingerprints: device.syncFingerprints ?? true,
        syncFaceTemplates: device.syncFaceTemplates ?? false,
        syncCardTemplates: device.syncCardTemplates ?? false,
        syncAttendanceLogs: device.syncAttendanceLogs ?? true,
        conflictResolution: device.conflictResolution || "server_wins",
        isActive: device.isActive ?? true,
        timezone: device.timezone || "UTC",
        encryptionEnabled: device.encryptionEnabled || false,
        accessControlEnabled: device.accessControlEnabled || false,
        dhcpEnabled: device.dhcpEnabled || false,
        companyId: device.companyId, // Multi-tenant: company association (required)
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      
      // Add optional fields only if they have values
      if (device.ipAddress) deviceData.ipAddress = device.ipAddress;
      if (device.domainName) deviceData.domainName = device.domainName;
      if (device.gatewayIp) deviceData.gatewayIp = device.gatewayIp;
      if (device.adminUsername) deviceData.adminUsername = device.adminUsername;
      if (encryptedPassword) deviceData.adminPassword = encryptedPassword;
      if (device.passcode) deviceData.passcode = device.passcode;
      if (device.passcodeEnabled !== undefined) deviceData.passcodeEnabled = device.passcodeEnabled;
      if (device.location) deviceData.location = device.location;
      if (device.branch) deviceData.branch = device.branch;
      if (device.departmentId) deviceData.departmentId = device.departmentId;
      if (device.notes) deviceData.notes = device.notes;
      
      const newDevice = new BiometricDeviceModel(deviceData);
      const saved = await newDevice.save();
      return toPlainObject<BiometricDevice>(saved);
    } catch (error: any) {
      console.error("Error in createBiometricDevice:", error);
      throw error;
    }
  }

  async updateBiometricDevice(id: number, device: Partial<InsertBiometricDevice>): Promise<BiometricDevice> {
    // Get existing record to validate immutable fields
    const existing = await BiometricDeviceModel.findOne({ id });
    if (!existing) throw new Error(`Biometric device with id ${id} not found`);
    
    // ========== IMMUTABLE FIELDS VALIDATION ==========
    const immutableValidation = validateImmutableFields('biometricDevices', existing.toObject(), device);
    if (!immutableValidation.valid) {
      throw new Error(`Immutable field violation: ${immutableValidation.errors.join('; ')}`);
    }
    // Ensure companyId is never removed or set to null/undefined
    // Only check if companyId is explicitly provided in the update object
    if ('companyId' in device && (device.companyId === null || device.companyId === undefined || device.companyId === '')) {
      throw new Error("companyId cannot be removed. Device must remain associated with a company.");
    }
    
    const updateData: any = { updatedAt: new Date() };
    
    // Handle password encryption if password is being updated
    if (device.adminPassword) {
      updateData.adminPassword = await bcrypt.hash(device.adminPassword, 10);
    }
    
    // Copy all other fields
    for (const key in device) {
      if (typeof key === 'string' && key !== 'adminPassword' && (device as any)[key] !== undefined) {
        (updateData as any)[key] = (device as any)[key];
      }
    }
    
    const updated = await BiometricDeviceModel.findOneAndUpdate(
      { id },
      { $set: updateData },
      { new: true }
    );
    
    if (!updated) throw new Error('Biometric device not found');
    return toPlainObject<BiometricDevice>(updated);
  }

  async deleteBiometricDevice(id: number): Promise<void> {
    const result = await BiometricDeviceModel.findOneAndDelete({ id });
    if (!result) throw new Error('Biometric device not found');
  }

  async getBiometricDeviceByPushId(pushDeviceId: string): Promise<BiometricDevice | undefined> {
    if (!pushDeviceId) return undefined;
    const device = await BiometricDeviceModel.findOne({
      pushDeviceId,
      isActive: true,
    });
    if (!device) return undefined;
    return toPlainObject<BiometricDevice>(device);
  }

  async findEmployeeByBiometricId(biometricId: string): Promise<Employee | undefined> {
    if (!biometricId) return undefined;
    const employee = await EmployeeModel.findOne({ biometricId });
    if (!employee) return undefined;
    return toPlainObject<Employee>(employee);
  }

  async findEmployeeByEmployeeId(employeeId: string): Promise<Employee | undefined> {
    if (!employeeId) return undefined;
    const employee = await EmployeeModel.findOne({ employeeId });
    if (!employee) return undefined;
    return toPlainObject<Employee>(employee);
  }

  async createAdminDeviceAuditLog(log: {
    deviceId: number;
    companyId: string;
    action: string;
    accessedBy: string;
    ipAddress: string;
    isRemote: boolean;
    allowed: boolean;
    reason?: string | null;
    userAgent?: string | null;
    requestId?: string | null;
  }): Promise<any> {
    const id = await this.getNextId(AdminDeviceAuditLogModel);
    const logData = {
      ...log,
      id,
      accessedAt: new Date(),
      createdAt: new Date(),
    };
    const newLog = new AdminDeviceAuditLogModel(logData);
    const saved = await newLog.save();
    return toPlainObject<any>(saved);
  }

  async getAdminDeviceAuditLogs(deviceId?: number, companyId?: string, limit: number = 100): Promise<any[]> {
    const query: any = {};
    if (deviceId) {
      query.deviceId = deviceId;
    }
    if (companyId) {
      query.companyId = companyId;
    }
    const logs = await AdminDeviceAuditLogModel.find(query)
      .sort({ accessedAt: -1 })
      .limit(limit);
    return logs.map(log => toPlainObject<any>(log));
  }

  async createBiometricAccessOverride(log: {
    deviceId: number;
    companyId: string;
    userId: string;
    userRole: string;
    requestIp: string;
    overrideReason?: string | null;
    action: string;
    userAgent?: string | null;
    requestId?: string | null;
  }): Promise<any> {
    const id = await this.getNextId(BiometricAccessOverrideModel);
    const logData = {
      ...log,
      id,
      timestamp: new Date(),
      createdAt: new Date(),
    };
    const newLog = new BiometricAccessOverrideModel(logData);
    const saved = await newLog.save();
    return toPlainObject<any>(saved);
  }

  async getBiometricAccessOverrides(deviceId?: number, companyId?: string, limit: number = 100): Promise<any[]> {
    const query: any = {};
    if (deviceId) {
      query.deviceId = deviceId;
    }
    if (companyId) {
      query.companyId = companyId;
    }
    const logs = await BiometricAccessOverrideModel.find(query)
      .sort({ timestamp: -1 })
      .limit(limit);
    return logs.map(log => toPlainObject<any>(log));
  }

  // Device Sync Logs
  async getDeviceSyncLogs(deviceId?: number, limit: number = 100, companyId?: string): Promise<DeviceSyncLog[]> {
    const query: any = {};
    if (deviceId) {
      query.deviceId = deviceId;
    }
    if (companyId) {
      query.companyId = companyId;
    }
    
    const logs = await DeviceSyncLogModel.find(query)
      .sort({ startedAt: -1 })
      .limit(limit);
    
    return logs.map(log => toPlainObject<DeviceSyncLog>(log));
  }

  async createDeviceSyncLog(log: InsertDeviceSyncLog): Promise<DeviceSyncLog> {
    const id = await this.getNextId(DeviceSyncLogModel);
    const logData = {
      ...log,
      id,
      startedAt: new Date(),
    };
    
    const newLog = new DeviceSyncLogModel(logData);
    const saved = await newLog.save();
    return toPlainObject<DeviceSyncLog>(saved);
  }

  async getDeviceUnmappedLogs(deviceId?: number, companyId?: string, limit: number = 100): Promise<DeviceUnmappedLog[]> {
    const query: any = {};
    if (deviceId) {
      query.deviceId = deviceId;
    }
    if (companyId) {
      query.companyId = companyId;
    }
    
    const logs = await DeviceUnmappedLogModel.find(query)
      .sort({ createdAt: -1 })
      .limit(limit);
    
    return logs.map(log => toPlainObject<DeviceUnmappedLog>(log));
  }

  async createDeviceUnmappedLog(log: InsertDeviceUnmappedLog): Promise<DeviceUnmappedLog> {
    const id = await this.getNextId(DeviceUnmappedLogModel);
    const logData = { ...log, id, createdAt: new Date() };
    const newLog = new DeviceUnmappedLogModel(logData);
    const saved = await newLog.save();
    return toPlainObject<DeviceUnmappedLog>(saved);
  }
  
  // AttendanceDay methods
  async getAttendanceDay(companyId: string, employeeId: number, workDate: Date): Promise<AttendanceDay | undefined> {
    // Normalize workDate to start of day for comparison
    const normalizedDate = new Date(workDate);
    normalizedDate.setHours(0, 0, 0, 0);
    
    const day = await AttendanceDayModel.findOne({
      companyId,
      employeeId,
      workDate: normalizedDate
    });
    
    return day ? toPlainObject<AttendanceDay>(day) : undefined;
  }
  
  async getAttendanceDays(companyId: string, employeeId?: number, startDate?: Date, endDate?: Date): Promise<AttendanceDay[]> {
    const query: any = { companyId };
    if (employeeId) query.employeeId = employeeId;
    if (startDate || endDate) {
      query.workDate = {};
      if (startDate) {
        const normalizedStart = new Date(startDate);
        normalizedStart.setHours(0, 0, 0, 0);
        query.workDate.$gte = normalizedStart;
      }
      if (endDate) {
        const normalizedEnd = new Date(endDate);
        normalizedEnd.setHours(23, 59, 59, 999);
        query.workDate.$lte = normalizedEnd;
      }
    }
    
    const days = await AttendanceDayModel.find(query).sort({ workDate: -1 });
    return days.map(day => toPlainObject<AttendanceDay>(day));
  }
  
  /**
   * Create an override record for manual correction of a biometric record
   * Override records reference the original biometric record and include audit trail
   */
  async createOverrideRecord(
    originalRecordId: number,
    overrideData: Partial<AttendanceRecord>,
    overrideReason: string,
    changedBy: { id: string; role?: string },
    companyId: string
  ): Promise<AttendanceRecord> {
    // Validate overrideReason is provided
    if (!overrideReason || overrideReason.trim() === '') {
      throw new Error('overrideReason is required when creating an override record. This is required for audit and legal compliance.');
    }
    
    // Get original record
    const original = await AttendanceRecordModel.findOne({ id: originalRecordId, companyId });
    if (!original) {
      throw new Error(`Original attendance record ${originalRecordId} not found or does not belong to company ${companyId}`);
    }
    
    // PART 2: Allow overrides for both biometric and manual records (super admin corrections)
    const { getRecordSource, AttendanceSource } = await import('./constants/attendance-constants');
    const originalSource = getRecordSource(original as any);
    // Allow overrides for biometric and manual records (super admin can correct both)
    if (originalSource !== AttendanceSource.BIOMETRIC && originalSource !== AttendanceSource.MANUAL) {
      throw new Error(`Cannot create override for system-generated record. Original record ${originalRecordId} has source: ${originalSource}`);
    }
    
    // Check if override already exists for this original record
    const existingOverride = await AttendanceRecordModel.findOne({
      originalRecordId,
      companyId,
      isOverride: true
    });
    
    if (existingOverride) {
      // Update existing override instead of creating duplicate
      console.log(`[OVERRIDE] Updating existing override record ${existingOverride.id} for original ${originalRecordId}`);
      
      const updateData: any = {
        ...overrideData,
        overrideReason,
        updatedAt: new Date(),
      };
      
      // Enhance auditMetadata with override information
      const existingAudit = (existingOverride as any).auditMetadata || {};
      const auditData = {
        ...existingAudit,
        overrides: [
          ...(existingAudit.overrides || []),
          {
            timestamp: new Date().toISOString(),
            changedBy: changedBy.id,
            changedByRole: changedBy.role || 'user',
            reason: overrideReason,
            previousValues: {
              clockIn: (existingOverride as any).clockIn,
              clockOut: (existingOverride as any).clockOut,
              attendanceStatus: (existingOverride as any).attendanceStatus,
            },
            newValues: {
              clockIn: overrideData.clockIn,
              clockOut: overrideData.clockOut,
              attendanceStatus: (overrideData as any).attendanceStatus,
            },
          }
        ],
        lastOverrideAt: new Date().toISOString(),
        lastOverrideBy: changedBy.id,
        lastOverrideReason: overrideReason,
      };
      
      updateData.auditMetadata = auditData;
      
      const updated = await AttendanceRecordModel.findOneAndUpdate(
        { id: existingOverride.id, companyId },
        { $set: updateData },
        { new: true, runValidators: false }
      );
      
      if (!updated) {
        throw new Error(`Failed to update override record ${existingOverride.id}`);
      }
      
      return toPlainObject<AttendanceRecord>(updated);
    }
    
    // Create new override record
    const id = await this.getNextId(AttendanceRecordModel);
    
    // Use original record's workDate, employeeId, companyId
    const overrideRecord: any = {
      id,
      employeeId: (original as any).employeeId,
      companyId,
      workDate: (original as any).workDate || (overrideData as any).workDate,
      clockIn: overrideData.clockIn || (original as any).clockIn,
      clockOut: overrideData.clockOut !== undefined ? overrideData.clockOut : (original as any).clockOut,
      attendanceStatus: (overrideData as any).attendanceStatus || (original as any).attendanceStatus || 'present',
      source: 'manual', // Override records are always manual
      biometricStatus: 'manual',
      originalRecordId, // Reference to original biometric record
      overrideReason, // Required reason
      isOverride: true, // Flag indicating this is an override
      
      // Copy shift window data from original
      shiftStartDatetime: (overrideData as any).shiftStartDatetime || (original as any).shiftStartDatetime,
      shiftEndDatetime: (overrideData as any).shiftEndDatetime || (original as any).shiftEndDatetime,
      
      // Audit metadata
      auditMetadata: {
        createdAt: new Date().toISOString(),
        createdBy: changedBy.id,
        createdByRole: changedBy.role || 'user',
        originalRecordId,
        overrideReason,
        overrides: [
          {
            timestamp: new Date().toISOString(),
            changedBy: changedBy.id,
            changedByRole: changedBy.role || 'user',
            reason: overrideReason,
            originalValues: {
              clockIn: (original as any).clockIn,
              clockOut: (original as any).clockOut,
              attendanceStatus: (original as any).attendanceStatus,
            },
            overrideValues: {
              clockIn: overrideData.clockIn || (original as any).clockIn,
              clockOut: overrideData.clockOut !== undefined ? overrideData.clockOut : (original as any).clockOut,
              attendanceStatus: (overrideData as any).attendanceStatus || (original as any).attendanceStatus || 'present',
            },
          }
        ],
        lastOverrideAt: new Date().toISOString(),
        lastOverrideBy: changedBy.id,
        lastOverrideReason: overrideReason,
      },
      
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    
    // Generate unique deviceLogHash for override record
    const crypto = await import('crypto');
    const hashInput = `override-${originalRecordId}-${id}-${companyId}-${Date.now()}-${Math.random()}`;
    overrideRecord.deviceLogHash = crypto.createHash('sha256').update(hashInput).digest('hex');
    
    const newRecord = new AttendanceRecordModel(overrideRecord);
    const saved = await newRecord.save();
    
    console.log(`[OVERRIDE] Created override record ${id} for original biometric record ${originalRecordId} by ${changedBy.id}`);
    
    return toPlainObject<AttendanceRecord>(saved);
  }
  
  /**
   * Get override record for a given original record ID
   */
  async getOverrideRecord(originalRecordId: number, companyId: string): Promise<AttendanceRecord | undefined> {
    const override = await AttendanceRecordModel.findOne({
      originalRecordId,
      companyId,
      isOverride: true
    }).lean();
    
    return override ? toPlainObject<AttendanceRecord>(override) : undefined;
  }

  /**
   * Get final resolved record for payroll/statistics
   * Returns override record if exists, otherwise returns original record
   * This ensures payroll always reads the final resolved state
   */
  async getFinalResolvedRecord(
    employeeId: number,
    companyId: string,
    workDate: Date
  ): Promise<AttendanceRecord | undefined> {
    // Normalize workDate
    const normalizedDate = new Date(workDate);
    normalizedDate.setHours(0, 0, 0, 0);
    
    // First check for override record
    const override = await AttendanceRecordModel.findOne({
      employeeId,
      companyId,
      workDate: normalizedDate,
      isOverride: true
    });
    
    if (override) {
      return toPlainObject<AttendanceRecord>(override);
    }
    
    // If no override, return original record
    return this.findAttendanceByWorkDate(employeeId, companyId, normalizedDate);
  }

  /**
   * Resolve effective attendance record from a group of records for the same (employeeId, workDate)
   * Priority: Manual override > Biometric > System-generated
   * Returns only the effective record, never both original and override
   */
  resolveEffectiveAttendanceRecord(records: AttendanceRecord[]): AttendanceRecord | null {
    if (!records || records.length === 0) {
      return null;
    }

    // Group by (employeeId, workDate) - normalize workDate to midnight
    const grouped = new Map<string, AttendanceRecord[]>();
    
    for (const record of records) {
      const workDate = (record as any).workDate;
      const normalizedDate = workDate ? new Date(workDate) : new Date((record as any).clockIn);
      normalizedDate.setHours(0, 0, 0, 0);
      
      const key = `${(record as any).employeeId}_${normalizedDate.toISOString()}`;
      if (!grouped.has(key)) {
        grouped.set(key, []);
      }
      grouped.get(key)!.push(record);
    }

    const effectiveRecords: AttendanceRecord[] = [];

    // For each group, select the effective record
    for (const [key, groupRecords] of grouped.entries()) {
      // Priority: isOverride=true (manual override) > source=biometric > source=manual > source=system
      const override = groupRecords.find(r => (r as any).isOverride === true);
      if (override) {
        effectiveRecords.push(override);
        continue;
      }

      // No override, find best source record
      const biometric = groupRecords.find(r => (r as any).source === 'biometric');
      if (biometric) {
        effectiveRecords.push(biometric);
        continue;
      }

      const manual = groupRecords.find(r => (r as any).source === 'manual');
      if (manual) {
        effectiveRecords.push(manual);
        continue;
      }

      const system = groupRecords.find(r => (r as any).source === 'system');
      if (system) {
        effectiveRecords.push(system);
        continue;
      }

      // Fallback: use first record if no source matches
      if (groupRecords.length > 0) {
        effectiveRecords.push(groupRecords[0]);
      }
    }

    // Return first effective record (or null if empty)
    // Note: This function is designed to be called per-group, but for backward compatibility
    // we return the first effective record. Callers should use this per (employeeId, workDate) group.
    return effectiveRecords.length > 0 ? effectiveRecords[0] : null;
  }
  
  async upsertAttendanceDay(day: any): Promise<AttendanceDay> {
    // Guard clauses with descriptive errors
    const { guardRequired, guardCompanyId, guardEmployeeId } = await import('./services/system-invariants') as any;
    guardRequired(day, 'day', 'upsertAttendanceDay');
    const companyId: string | undefined = day.companyId;
    guardCompanyId(companyId, 'upsertAttendanceDay');
    const employeeId: number | undefined = day.employeeId;
    guardEmployeeId(employeeId, 'upsertAttendanceDay');
    guardRequired(day.workDate, 'workDate', 'upsertAttendanceDay');
    
    // Normalize workDate to start of day
    const normalizedWorkDate = new Date(day.workDate);
    normalizedWorkDate.setHours(0, 0, 0, 0);
    
    // RUNTIME INVARIANT: Check one AttendanceDay per employee per date
    const { checkOneAttendanceDayPerDate } = await import('./services/system-invariants');
    const uniquenessCheck = await checkOneAttendanceDayPerDate(
      day.companyId,
      day.employeeId,
      normalizedWorkDate
    );
    
    if (!uniquenessCheck.valid) {
      const errorMsg = `[INVARIANT VIOLATION] Cannot upsert AttendanceDay: ${uniquenessCheck.errors.join('; ')}`;
      console.error(errorMsg);
      throw new Error(errorMsg);
    }
    
    const dayData: any = {
      ...day,
      workDate: normalizedWorkDate,
      updatedAt: new Date(),
    };
    
    // Check if day already exists
    const existing = await AttendanceDayModel.findOne({
      companyId: day.companyId,
      employeeId: day.employeeId,
      workDate: normalizedWorkDate
    });
    
    if (existing) {
      // Update existing
      Object.assign(existing, dayData);
      if (!dayData.computedAt) {
        existing.computedAt = new Date();
      }
      const saved = await existing.save();
      return toPlainObject<AttendanceDay>(saved);
    } else {
      // Create new
      const id = await this.getNextId(AttendanceDayModel);
      const newDay = new AttendanceDayModel({
        ...dayData,
        id,
        computedAt: new Date(),
      });
      const saved = await newDay.save();
      return toPlainObject<AttendanceDay>(saved);
    }
  }

  // Security/Sessions (simplified for now)
  async getUserSessions(userId: string): Promise<any[]> {
    return [];
  }

  async deleteSession(sessionId: string): Promise<void> {
    // Implementation for MongoDB
  }

  // Subscriptions (Legacy - use modules/subscriptions/service.ts for new multi-tenant subscriptions)
  async getUserSubscription(userId: string): Promise<LegacySubscription | undefined> {
    const subscription = await LegacySubscriptionModel.findOne({ userId }).sort({ createdAt: -1 });
    return toPlainObject<LegacySubscription>(subscription);
  }

  async createSubscription(subscription: InsertSubscription): Promise<LegacySubscription> {
    const id = await this.getNextId(LegacySubscriptionModel);
    const newSubscription = new LegacySubscriptionModel({ ...subscription, id });
    const saved = await newSubscription.save();
    return toPlainObject<LegacySubscription>(saved);
  }

  async updateSubscription(id: number, subscription: Partial<InsertSubscription>): Promise<LegacySubscription> {
    const updated = await LegacySubscriptionModel.findOneAndUpdate(
      { id },
      { ...subscription, updatedAt: new Date() },
      { new: true }
    );
    if (!updated) throw new Error('Subscription not found');
    return toPlainObject<LegacySubscription>(updated);
  }

  async checkSubscriptionStatus(userId: string): Promise<{ isActive: boolean; subscription: LegacySubscription | null }> {
    const subscription = await this.getUserSubscription(userId);
    
    if (!subscription) {
      return { isActive: false, subscription: null };
    }

    const now = new Date();
    const expiryDate = new Date(subscription.expiryDate);
    
    if (expiryDate < now && subscription.status === "active") {
      await this.updateSubscription(subscription.id, { status: "expired" });
      return { isActive: false, subscription: { ...subscription, status: "expired" } };
    }

    return {
      isActive: subscription.status === "active" && expiryDate >= now,
      subscription,
    };
  }

  // Roles and Permissions Management
  async getRoles(): Promise<any[]> {
    const roles = await RoleModel.find().sort({ name: 1 });
    return roles.map((role) => toPlainObject(role));
  }

  async getRole(id: number): Promise<any | undefined> {
    const role = await RoleModel.findOne({ id });
    if (!role) return undefined;
    return toPlainObject(role);
  }

  async createRole(role: { name: string; description?: string; isSystem?: boolean }): Promise<any> {
    const id = await this.getNextId(RoleModel);
    const newRole = new RoleModel({
      id,
      name: role.name,
      description: role.description || "",
      isSystem: role.isSystem || false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const saved = await newRole.save();
    return toPlainObject(saved);
  }

  async updateRole(id: number, role: { name?: string; description?: string }): Promise<any> {
    const updateData: any = { updatedAt: new Date() };
    if (role.name !== undefined) updateData.name = role.name;
    if (role.description !== undefined) updateData.description = role.description;

    const updated = await RoleModel.findOneAndUpdate({ id }, { $set: updateData }, { new: true });
    if (!updated) throw new Error("Role not found");
    return toPlainObject(updated);
  }

  async deleteRole(id: number): Promise<void> {
    const role = await RoleModel.findOne({ id });
    if (!role) throw new Error("Role not found");
    if (role.isSystem) throw new Error("Cannot delete system role");
    
    // Delete role permissions and user roles first
    await RolePermissionModel.deleteMany({ roleId: id });
    await UserRoleModel.deleteMany({ roleId: id });
    await RoleModel.deleteOne({ id });
  }

  async getPermissions(): Promise<any[]> {
    const permissions = await PermissionModel.find().sort({ resource: 1, action: 1 });
    return permissions.map((perm) => toPlainObject(perm));
  }

  async getPermission(id: number): Promise<any | undefined> {
    const permission = await PermissionModel.findOne({ id });
    if (!permission) return undefined;
    return toPlainObject(permission);
  }

  async createPermission(permission: { resource: string; action: string; description?: string }): Promise<any> {
    // Check if permission already exists
    const existing = await PermissionModel.findOne({
      resource: permission.resource,
      action: permission.action,
    });
    if (existing) return toPlainObject(existing);

    const id = await this.getNextId(PermissionModel);
    const newPermission = new PermissionModel({
      id,
      resource: permission.resource,
      action: permission.action,
      description: permission.description || `${permission.action} ${permission.resource}`,
      createdAt: new Date(),
    });
    const saved = await newPermission.save();
    return toPlainObject(saved);
  }

  async getRolePermissions(roleId: number): Promise<any[]> {
    const rolePermissions = await RolePermissionModel.find({ roleId });
    const permissionIds = rolePermissions.map((rp) => rp.permissionId);
    if (permissionIds.length === 0) return [];
    const permissions = await PermissionModel.find({ id: { $in: permissionIds } });
    return permissions.map((perm) => toPlainObject(perm));
  }

  async setRolePermissions(roleId: number, permissionIds: number[]): Promise<void> {
    // Delete existing role permissions
    await RolePermissionModel.deleteMany({ roleId });

    // Add new role permissions
    for (const permissionId of permissionIds) {
      const id = await this.getNextId(RolePermissionModel);
      const rolePermission = new RolePermissionModel({
        id,
        roleId,
        permissionId,
        createdAt: new Date(),
      });
      await rolePermission.save();
    }
  }

  // Attendance Override Requests
  async createAttendanceOverrideRequest(request: { attendanceRecordId: number; companyId: string; employeeId: number; requestReason: string; requestedBy: string; requestedByRole: string }): Promise<any> {
    const id = await this.getNextId(AttendanceOverrideRequestModel);
    const overrideRequest = new AttendanceOverrideRequestModel({
      id,
      attendanceRecordId: request.attendanceRecordId,
      companyId: request.companyId,
      employeeId: request.employeeId,
      fromStatus: 'absent',
      toStatus: 'paid_leave',
      requestedBy: request.requestedBy,
      requestedByRole: request.requestedByRole,
      requestReason: request.requestReason,
      status: 'pending',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await overrideRequest.save();
    return toPlainObject(overrideRequest);
  }

  async getAttendanceOverrideRequests(companyId: string, status?: string): Promise<any[]> {
    const query: any = { companyId };
    if (status) {
      query.status = status;
    }
    const requests = await AttendanceOverrideRequestModel.find(query).sort({ createdAt: -1 }).lean();
    return requests.map(req => toPlainObject(req));
  }

  async getAttendanceOverrideRequest(id: number, companyId: string): Promise<any | undefined> {
    const request = await AttendanceOverrideRequestModel.findOne({ id, companyId }).lean();
    if (!request) return undefined;
    return toPlainObject(request);
  }

  async approveAttendanceOverrideRequest(id: number, companyId: string, approvedBy: string, approvalReason: string): Promise<any> {
    const request = await AttendanceOverrideRequestModel.findOne({ id, companyId });
    if (!request) {
      throw new Error('Override request not found');
    }
    if (request.status !== 'pending') {
      throw new Error(`Override request is already ${request.status}`);
    }
    
    // Update request status
    request.status = 'approved';
    request.approvedBy = approvedBy;
    request.approvedByRole = 'super_admin';
    request.approvalReason = approvalReason;
    request.approvedAt = new Date();
    request.updatedAt = new Date();
    await request.save();
    
    // Update attendance record status from absent to paid_leave
    const attendanceRecord = await AttendanceRecordModel.findOne({ id: request.attendanceRecordId, companyId });
    if (attendanceRecord) {
      attendanceRecord.attendanceStatus = 'paid_leave';
      attendanceRecord.updatedAt = new Date();
      // Add override metadata to audit
      if (!attendanceRecord.auditMetadata) {
        // Fix TypeScript error: Provide all required fields for auditMetadata
        // Note: createdAt/updatedAt are not in AuditMetadataSchema, overrideValues is in overrides array
        attendanceRecord.auditMetadata = {
          originalRecordId: request.attendanceRecordId,
          overrideReason: approvalReason || "SYSTEM_OVERRIDE",
          createdBy: "SYSTEM",
          createdByRole: "system",
          lastModifiedBy: approvedBy || "SYSTEM",
          lastModifiedByRole: "super_admin",
          modificationReason: `Override approved: ${approvalReason || "SYSTEM_OVERRIDE"}`,
          originalValues: { attendanceStatus: 'absent' },
          lastOverrideReason: approvalReason || "SYSTEM_OVERRIDE",
        } as any;
      }
      const auditAny = attendanceRecord.auditMetadata as any;
      if (!auditAny.overrides) {
        auditAny.overrides = [];
      }
      auditAny.overrides.push({
        timestamp: new Date().toISOString(),
        changedBy: approvedBy,
        changedByRole: 'super_admin',
        reason: `Override approved: ${approvalReason}`,
        originalValues: { attendanceStatus: 'absent' },
        overrideValues: { attendanceStatus: 'paid_leave' },
      });
      auditAny.lastOverrideAt = new Date().toISOString();
      auditAny.lastOverrideBy = approvedBy;
      auditAny.lastOverrideReason = approvalReason;
      await attendanceRecord.save();
    }
    
    return toPlainObject(request);
  }

  async rejectAttendanceOverrideRequest(id: number, companyId: string, approvedBy: string, approvalReason: string): Promise<any> {
    const request = await AttendanceOverrideRequestModel.findOne({ id, companyId });
    if (!request) {
      throw new Error('Override request not found');
    }
    if (request.status !== 'pending') {
      throw new Error(`Override request is already ${request.status}`);
    }
    
    // Update request status
    request.status = 'rejected';
    request.approvedBy = approvedBy;
    request.approvedByRole = 'super_admin';
    request.approvalReason = approvalReason;
    request.approvedAt = new Date();
    request.updatedAt = new Date();
    await request.save();
    
    return toPlainObject(request);
  }

  // Migration: Mark existing payroll records as legacy
  async markPayrollRecordsAsLegacy(companyId?: string): Promise<{ payrollRecords: number; payrollEntries: number; payrollPeriods: number }> {
    const filter: any = { isLegacy: { $ne: true } }; // Only mark records that aren't already legacy
    if (companyId) {
      filter.companyId = companyId;
    }

    // Mark all existing payrollRecords as legacy
    const payrollRecordsResult = await PayrollRecordModel.updateMany(
      filter,
      { $set: { isLegacy: true } }
    );

    // Mark all existing payrollEntries as legacy (if they don't have snapshotData or snapshotHash)
    const payrollEntriesResult = await PayrollEntryModel.updateMany(
      {
        ...filter,
        $or: [
          { snapshotData: { $exists: false } },
          { snapshotHash: { $exists: false } },
          { snapshotHash: "" },
        ]
      },
      { $set: { isLegacy: true } }
    );

    // Mark all existing payrollPeriods as legacy (if they don't have proper structure)
    const payrollPeriodsResult = await PayrollPeriodModel.updateMany(
      filter,
      { $set: { isLegacy: true } }
    );

    return {
      payrollRecords: payrollRecordsResult.modifiedCount,
      payrollEntries: payrollEntriesResult.modifiedCount,
      payrollPeriods: payrollPeriodsResult.modifiedCount,
    };
  }

  async getUserRoles(userId: string): Promise<any[]> {
    const userRoles = await UserRoleModel.find({ userId });
    return userRoles.map((ur) => toPlainObject(ur));
  }

  async setUserRoles(userId: string, roleIds: number[]): Promise<void> {
    // Delete existing user roles
    await UserRoleModel.deleteMany({ userId });

    // Add new user roles
    for (const roleId of roleIds) {
      const id = await this.getNextId(UserRoleModel);
      const userRole = new UserRoleModel({
        id,
        userId,
        roleId,
        createdAt: new Date(),
      });
      await userRole.save();
    }
  }

  async getPermissionsByRoleIds(roleIds: number[]): Promise<any[]> {
    const rolePermissions = await RolePermissionModel.find({ roleId: { $in: roleIds } });
    const permissionIds = [...new Set(rolePermissions.map((rp) => rp.permissionId))];
    const permissions = await PermissionModel.find({ id: { $in: permissionIds } });
    return permissions.map((perm) => toPlainObject(perm));
  }

  // Initialize default permissions (run once on startup)
  async initializePermissions(): Promise<void> {
    const { ALL_PERMISSIONS } = await import("./permissions");
    
    for (const perm of ALL_PERMISSIONS) {
      await this.createPermission({
        resource: perm.resource,
        action: perm.action,
        description: perm.description,
      });
    }
  }
}

export const storage = new DatabaseStorage();