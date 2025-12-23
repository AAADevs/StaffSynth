# MongoDB Atlas Schema Design - Production Grade

## Overview
This document defines production-grade MongoDB schemas for StaffSynth's attendance, biometric device, employee, and payroll systems. The schemas are designed for:
- **Multi-tenancy**: All collections support `companyId` for data isolation
- **Data Integrity**: Immutable fields, validation, and audit trails
- **Performance**: Strategic indexing for common query patterns
- **Security**: Encryption requirements for sensitive data
- **Auditability**: Complete change tracking for compliance

---

## 1. Attendance Records Collection

**Collection Name:** `attendance_records`

### Schema Definition

```javascript
{
  // Primary Identifiers (IMMUTABLE)
  _id: ObjectId,                    // MongoDB auto-generated
  id: Number,                       // Application-level unique ID (IMMUTABLE)
  companyId: String,                // Multi-tenant isolation (IMMUTABLE)
  employeeId: Number,               // Reference to employees.id (IMMUTABLE)
  
  // Time Tracking (IMMUTABLE after creation)
  clockIn: Date,                    // Actual clock-in timestamp (IMMUTABLE)
  clockOut: Date | null,            // Actual clock-out timestamp (IMMUTABLE once set)
  
  // Shift Window Calculation (IMMUTABLE - calculated at creation)
  shiftStartDatetime: Date | null,  // Policy-resolved shift start (IMMUTABLE)
  shiftEndDatetime: Date | null,    // Policy-resolved shift end (IMMUTABLE)
  workDate: Date | null,            // Policy-resolved work date (IMMUTABLE)
  
  // Source & Status Tracking
  source: String,                    // Enum: "biometric" | "manual" | "system" (IMMUTABLE)
  biometricStatus: String,           // Deprecated, kept for backward compatibility
  attendanceStatus: String,          // Enum: "present" | "absent" | "half_day" | "paid_leave"
  stateMachineState: String,         // Current state: "NO_RECORD" | "PRESENT" | "ABSENT" | "INCOMPLETE" | "AUTO_CLOSED" | "ADJUSTED" | "LEAVE" | "HOLIDAY_DAYOFF"
  isAdjusted: Boolean,               // Flag indicating manual adjustment
  
  // Device Tracking (IMMUTABLE for biometric records)
  deviceId: String | null,          // Biometric device identifier
  deviceLogHash: String | null,      // SHA-256 hash of device log (IMMUTABLE, prevents duplicates)
  
  // Audit & Notes
  notes: String | null,              // User-entered notes
  auditMetadata: {                  // Structured audit data
    createdBy: String | null,        // User ID who created record
    createdByRole: String | null,    // Role of creator
    lastModifiedBy: String | null,   // User ID who last modified
    lastModifiedByRole: String | null,
    modificationReason: String | null,
    originalValues: Object | null,   // Snapshot before modification
    correctionHistory: Array<{       // Array of corrections
      correctedAt: Date,
      correctedBy: String,
      correctedByRole: String,
      fieldChanged: String,
      oldValue: any,
      newValue: any,
      reason: String
    }>
  },
  
  // Timestamps (IMMUTABLE)
  createdAt: Date,                   // Record creation time (IMMUTABLE)
  updatedAt: Date                    // Last modification time
}
```

### Index Requirements

```javascript
// Primary lookups
{ companyId: 1, employeeId: 1 }                    // Employee attendance within company
{ companyId: 1, workDate: 1 }                       // Daily attendance reports
{ companyId: 1, employeeId: 1, workDate: 1 }        // Specific employee on specific date

// Shift window queries
{ shiftStartDatetime: 1 }                           // Overnight shift queries
{ shiftEndDatetime: 1 }                             // Shift end queries
{ companyId: 1, shiftStartDatetime: 1, shiftEndDatetime: 1 }  // Shift window range queries

// Duplicate prevention (SPARSE - only for biometric records)
{ deviceLogHash: 1, companyId: 1 }, { unique: true, sparse: true }

// State machine queries
{ companyId: 1, stateMachineState: 1 }             // Active sessions, incomplete records
{ companyId: 1, attendanceStatus: 1, workDate: 1 }  // Status-based reports

// Source tracking
{ companyId: 1, source: 1, createdAt: 1 }          // Manual vs biometric analysis

// Time-based queries
{ clockIn: 1 }                                      // Chronological queries
{ companyId: 1, clockIn: 1, clockOut: 1 }          // Time range queries
```

### Schema Validations

```javascript
{
  $jsonSchema: {
    bsonType: "object",
    required: ["id", "companyId", "employeeId", "clockIn", "source", "createdAt"],
    properties: {
      id: { bsonType: "int", description: "must be a positive integer" },
      companyId: { bsonType: "string", minLength: 1, description: "must be a non-empty string" },
      employeeId: { bsonType: "int", minimum: 1, description: "must be a positive integer" },
      clockIn: { bsonType: "date", description: "must be a valid date" },
      clockOut: {
        bsonType: ["date", "null"],
        description: "must be a date or null"
      },
      source: {
        enum: ["biometric", "manual", "system"],
        description: "must be one of the enum values"
      },
      attendanceStatus: {
        enum: ["present", "absent", "half_day", "paid_leave"],
        description: "must be one of the enum values"
      },
      stateMachineState: {
        enum: ["NO_RECORD", "PRESENT", "ABSENT", "INCOMPLETE", "AUTO_CLOSED", "ADJUSTED", "LEAVE", "HOLIDAY_DAYOFF"],
        description: "must be one of the enum values"
      },
      deviceLogHash: {
        bsonType: ["string", "null"],
        pattern: "^[a-f0-9]{64}$",  // SHA-256 hex format
        description: "must be a 64-character hex string or null"
      }
    }
  }
}
```

### Immutable Fields
- `id`, `companyId`, `employeeId` (set at creation, never changed)
- `clockIn` (actual event time, never modified)
- `clockOut` (once set, never modified - corrections create new records or audit entries)
- `shiftStartDatetime`, `shiftEndDatetime`, `workDate` (calculated at creation)
- `source` (determined at creation)
- `deviceId`, `deviceLogHash` (for biometric records)
- `createdAt` (system timestamp)

### Encryption Requirements
- **None** - Attendance data is not PII/sensitive, but access should be controlled via `companyId`

### Design Rationale
1. **Separate Raw from Processed**: `clockIn`/`clockOut` are raw events; `shiftStartDatetime`/`workDate` are policy-processed
2. **Duplicate Prevention**: `deviceLogHash` prevents processing same device log twice
3. **Audit Trail**: `auditMetadata.correctionHistory` tracks all changes for compliance
4. **State Machine**: `stateMachineState` enables complex workflow tracking
5. **Source Tracking**: `source` field ensures manual entries cannot be overwritten by biometric sync

---

## 2. Biometric Devices Collection

**Collection Name:** `biometric_devices`

### Schema Definition

```javascript
{
  // Primary Identifiers (IMMUTABLE)
  _id: ObjectId,
  id: Number,                       // Application-level unique ID (IMMUTABLE)
  deviceId: String,                 // Unique device identifier (IMMUTABLE)
  companyId: String,                // Multi-tenant isolation (IMMUTABLE)
  
  // Device Identification
  deviceName: String,               // User-friendly label
  deviceModel: String,              // e.g., "X628", "F7", "ZK4500"
  deviceType: String,              // Default: "ZKTeco"
  serialNumber: String | null,     // Hardware serial number
  
  // Connectivity (ENCRYPTED at rest)
  connectionType: String,           // Enum: "Ethernet" | "USB" | "Serial"
  ipAddress: String | null,         // Device IP (ENCRYPTED)
  domainName: String | null,        // Domain name for connection
  gatewayIp: String | null,         // Gateway IP (ENCRYPTED)
  dhcpEnabled: Boolean,
  port: Number,                     // Default: 4370
  protocol: String,                 // Default: "TCP/IP"
  timeout: Number,                  // milliseconds, default: 10000
  retryCount: Number,               // Default: 3
  retryDelay: Number,               // milliseconds, default: 1000
  
  // Authentication & Security (ENCRYPTED at rest)
  adminUsername: String | null,     // Device admin username (ENCRYPTED)
  adminPassword: String | null,     // Device admin password (ENCRYPTED - use MongoDB Client-Side Field Level Encryption)
  passcode: String | null,          // Device passcode (ENCRYPTED)
  passcodeEnabled: Boolean,
  authenticationKey: String | null, // Secure handshake key (ENCRYPTED)
  encryptionEnabled: Boolean,
  
  // Data Synchronization
  syncMode: String,                 // Enum: "realtime" | "scheduled" | "manual"
  syncInterval: Number,             // seconds, default: 300
  syncFingerprints: Boolean,
  syncFaceTemplates: Boolean,
  syncCardTemplates: Boolean,
  syncAttendanceLogs: Boolean,
  lastSyncAt: Date | null,
  lastSyncStatus: String | null,   // Enum: "success" | "failed" | "partial"
  lastSyncError: String | null,
  conflictResolution: String,      // Default: "server_wins"
  
  // Device Status
  isOnline: Boolean,                // Current connection status
  isActive: Boolean,                // Enable/disable device
  lastSeenAt: Date | null,
  connectionStatus: String,         // Enum: "connected" | "disconnected" | "error"
  
  // Cloud Push / ADMS Integration
  pushMode: String,                 // Enum: "none" | "zkteco_push"
  pushDeviceId: String | null,      // Device identifier for push (ENCRYPTED)
  pushSecret: String | null,        // Shared secret for push auth (ENCRYPTED)
  pushLastSeenAt: Date | null,
  pushLastError: String | null,
  
  // Device Information
  firmwareVersion: String | null,
  location: String | null,          // Physical location
  branch: String | null,            // Branch/office name
  branchId: Number | null,         // Legacy branch reference
  departmentId: Number | null,      // Department reference
  
  // Device Capabilities
  maxUserCapacity: Number,          // Default: 1000
  supportsFaceRecognition: Boolean,
  supportsCardReader: Boolean,
  supportsPassword: Boolean,
  supportsAntiPassback: Boolean,
  
  // Time & Access Settings
  timezone: String,                 // Default: "UTC"
  allowedShifts: [Number],          // Array of shift IDs
  accessControlEnabled: Boolean,
  
  // Metadata
  notes: String | null,
  createdAt: Date,                 // IMMUTABLE
  updatedAt: Date
}
```

### Index Requirements

```javascript
// Primary lookups
{ deviceId: 1, companyId: 1 }, { unique: true }    // Device lookup
{ companyId: 1 }                                    // All devices for company
{ companyId: 1, isActive: 1 }                        // Active devices only

// Push integration
{ pushDeviceId: 1 }, { unique: true, sparse: true }  // Push device lookup

// Status queries
{ companyId: 1, connectionStatus: 1 }               // Connection status monitoring
{ companyId: 1, isOnline: 1 }                      // Online devices
{ lastSeenAt: 1 }                                   // Device health monitoring
```

### Schema Validations

```javascript
{
  $jsonSchema: {
    bsonType: "object",
    required: ["id", "deviceId", "companyId", "deviceName", "deviceModel"],
    properties: {
      id: { bsonType: "int", minimum: 1 },
      deviceId: { bsonType: "string", minLength: 1 },
      companyId: { bsonType: "string", minLength: 1 },
      deviceName: { bsonType: "string", minLength: 1 },
      deviceModel: { bsonType: "string", minLength: 1 },
      connectionType: { enum: ["Ethernet", "USB", "Serial"] },
      port: { bsonType: "int", minimum: 1, maximum: 65535 },
      syncMode: { enum: ["realtime", "scheduled", "manual"] },
      connectionStatus: { enum: ["connected", "disconnected", "error"] },
      pushMode: { enum: ["none", "zkteco_push"] },
      ipAddress: {
        bsonType: ["string", "null"],
        pattern: "^((25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\\.){3}(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$"
      }
    }
  }
}
```

### Immutable Fields
- `id`, `deviceId`, `companyId` (set at creation)
- `createdAt` (system timestamp)

### Encryption Requirements
- **MongoDB Client-Side Field Level Encryption (CSFLE)** for:
  - `adminPassword` (sensitive authentication)
  - `passcode` (device access code)
  - `authenticationKey` (secure handshake)
  - `pushSecret` (push authentication)
  - `ipAddress`, `gatewayIp` (network security)
  - `pushDeviceId` (device identifier)

### Design Rationale
1. **Security First**: All credentials encrypted at rest using CSFLE
2. **Multi-Protocol Support**: Handles Ethernet, USB, Serial connections
3. **Push Integration**: Supports ZKTeco ADMS push mode for real-time sync
4. **Status Tracking**: Comprehensive connection and sync status monitoring
5. **Capability Flags**: Device feature detection for conditional logic

---

## 3. Device Sync Logs Collection

**Collection Name:** `device_sync_logs`

### Schema Definition

```javascript
{
  // Primary Identifiers (IMMUTABLE)
  _id: ObjectId,
  id: Number,                       // Application-level unique ID (IMMUTABLE)
  deviceId: Number,                 // Reference to biometric_devices.id (IMMUTABLE)
  companyId: String,                // Multi-tenant isolation (IMMUTABLE)
  
  // Sync Operation Details
  syncType: String,                 // Enum: "users" | "attendance" | "templates" | "full"
  status: String,                   // Enum: "success" | "failed" | "partial"
  
  // Record Counts (IMMUTABLE after completion)
  recordsProcessed: Number,         // Total records processed
  recordsCreated: Number,           // New records created
  recordsUpdated: Number,           // Existing records updated
  recordsFailed: Number,            // Records that failed processing
  
  // Error Tracking
  errorMessage: String | null,      // Error details if status is "failed"
  errorDetails: {                   // Structured error information
    errorCode: String | null,
    errorType: String | null,       // "connection" | "authentication" | "data" | "validation"
    affectedRecords: [Number] | null,  // IDs of records that failed
    stackTrace: String | null
  },
  
  // Timing Information (IMMUTABLE)
  startedAt: Date,                 // Sync start time (IMMUTABLE)
  completedAt: Date | null,         // Sync completion time (IMMUTABLE once set)
  duration: Number | null,          // milliseconds (IMMUTABLE once set)
  
  // Metadata
  syncConfig: {                     // Configuration used for this sync
    syncMode: String,
    syncInterval: Number,
    conflictResolution: String
  },
  createdAt: Date                  // Log creation time (IMMUTABLE)
}
```

### Index Requirements

```javascript
// Primary lookups
{ deviceId: 1, companyId: 1 }                      // Device sync history
{ companyId: 1, startedAt: -1 }                     // Recent syncs for company
{ companyId: 1, status: 1, startedAt: -1 }          // Failed syncs monitoring

// Time-based queries
{ startedAt: -1 }                                   // Chronological sync logs
{ companyId: 1, syncType: 1, startedAt: -1 }        // Type-specific sync history
```

### Schema Validations

```javascript
{
  $jsonSchema: {
    bsonType: "object",
    required: ["id", "deviceId", "companyId", "syncType", "status", "startedAt"],
    properties: {
      id: { bsonType: "int", minimum: 1 },
      deviceId: { bsonType: "int", minimum: 1 },
      companyId: { bsonType: "string", minLength: 1 },
      syncType: { enum: ["users", "attendance", "templates", "full"] },
      status: { enum: ["success", "failed", "partial"] },
      recordsProcessed: { bsonType: "int", minimum: 0 },
      recordsCreated: { bsonType: "int", minimum: 0 },
      recordsUpdated: { bsonType: "int", minimum: 0 },
      recordsFailed: { bsonType: "int", minimum: 0 }
    }
  }
}
```

### Immutable Fields
- `id`, `deviceId`, `companyId` (set at creation)
- `recordsProcessed`, `recordsCreated`, `recordsUpdated`, `recordsFailed` (finalized on completion)
- `startedAt`, `completedAt`, `duration` (timing information)
- `createdAt` (system timestamp)

### Encryption Requirements
- **None** - Sync logs are operational data, not sensitive

### Design Rationale
1. **Audit Trail**: Complete history of all sync operations
2. **Error Tracking**: Structured error details for debugging
3. **Performance Monitoring**: Duration tracking for optimization
4. **Compliance**: Immutable logs for audit purposes

---

## 4. Employees Collection

**Collection Name:** `employees`

### Schema Definition

```javascript
{
  // Primary Identifiers (IMMUTABLE)
  _id: ObjectId,
  id: Number,                       // Application-level unique ID (IMMUTABLE)
  employeeId: String,               // Human-readable employee ID (IMMUTABLE)
  companyId: String,                // Multi-tenant isolation (IMMUTABLE)
  
  // Personal Information (ENCRYPTED for PII)
  firstName: String,                // ENCRYPTED if required by compliance
  lastName: String,                 // ENCRYPTED if required by compliance
  email: String,                    // ENCRYPTED if required by compliance
  phone: String | null,             // ENCRYPTED if required by compliance
  photoUrl: String | null,          // URL to profile photo
  
  // Employment Details
  position: String | null,
  departmentId: Number | null,     // Reference to departments.id
  shiftId: Number | null,           // Reference to shifts.id
  status: String,                   // Enum: "active" | "inactive" | "on_leave"
  hireDate: Date | null,
  
  // Biometric Integration
  biometricId: String | null,       // ZKTeco device user ID (ENCRYPTED)
  bitrix24Id: String | null,       // External system integration
  
  // Payroll Information (ENCRYPTED - sensitive financial data)
  basicSalary: Number,               // Base monthly salary (ENCRYPTED)
  medicalAllowance: Number,          // Monthly medical allowance (ENCRYPTED)
  transportationAllowance: Number,  // Monthly transportation allowance (ENCRYPTED)
  hourlyRate: Number | null,        // Hourly wage rate (ENCRYPTED)
  monthlySalary: Number | null,     // Deprecated - use basicSalary (ENCRYPTED)
  salaryType: String,               // Enum: "monthly" | "hourly"
  overtimeRate: Number,             // Overtime multiplier, default: 1.5
  monthlyTaxDeduction: Number | null,  // Manual tax deduction (ENCRYPTED)
  currency: String,                 // Currency code: "USD" | "PKR" | "AED" | "EUR"
  
  // Timestamps
  createdAt: Date,                  // IMMUTABLE
  updatedAt: Date
}
```

### Index Requirements

```javascript
// Primary lookups
{ employeeId: 1, companyId: 1 }, { unique: true }   // Unique employee ID per company
{ companyId: 1 }                                    // All employees for company
{ email: 1, companyId: 1 }, { unique: true, sparse: true }  // Email lookup

// Biometric integration
{ biometricId: 1, companyId: 1 }, { unique: true, sparse: true }  // Biometric ID lookup

// Employment queries
{ companyId: 1, status: 1 }                         // Active employees
{ companyId: 1, departmentId: 1 }                   // Department employees
{ companyId: 1, shiftId: 1 }                        // Shift employees
```

### Schema Validations

```javascript
{
  $jsonSchema: {
    bsonType: "object",
    required: ["id", "employeeId", "companyId", "firstName", "lastName", "email"],
    properties: {
      id: { bsonType: "int", minimum: 1 },
      employeeId: { bsonType: "string", minLength: 1 },
      companyId: { bsonType: "string", minLength: 1 },
      firstName: { bsonType: "string", minLength: 1 },
      lastName: { bsonType: "string", minLength: 1 },
      email: {
        bsonType: "string",
        pattern: "^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}$"
      },
      status: { enum: ["active", "inactive", "on_leave"] },
      salaryType: { enum: ["monthly", "hourly"] },
      currency: { enum: ["USD", "PKR", "AED", "EUR"] },
      basicSalary: { bsonType: "number", minimum: 0 },
      medicalAllowance: { bsonType: "number", minimum: 0 },
      transportationAllowance: { bsonType: "number", minimum: 0 },
      overtimeRate: { bsonType: "number", minimum: 1.0 }
    }
  }
}
```

### Immutable Fields
- `id`, `employeeId`, `companyId` (set at creation)
- `createdAt` (system timestamp)

### Encryption Requirements
- **MongoDB Client-Side Field Level Encryption (CSFLE)** for:
  - `firstName`, `lastName` (PII - if required by compliance)
  - `email`, `phone` (PII - if required by compliance)
  - `biometricId` (sensitive identifier)
  - `basicSalary`, `medicalAllowance`, `transportationAllowance`, `hourlyRate`, `monthlySalary`, `monthlyTaxDeduction` (financial data - **MUST ENCRYPT**)

### Design Rationale
1. **PII Protection**: Personal information encrypted per compliance requirements
2. **Financial Security**: All salary data encrypted at rest
3. **Multi-Currency**: Currency field supports international operations
4. **Flexible Payroll**: Supports both monthly and hourly employees
5. **Biometric Integration**: `biometricId` links to device user records

---

## 5. Payroll Records Collection

**Collection Name:** `payroll_records`

### Schema Definition

```javascript
{
  // Primary Identifiers (IMMUTABLE)
  _id: ObjectId,
  id: Number,                       // Application-level unique ID (IMMUTABLE)
  employeeId: Number,               // Reference to employees.id (IMMUTABLE)
  companyId: String,                // Multi-tenant isolation (IMMUTABLE)
  
  // Pay Period (IMMUTABLE)
  payPeriodStart: Date,             // Pay period start date (IMMUTABLE)
  payPeriodEnd: Date,               // Pay period end date (IMMUTABLE)
  
  // Hours Worked (IMMUTABLE after calculation)
  regularHours: Number,             // Regular hours worked (IMMUTABLE)
  overtimeHours: Number,            // Overtime hours worked (IMMUTABLE)
  totalHours: Number,               // Total hours (IMMUTABLE)
  
  // Salary Components (IMMUTABLE after calculation - ENCRYPTED)
  basicSalary: Number,              // Base monthly salary (ENCRYPTED)
  medicalAllowance: Number,         // Medical allowance (ENCRYPTED)
  transportationAllowance: Number, // Transportation allowance (ENCRYPTED)
  regularPay: Number,               // Pay based on regular hours (ENCRYPTED)
  overtimePay: Number,              // Pay based on overtime hours (ENCRYPTED)
  
  // Calculated Totals (IMMUTABLE after calculation - ENCRYPTED)
  grossSalary: Number,              // Basic + Allowances + Hours pay (ENCRYPTED)
  taxDeduction: Number,             // Tax amount (ENCRYPTED)
  loanDeduction: Number,            // Loan repayment amount (ENCRYPTED)
  advanceDeduction: Number,          // Advance salary deduction (ENCRYPTED)
  netSalary: Number,                // Gross - Tax - Loan - Advance (ENCRYPTED)
  totalPay: Number,                 // Deprecated - same as netSalary (ENCRYPTED)
  
  // Currency & Status
  currency: String,                 // Currency code: "USD" | "PKR" | "AED" | "EUR"
  status: String,                   // Enum: "pending" | "approved" | "paid"
  
  // Audit Trail
  notes: String | null,
  calculatedAt: Date,              // When payroll was calculated (IMMUTABLE)
  calculatedBy: String | null,      // User ID who calculated (IMMUTABLE)
  approvedAt: Date | null,         // When payroll was approved
  approvedBy: String | null,       // User ID who approved
  paidAt: Date | null,             // When payroll was paid
  paidBy: String | null,            // User ID who marked as paid
  
  // Source Data Reference (for recalculation)
  sourceAttendanceRecords: [Number] | null,  // Array of attendance_record.id used in calculation
  sourceCalculationMethod: String,           // "hours" | "attendance"
  
  // Timestamps
  createdAt: Date,                  // IMMUTABLE
  updatedAt: Date
}
```

### Index Requirements

```javascript
// Primary lookups
{ employeeId: 1, companyId: 1 }                     // Employee payroll history
{ companyId: 1, payPeriodStart: 1, payPeriodEnd: 1 }  // Pay period queries
{ companyId: 1, status: 1 }                         // Payroll status filtering

// Time-based queries
{ payPeriodStart: 1, payPeriodEnd: 1 }              // Period range queries
{ companyId: 1, calculatedAt: -1 }                  // Recent calculations
{ companyId: 1, approvedAt: -1 }                     // Recent approvals
```

### Schema Validations

```javascript
{
  $jsonSchema: {
    bsonType: "object",
    required: ["id", "employeeId", "companyId", "payPeriodStart", "payPeriodEnd", 
               "regularHours", "overtimeHours", "totalHours", "grossSalary", "netSalary"],
    properties: {
      id: { bsonType: "int", minimum: 1 },
      employeeId: { bsonType: "int", minimum: 1 },
      companyId: { bsonType: "string", minLength: 1 },
      payPeriodStart: { bsonType: "date" },
      payPeriodEnd: { bsonType: "date" },
      regularHours: { bsonType: "number", minimum: 0 },
      overtimeHours: { bsonType: "number", minimum: 0 },
      totalHours: { bsonType: "number", minimum: 0 },
      grossSalary: { bsonType: "number", minimum: 0 },
      netSalary: { bsonType: "number", minimum: 0 },
      status: { enum: ["pending", "approved", "paid"] },
      currency: { enum: ["USD", "PKR", "AED", "EUR"] },
      sourceCalculationMethod: { enum: ["hours", "attendance"] }
    }
  }
}
```

### Immutable Fields
- `id`, `employeeId`, `companyId` (set at creation)
- `payPeriodStart`, `payPeriodEnd` (pay period boundaries)
- `regularHours`, `overtimeHours`, `totalHours` (calculated values)
- All salary fields (`basicSalary`, `grossSalary`, `netSalary`, etc.) - once calculated, create new record for corrections
- `calculatedAt`, `calculatedBy` (calculation audit)
- `createdAt` (system timestamp)

### Encryption Requirements
- **MongoDB Client-Side Field Level Encryption (CSFLE)** for **ALL** financial fields:
  - `basicSalary`, `medicalAllowance`, `transportationAllowance`
  - `regularPay`, `overtimePay`
  - `grossSalary`, `taxDeduction`, `loanDeduction`, `advanceDeduction`, `netSalary`, `totalPay`

### Design Rationale
1. **Financial Security**: All monetary values encrypted at rest
2. **Immutability**: Calculated values never change - corrections create new records
3. **Audit Trail**: Complete tracking of calculation, approval, and payment
4. **Source Reference**: Links to attendance records for recalculation
5. **Multi-Currency**: Supports international payroll

---

## 6. Employee Loans Collection

**Collection Name:** `employee_loans`

### Schema Definition

```javascript
{
  // Primary Identifiers (IMMUTABLE)
  _id: ObjectId,
  id: Number,                       // Application-level unique ID (IMMUTABLE)
  employeeId: Number,               // Reference to employees.id (IMMUTABLE)
  companyId: String,                // Multi-tenant isolation (IMMUTABLE)
  
  // Loan Details (IMMUTABLE after creation)
  loanType: String,                 // Enum: "loan" | "advance" (IMMUTABLE)
  totalAmount: Number,              // Total loan/advance amount (IMMUTABLE - ENCRYPTED)
  monthlyDeduction: Number,        // Amount to deduct per month (IMMUTABLE - ENCRYPTED)
  startDate: Date,                 // When loan/advance was granted (IMMUTABLE)
  expectedEndDate: Date | null,    // Expected completion date (IMMUTABLE)
  
  // Current Status
  remainingBalance: Number,        // Remaining amount to be paid (ENCRYPTED)
  status: String,                  // Enum: "active" | "completed" | "cancelled"
  
  // Audit Trail
  notes: String | null,
  createdBy: String | null,        // User ID who created loan (IMMUTABLE)
  completedAt: Date | null,        // When loan was completed
  cancelledAt: Date | null,        // When loan was cancelled
  cancelledBy: String | null,       // User ID who cancelled
  
  // Timestamps
  createdAt: Date,                 // IMMUTABLE
  updatedAt: Date
}
```

### Index Requirements

```javascript
// Primary lookups
{ employeeId: 1, companyId: 1 }                     // Employee loans
{ companyId: 1, status: 1 }                        // Active loans
{ employeeId: 1, status: 1, companyId: 1 }          // Active loans per employee

// Time-based queries
{ startDate: 1 }                                    // Loans by start date
{ companyId: 1, startDate: 1 }                      // Company loans by date
```

### Schema Validations

```javascript
{
  $jsonSchema: {
    bsonType: "object",
    required: ["id", "employeeId", "companyId", "loanType", "totalAmount", 
               "monthlyDeduction", "remainingBalance", "startDate", "status"],
    properties: {
      id: { bsonType: "int", minimum: 1 },
      employeeId: { bsonType: "int", minimum: 1 },
      companyId: { bsonType: "string", minLength: 1 },
      loanType: { enum: ["loan", "advance"] },
      totalAmount: { bsonType: "number", minimum: 0 },
      monthlyDeduction: { bsonType: "number", minimum: 0 },
      remainingBalance: { bsonType: "number", minimum: 0 },
      status: { enum: ["active", "completed", "cancelled"] }
    }
  }
}
```

### Immutable Fields
- `id`, `employeeId`, `companyId` (set at creation)
- `loanType`, `totalAmount`, `monthlyDeduction`, `startDate`, `expectedEndDate` (loan terms)
- `createdBy` (creation audit)
- `createdAt` (system timestamp)

### Encryption Requirements
- **MongoDB Client-Side Field Level Encryption (CSFLE)** for:
  - `totalAmount`, `monthlyDeduction`, `remainingBalance` (financial data)

### Design Rationale
1. **Financial Security**: All loan amounts encrypted
2. **Immutability**: Loan terms never change - create new loan for modifications
3. **Status Tracking**: Clear lifecycle (active → completed/cancelled)
4. **Audit Trail**: Complete tracking of loan creation and completion

---

## 7. Leaves Collection

**Collection Name:** `leaves`

### Schema Definition

```javascript
{
  // Primary Identifiers (IMMUTABLE)
  _id: ObjectId,
  id: Number,                       // Application-level unique ID (IMMUTABLE)
  companyId: String,                // Multi-tenant isolation (IMMUTABLE)
  employeeId: Number | null,        // null for company holidays (IMMUTABLE)
  
  // Leave Details (IMMUTABLE after approval)
  startDate: Date,                 // Leave start date (IMMUTABLE)
  endDate: Date,                   // Leave end date (IMMUTABLE)
  type: String,                    // Enum: "leave" | "holiday" (IMMUTABLE)
  status: String,                  // Enum: "approved" | "pending" | "rejected"
  
  // Approval Tracking
  approvedBy: String | null,       // User ID who approved
  approvedAt: Date | null,         // Approval timestamp
  rejectedBy: String | null,      // User ID who rejected
  rejectedAt: Date | null,        // Rejection timestamp
  rejectionReason: String | null,  // Reason for rejection
  
  // Notes
  notes: String | null,
  
  // Timestamps
  createdAt: Date,                 // IMMUTABLE
  updatedAt: Date
}
```

### Index Requirements

```javascript
// Primary lookups
{ companyId: 1, employeeId: 1 }                    // Employee leaves
{ companyId: 1, startDate: 1, endDate: 1 }         // Date range queries
{ companyId: 1, type: 1 }                          // Holidays vs leaves
{ companyId: 1, status: 1 }                        // Pending approvals
```

### Schema Validations

```javascript
{
  $jsonSchema: {
    bsonType: "object",
    required: ["id", "companyId", "startDate", "endDate", "type", "status"],
    properties: {
      id: { bsonType: "int", minimum: 1 },
      companyId: { bsonType: "string", minLength: 1 },
      employeeId: { bsonType: ["int", "null"] },
      startDate: { bsonType: "date" },
      endDate: { bsonType: "date" },
      type: { enum: ["leave", "holiday"] },
      status: { enum: ["approved", "pending", "rejected"] }
    }
  }
}
```

### Immutable Fields
- `id`, `companyId`, `employeeId` (set at creation)
- `startDate`, `endDate`, `type` (leave details)
- `createdAt` (system timestamp)

### Encryption Requirements
- **None** - Leave data is not sensitive

---

## 8. General Sync Logs Collection

**Collection Name:** `sync_logs`

### Schema Definition

```javascript
{
  // Primary Identifiers (IMMUTABLE)
  _id: ObjectId,
  id: Number,                       // Application-level unique ID (IMMUTABLE)
  companyId: String | null,        // Multi-tenant isolation (null for system-wide syncs)
  
  // Sync Operation Details
  syncType: String,                // Enum: "employee_to_bitrix24" | "attendance_to_bitrix24" | "full_sync"
  status: String,                  // Enum: "success" | "failed" | "pending"
  
  // Record Counts (IMMUTABLE after completion)
  recordsProcessed: Number,        // Total records processed
  recordsCreated: Number,          // New records created
  recordsUpdated: Number,          // Existing records updated
  recordsFailed: Number,           // Records that failed
  
  // Error Tracking
  errorMessage: String | null,     // Error details
  errorDetails: Object | null,      // Structured error information
  
  // Timestamps
  createdAt: Date                 // IMMUTABLE
}
```

### Index Requirements

```javascript
// Primary lookups
{ companyId: 1, createdAt: -1 }                   // Recent syncs
{ syncType: 1, status: 1, createdAt: -1 }          // Type and status queries
```

---

## Summary: Encryption Requirements

### **MUST ENCRYPT** (MongoDB Client-Side Field Level Encryption):
1. **Biometric Devices:**
   - `adminPassword`, `passcode`, `authenticationKey`, `pushSecret`
   - `ipAddress`, `gatewayIp`, `pushDeviceId`

2. **Employees:**
   - `firstName`, `lastName`, `email`, `phone` (if required by compliance)
   - `biometricId`
   - **ALL salary fields**: `basicSalary`, `medicalAllowance`, `transportationAllowance`, `hourlyRate`, `monthlySalary`, `monthlyTaxDeduction`

3. **Payroll Records:**
   - **ALL financial fields**: `basicSalary`, `medicalAllowance`, `transportationAllowance`, `regularPay`, `overtimePay`, `grossSalary`, `taxDeduction`, `loanDeduction`, `advanceDeduction`, `netSalary`, `totalPay`

4. **Employee Loans:**
   - `totalAmount`, `monthlyDeduction`, `remainingBalance`

---

## Summary: Immutable Fields Strategy

### **Never Modified After Creation:**
- All `id` fields (application-level unique IDs)
- All `companyId` fields (multi-tenant isolation)
- All `createdAt` timestamps
- Reference fields (`employeeId`, `deviceId`, etc.)

### **Immutable After Initial Set:**
- Attendance: `clockIn`, `clockOut`, `shiftStartDatetime`, `shiftEndDatetime`, `workDate`, `source`, `deviceLogHash`
- Payroll: All calculated salary fields (create new record for corrections)
- Loans: `totalAmount`, `monthlyDeduction`, `startDate`, `expectedEndDate`
- Leaves: `startDate`, `endDate`, `type`

---

## Implementation Notes

1. **MongoDB Atlas Features to Enable:**
   - Client-Side Field Level Encryption (CSFLE)
   - Document Validation (schema validations)
   - Index Management (automatic index creation)
   - Change Streams (for real-time sync)

2. **Migration Strategy:**
   - Add encryption keys before migrating sensitive data
   - Create indexes before bulk data import
   - Validate data before enabling strict schema validation

3. **Performance Considerations:**
   - Compound indexes support common query patterns
   - Sparse indexes for optional fields (deviceLogHash, biometricId)
   - TTL indexes can be added for old sync logs if needed

4. **Compliance:**
   - All financial data encrypted at rest
   - Complete audit trails for attendance corrections
   - Immutable timestamps for legal compliance

