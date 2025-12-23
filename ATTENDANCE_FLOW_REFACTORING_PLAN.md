# Attendance Flow Refactoring Plan
## MongoDB Best Practices for Biometric Attendance System

---

## Executive Summary

This document outlines a comprehensive refactoring plan to align the attendance system with MongoDB best practices, ensuring idempotency, proper data separation, transactional integrity, and optimal performance for high-write-volume scenarios.

### Key Problems Identified

1. **No Raw Punch Storage**: Device logs are immediately processed into attendance records, losing auditability
2. **Limited Idempotency**: `deviceLogHash` exists but isn't enforced at database level
3. **No Transactions**: Payroll calculations read attendance but writes aren't atomic
4. **No Daily Summaries**: Aggregation happens on-the-fly, impacting payroll performance
5. **Mixed Concerns**: Raw ingestion, processing, and business logic intertwined

---

## Current Flow Diagram (Before Refactoring)

```
┌─────────────────────────────────────────────────────────────────┐
│                      BIOMETRIC DEVICE                           │
│                     (ZKLib/ZKTeco)                              │
└──────────────────────────┬──────────────────────────────────────┘
                           │
                           │ Raw Device Logs
                           │ (timestamp, userId, verifyMode)
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│          biometric-device-service.ts                            │
│                    syncAttendanceLogs()                         │
│                                                                  │
│  1. Fetch logs from device                                      │
│  2. Convert timezone (company → UTC)                            │
│  3. Generate deviceLogHash                                      │
│  4. Match employee (biometricId)                                │
│  5. Check for duplicates (in-memory scan)                       │
│  6. Determine if clock-in or clock-out                          │
│  7. Create/Update attendance_record directly                    │
│  8. Initialize state machine                                    │
│  9. Emit events                                                 │
└──────────────────────────┬──────────────────────────────────────┘
                           │
                           │ Single Document Write
                           │ (No Transaction)
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│              attendance_records Collection                       │
│                                                                  │
│  - Raw punch + processed attendance in same doc                 │
│  - deviceLogHash (sparse unique index)                          │
│  - No raw punch history                                         │
│  - No idempotency enforcement at DB level                       │
└──────────────────────────┬──────────────────────────────────────┘
                           │
                           │ On-demand Aggregation
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│            Payroll Service (calculatePayroll)                   │
│                                                                  │
│  - Reads all attendance_records                                 │
│  - Groups by shift window                                       │
│  - Calculates hours on-the-fly                                  │
│  - Writes payroll_record (no transaction)                       │
└─────────────────────────────────────────────────────────────────┘
```

**Issues:**
- ❌ No separation of raw events from processed data
- ❌ Duplicate detection via in-memory scan (not DB-enforced)
- ❌ No idempotency guarantee at DB level
- ❌ Payroll writes aren't transactional
- ❌ No pre-aggregated daily summaries for performance
- ❌ Hard to reprocess or debug (raw data lost)

---

## Proposed Flow Diagram (After Refactoring)

```
┌─────────────────────────────────────────────────────────────────┐
│                      BIOMETRIC DEVICE                           │
│                     (ZKLib/ZKTeco)                              │
└──────────────────────────┬──────────────────────────────────────┘
                           │
                           │ Raw Device Logs
                           │ (timestamp, userId, verifyMode)
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│          raw-punch-ingestion-service.ts                         │
│                    ingestRawPunch()                             │
│                                                                  │
│  1. Normalize timestamp (company TZ → UTC)                      │
│  2. Generate punchId (deterministic hash)                       │
│  3. Store in raw_punches collection                             │
│     - Unique index on punchId (idempotency)                     │
│     - TTL index (90 days retention)                             │
│  4. Return punchId                                              │
└──────────────────────────┬──────────────────────────────────────┘
                           │
                           │ MongoDB Transaction
                           │ (Write Concern: majority)
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│              raw_punches Collection                              │
│                                                                  │
│  Document:                                                       │
│  {                                                               │
│    punchId: "sha256(deviceId_timestamp_userId_verifyMode)",     │
│    deviceId: string,                                            │
│    companyId: string,                                           │
│    biometricUserId: string,                                     │
│    punchTime: Date (UTC),                                       │
│    verifyMode: number,                                          │
│    rawData: object (original device log),                       │
│    processed: boolean,                                          │
│    processedAt: Date | null,                                    │
│    createdAt: Date                                              │
│  }                                                               │
│                                                                  │
│  Indexes:                                                        │
│  - UNIQUE: { punchId: 1 } (idempotency)                         │
│  - COMPOUND: { companyId: 1, punchTime: -1 }                    │
│  - PARTIAL: { processed: false } (unprocessed punches)          │
│  - TTL: { createdAt: 1 } (90 days)                              │
└──────────────────────────┬──────────────────────────────────────┘
                           │
                           │ Asynchronous Processing
                           │ (Background Job)
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│      attendance-processing-service.ts                            │
│                  processRawPunches()                             │
│                                                                  │
│  1. Find unprocessed punches (processed: false)                 │
│  2. Group by employee + shift window                            │
│  3. Determine clock-in vs clock-out                             │
│  4. Match to existing attendance_session                        │
│  5. Create/update attendance_session                            │
│  6. Mark punch as processed                                     │
│  7. Initialize/update state machine                             │
│                                                                  │
│  (Runs in transaction: punch + session + state)                 │
└──────────────────────────┬──────────────────────────────────────┘
                           │
                           │ MongoDB Transaction
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│          attendance_sessions Collection                          │
│                                                                  │
│  Document:                                                       │
│  {                                                               │
│    id: number,                                                  │
│    employeeId: number,                                          │
│    companyId: string,                                           │
│    shiftWindowKey: string,                                      │
│    clockIn: Date (UTC),                                         │
│    clockOut: Date (UTC) | null,                                 │
│    shiftStartDatetime: Date,                                    │
│    shiftEndDatetime: Date,                                      │
│    workDate: Date (policy-resolved),                            │
│    source: "biometric" | "manual" | "system",                   │
│    attendanceStatus: "present" | "absent" | ...,                │
│    stateMachineState: AttendanceState,                          │
│    clockInPunchId: string (ref to raw_punches),                 │
│    clockOutPunchId: string | null,                              │
│    deviceId: string,                                            │
│    createdAt: Date,                                             │
│    updatedAt: Date                                              │
│  }                                                               │
│                                                                  │
│  Indexes:                                                        │
│  - UNIQUE: { companyId: 1, employeeId: 1, shiftWindowKey: 1 }   │
│  - COMPOUND: { companyId: 1, workDate: 1, employeeId: 1 }       │
│  - PARTIAL: { clockOut: null } (active sessions)                │
└──────────────────────────┬──────────────────────────────────────┘
                           │
                           │ Daily Aggregation Job
                           │ (End of day, per company timezone)
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│    attendance-daily-summary-service.ts                           │
│              aggregateDailySummaries()                           │
│                                                                  │
│  1. For each completed session (workDate = yesterday)           │
│  2. Calculate hours (regular, overtime)                         │
│  3. Update/create daily_summary                                 │
│  4. Mark session as summarized                                  │
│                                                                  │
│  (Runs in transaction: session + summary)                       │
└──────────────────────────┬──────────────────────────────────────┘
                           │
                           │ MongoDB Transaction
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│        attendance_daily_summaries Collection                     │
│                                                                  │
│  Document:                                                       │
│  {                                                               │
│    id: number,                                                  │
│    employeeId: number,                                          │
│    companyId: string,                                           │
│    workDate: Date,                                              │
│    totalHours: number,                                          │
│    regularHours: number,                                        │
│    overtimeHours: number,                                       │
│    attendanceStatus: "present" | "absent" | ...,                │
│    sessionIds: [number],                                        │
│    calculatedAt: Date,                                          │
│    createdAt: Date,                                             │
│    updatedAt: Date                                              │
│  }                                                               │
│                                                                  │
│  Indexes:                                                        │
│  - UNIQUE: { companyId: 1, employeeId: 1, workDate: 1 }         │
│  - COMPOUND: { companyId: 1, workDate: -1 }                     │
└──────────────────────────┬──────────────────────────────────────┘
                           │
                           │ Payroll Calculation
                           │ (On-demand or scheduled)
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│         payroll-calculation-service.ts                           │
│            calculatePayrollPeriod()                              │
│                                                                  │
│  1. Read daily_summaries for period                             │
│  2. Aggregate hours by employee                                 │
│  3. Calculate salary components                                 │
│  4. Write payroll_record                                        │
│  5. Link to source summaries                                    │
│                                                                  │
│  (Runs in transaction: summaries + payroll_record)              │
└──────────────────────────┬──────────────────────────────────────┘
                           │
                           │ MongoDB Transaction
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│            payroll_records Collection                            │
│                                                                  │
│  - Links to attendance_daily_summaries via summaryIds           │
│  - Immutable after approval                                     │
│  - Encrypted financial fields                                   │
└─────────────────────────────────────────────────────────────────┘
```

**Benefits:**
- ✅ Raw punches stored separately (full auditability)
- ✅ Idempotency enforced at DB level (unique index on punchId)
- ✅ All payroll-affecting writes use transactions
- ✅ Pre-aggregated daily summaries (payroll performance)
- ✅ Separation of concerns (ingestion → processing → aggregation → payroll)
- ✅ Easy reprocessing (mark punch as unprocessed, rerun processor)

---

## Data Model Changes

### New Collections

#### 1. `raw_punches` Collection

**Purpose**: Store raw biometric device punches before processing.

```typescript
interface RawPunch {
  id: number;
  punchId: string; // Deterministic hash: sha256(deviceId_timestamp_userId_verifyMode)
  deviceId: string;
  companyId: string;
  biometricUserId: string;
  punchTime: Date; // UTC
  verifyMode: number; // 1 = fingerprint, 15 = face, etc.
  rawData: {
    // Original device log structure (preserved for debugging)
    recordTime: Date;
    deviceUserId: string;
    name?: string;
    verify?: number;
    // ... other fields from device
  };
  processed: boolean; // false = pending, true = processed
  processedAt: Date | null;
  processedBy?: string; // Job/service that processed it
  errorMessage?: string; // If processing failed
  createdAt: Date;
}

// Indexes:
// - UNIQUE: { punchId: 1 } (enforces idempotency at DB level)
// - COMPOUND: { companyId: 1, punchTime: -1 } (chronological queries)
// - PARTIAL: { processed: false } (find unprocessed punches)
// - TTL: { createdAt: 1, expireAfterSeconds: 7776000 } (90 days)
```

#### 2. `attendance_sessions` Collection (renamed from `attendancerecords`)

**Purpose**: Processed attendance sessions (one per shift window per employee).

```typescript
interface AttendanceSession {
  id: number;
  employeeId: number;
  companyId: string;
  shiftWindowKey: string; // "employeeId_workDate_shiftStart"
  clockIn: Date; // UTC
  clockOut: Date | null; // UTC
  shiftStartDatetime: Date; // Policy-resolved shift start
  shiftEndDatetime: Date; // Policy-resolved shift end
  workDate: Date; // Policy-resolved work date (not calendar date)
  source: "biometric" | "manual" | "system";
  attendanceStatus: "present" | "absent" | "half_day" | "paid_leave";
  stateMachineState: AttendanceState;
  clockInPunchId: string; // Reference to raw_punches.punchId
  clockOutPunchId: string | null;
  deviceId: string | null;
  notes?: string;
  auditMetadata?: object;
  summarized: boolean; // false = not yet aggregated into daily summary
  createdAt: Date;
  updatedAt: Date;
}

// Indexes:
// - UNIQUE: { companyId: 1, employeeId: 1, shiftWindowKey: 1 } (one session per shift window)
// - COMPOUND: { companyId: 1, workDate: 1, employeeId: 1 } (daily reports)
// - PARTIAL: { clockOut: null } (active sessions)
// - COMPOUND: { companyId: 1, summarized: false, workDate: 1 } (pending summaries)
```

#### 3. `attendance_daily_summaries` Collection (NEW)

**Purpose**: Pre-aggregated daily attendance summaries for payroll performance.

```typescript
interface AttendanceDailySummary {
  id: number;
  employeeId: number;
  companyId: string;
  workDate: Date; // Policy-resolved work date
  totalHours: number;
  regularHours: number;
  overtimeHours: number;
  attendanceStatus: "present" | "absent" | "half_day" | "paid_leave";
  sessionIds: number[]; // References to attendance_sessions.id
  calculatedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

// Indexes:
// - UNIQUE: { companyId: 1, employeeId: 1, workDate: 1 } (one summary per day per employee)
// - COMPOUND: { companyId: 1, workDate: -1 } (payroll period queries)
```

### Modified Collections

#### `payroll_records` Collection

**Add**: Link to daily summaries for auditability.

```typescript
interface PayrollRecord {
  // ... existing fields ...
  sourceSummaryIds: number[]; // References to attendance_daily_summaries.id
  // ... rest unchanged ...
}
```

---

## Files to Refactor

### New Files to Create

1. **`server/storage/raw-punches-storage.ts`**
   - CRUD operations for `raw_punches` collection
   - Idempotent insert (upsert by punchId)
   - Query unprocessed punches

2. **`server/storage/attendance-sessions-storage.ts`**
   - CRUD operations for `attendance_sessions` collection
   - Find active sessions
   - Group by shift window

3. **`server/storage/attendance-daily-summaries-storage.ts`**
   - CRUD operations for `attendance_daily_summaries` collection
   - Upsert by workDate (idempotent)
   - Query by date range for payroll

4. **`server/services/raw-punch-ingestion-service.ts`**
   - `ingestRawPunch()`: Store raw punch (idempotent)
   - Normalize timestamps
   - Generate punchId

5. **`server/services/attendance-processing-service.ts`**
   - `processRawPunches()`: Background job to process unprocessed punches
   - Group punches by employee + shift window
   - Create/update attendance sessions
   - Use MongoDB transactions

6. **`server/services/attendance-daily-summary-service.ts`**
   - `aggregateDailySummaries()`: Daily job to create summaries
   - Read completed sessions for a workDate
   - Calculate hours (regular, overtime)
   - Upsert daily summary
   - Use MongoDB transactions

7. **`server/jobs/attendance-processor-job.ts`**
   - Scheduled job (every 5 minutes) to process raw punches
   - Calls `attendance-processing-service.processRawPunches()`

8. **`server/jobs/daily-summary-job.ts`**
   - Scheduled job (daily, per company timezone) to create summaries
   - Calls `attendance-daily-summary-service.aggregateDailySummaries()`

### Files to Modify

1. **`server/storage.ts`**
   - Add Mongoose schemas for new collections
   - Add indexes (unique, compound, partial, TTL)
   - Add storage methods for new collections

2. **`server/services/biometric-device-service.ts`**
   - Refactor `syncAttendanceLogs()` to call `raw-punch-ingestion-service`
   - Remove direct attendance record creation
   - Remove duplicate detection logic (handled by DB)

3. **`server/services/payroll-service.ts`**
   - Modify `getEmployeePayrollSummary()` to read from `attendance_daily_summaries`
   - Add transaction support for `createPayrollRecord()`
   - Link payroll records to daily summaries

4. **`server/services/attendance-state-machine-service.ts`**
   - Update to work with `attendance_sessions` collection
   - Ensure state transitions use transactions

5. **`server/routes.ts`**
   - Update attendance endpoints to use new collections
   - Preserve API contracts (return same data shape)

6. **`server/services/inactivity-detection-service.ts`**
   - Update to work with `attendance_sessions`

7. **`server/services/auto-close-service.ts`**
   - Update to work with `attendance_sessions`

8. **`shared/schema.ts`**
   - Add TypeScript interfaces for new collections
   - Update `AttendanceRecord` → `AttendanceSession`

---

## Step-by-Step Refactoring Plan

### Phase 1: Schema & Storage Layer (Week 1)

**Goal**: Create new collections and storage methods without breaking existing code.

1. ✅ **Add MongoDB Schemas** (`server/storage.ts`)
   - Create `RawPunchSchema` with indexes
   - Create `AttendanceSessionSchema` (rename from AttendanceRecordSchema)
   - Create `AttendanceDailySummarySchema` with indexes
   - Add TTL indexes for raw_punches (90 days)

2. ✅ **Add TypeScript Interfaces** (`shared/schema.ts`)
   - Add `RawPunch`, `InsertRawPunch`
   - Add `AttendanceSession`, `InsertAttendanceSession`
   - Add `AttendanceDailySummary`, `InsertAttendanceDailySummary`
   - Keep `AttendanceRecord` for backward compatibility (alias to `AttendanceSession`)

3. ✅ **Create Storage Methods** (`server/storage.ts`)
   - `createRawPunch()` - Idempotent upsert by punchId
   - `getUnprocessedPunches()` - Query by processed: false
   - `markPunchProcessed()` - Update processed flag
   - `createAttendanceSession()` - With shift window unique constraint
   - `updateAttendanceSession()` - With manual entry protection
   - `getActiveAttendanceSession()` - Find by employeeId + companyId, clockOut: null
   - `createDailySummary()` - Idempotent upsert by workDate
   - `getDailySummariesByDateRange()` - For payroll calculations

4. ✅ **Run Index Creation Script**
   - Execute `server/scripts/create-mongodb-indexes.ts`
   - Verify unique indexes prevent duplicates

### Phase 2: Raw Punch Ingestion (Week 1-2)

**Goal**: Separate raw punch storage from processing.

5. ✅ **Create Raw Punch Ingestion Service** (`server/services/raw-punch-ingestion-service.ts`)
   ```typescript
   class RawPunchIngestionService {
     async ingestRawPunch(deviceLog: any, device: BiometricDevice, companyId: string): Promise<RawPunch> {
       // 1. Normalize timestamp (company TZ → UTC)
       // 2. Generate punchId (deterministic hash)
       // 3. Upsert to raw_punches (idempotent)
       // 4. Return punch (or existing if duplicate)
     }
   }
   ```

6. ✅ **Refactor Biometric Device Service** (`server/services/biometric-device-service.ts`)
   - Replace direct attendance record creation with `raw-punch-ingestion-service.ingestRawPunch()`
   - Remove duplicate detection logic (handled by DB unique index)
   - Remove in-memory scans
   - Keep employee matching logic

7. ✅ **Test Idempotency**
   - Run same device sync twice
   - Verify no duplicate punches (unique index enforced)
   - Verify no duplicate sessions created

### Phase 3: Attendance Processing Service (Week 2-3)

**Goal**: Process raw punches into attendance sessions asynchronously.

8. ✅ **Create Attendance Processing Service** (`server/services/attendance-processing-service.ts`)
   ```typescript
   class AttendanceProcessingService {
     async processRawPunches(companyId?: string, limit?: number): Promise<ProcessingResult> {
       // 1. Find unprocessed punches (processed: false)
       // 2. Group by employee + shift window
       // 3. For each group:
       //    a. Find existing session (or create new)
       //    b. Determine clock-in vs clock-out
       //    c. Update session
       //    d. Mark punches as processed
       //    e. Initialize/update state machine
       // 4. Use MongoDB transaction for atomicity
     }
   }
   ```

9. ✅ **Implement Transaction Support**
   - Use `mongoose.startSession()` for transactions
   - Wrap punch processing + session update in transaction
   - Handle transaction errors (retry logic)

10. ✅ **Create Background Job** (`server/jobs/attendance-processor-job.ts`)
    - Schedule job (every 5 minutes)
    - Call `attendance-processing-service.processRawPunches()`
    - Handle errors gracefully

11. ✅ **Test Processing**
    - Ingest raw punches
    - Run processor manually
    - Verify sessions created correctly
    - Verify punches marked as processed

### Phase 4: Daily Summary Aggregation (Week 3-4)

**Goal**: Pre-aggregate daily summaries for payroll performance.

12. ✅ **Create Daily Summary Service** (`server/services/attendance-daily-summary-service.ts`)
    ```typescript
    class AttendanceDailySummaryService {
      async aggregateDailySummaries(workDate: Date, companyId: string): Promise<SummaryResult> {
        // 1. Find all completed sessions for workDate (clockOut !== null)
        // 2. Group by employeeId
        // 3. For each employee:
        //    a. Calculate totalHours, regularHours, overtimeHours
        //    b. Determine attendanceStatus (most common in sessions)
        //    c. Upsert daily_summary (idempotent by workDate)
        //    d. Mark sessions as summarized
        // 4. Use MongoDB transaction
      }
    }
    ```

13. ✅ **Create Daily Summary Job** (`server/jobs/daily-summary-job.ts`)
    - Schedule job (daily, per company timezone at midnight)
    - Process previous day's sessions
    - Handle timezone correctly

14. ✅ **Update Payroll Service** (`server/services/payroll-service.ts`)
    - Modify `getEmployeePayrollSummary()` to read from `attendance_daily_summaries`
    - Add transaction support for `createPayrollRecord()`
    - Link payroll records to summaries via `sourceSummaryIds`

15. ✅ **Test Daily Summaries**
    - Create test sessions
    - Run summary job manually
    - Verify summaries created
    - Verify payroll calculations use summaries

### Phase 5: State Machine & Other Services (Week 4)

**Goal**: Update state machine and other services to use new collections.

16. ✅ **Update State Machine Service** (`server/services/attendance-state-machine-service.ts`)
    - Update to work with `attendance_sessions`
    - Ensure state transitions use transactions
    - Update audit logging

17. ✅ **Update Inactivity Detection Service** (`server/services/inactivity-detection-service.ts`)
    - Update to work with `attendance_sessions`
    - Query active sessions correctly

18. ✅ **Update Auto-Close Service** (`server/services/auto-close-service.ts`)
    - Update to work with `attendance_sessions`
    - Ensure transactions for session updates

### Phase 6: API Compatibility & Migration (Week 5)

**Goal**: Ensure API contracts remain unchanged, migrate existing data.

19. ✅ **Update Routes** (`server/routes.ts`)
    - Update attendance endpoints to read from `attendance_sessions`
    - Preserve response shape (backward compatibility)
    - Add new endpoints if needed (e.g., `/api/raw-punches/unprocessed`)

20. ✅ **Data Migration Script** (`server/scripts/migrate-attendance-to-sessions.ts`)
    - Read existing `attendancerecords`
    - Create corresponding `attendance_sessions`
    - Create `raw_punches` from deviceLogHash (if available)
    - Create `attendance_daily_summaries` from existing records
    - Run in transaction (per employee or per company)

21. ✅ **Backward Compatibility Layer**
    - Keep `attendancerecords` collection (read-only)
    - Add views or aliases if needed
    - Gradually deprecate old collection

22. ✅ **Integration Testing**
    - Test full flow: device sync → raw punch → processing → summary → payroll
    - Test idempotency (duplicate syncs)
    - Test transactions (rollback scenarios)
    - Test night shifts
    - Test manual entries (should bypass raw punches)

### Phase 7: Optimization & Monitoring (Week 6)

**Goal**: Optimize performance and add monitoring.

23. ✅ **Performance Optimization**
    - Add indexes for common queries
    - Optimize transaction boundaries
    - Add connection pooling for high write volume

24. ✅ **Monitoring & Logging**
    - Add metrics for punch ingestion rate
    - Add metrics for processing lag
    - Add alerts for unprocessed punch backlog
    - Log transaction durations

25. ✅ **Documentation**
    - Update API documentation
    - Add architecture diagrams
    - Add runbook for operations

---

## Transaction Strategy

### When to Use Transactions

1. **Raw Punch Ingestion** (Optional)
   - If storing multiple punches from same sync, use transaction
   - Otherwise, single document write (idempotent by unique index)

2. **Punch Processing** (Required)
   - Process punch + create/update session + mark punch processed
   - Ensures atomicity: punch not marked processed if session update fails

3. **Daily Summary Creation** (Required)
   - Update session (mark summarized) + create/update summary
   - Ensures consistency: summary and session state match

4. **Payroll Record Creation** (Required)
   - Read summaries + create payroll record + link summaries
   - Ensures payroll reflects accurate attendance data

### Transaction Isolation Levels

- **Read Concern**: `majority` (read committed data)
- **Write Concern**: `majority` (ensure durability)
- **Read Preference**: `primary` (read from primary replica)

### Error Handling

- **Retry Logic**: Exponential backoff for transient errors
- **Dead Letter Queue**: Store failed punches for manual review
- **Idempotency**: All operations must be idempotent (unique indexes)

---

## Idempotency Guarantees

### Raw Punch Ingestion
- **Mechanism**: Unique index on `punchId`
- **Behavior**: Upsert (insert if not exists, return existing if exists)
- **Result**: Same device log synced twice = same punch stored once

### Attendance Session Creation
- **Mechanism**: Unique index on `{ companyId, employeeId, shiftWindowKey }`
- **Behavior**: One session per shift window per employee
- **Result**: Multiple punches in same shift window = one session

### Daily Summary Creation
- **Mechanism**: Unique index on `{ companyId, employeeId, workDate }`
- **Behavior**: Upsert (update if exists, create if not)
- **Result**: Running summary job twice = same summary (idempotent)

### Payroll Record Creation
- **Mechanism**: Business logic (check if record exists for period)
- **Behavior**: Fail if payroll already exists for period
- **Result**: Running payroll calculation twice = one record (manual idempotency check)

---

## Night Shift Handling

### Shift Window Calculation
- **Service**: `shift-window-service.ts` (existing, keep as-is)
- **Logic**: Determines shift start/end based on clock-in time and shift policy
- **Result**: Overnight shifts (e.g., 22:00-06:00) correctly grouped

### Work Date Resolution
- **Rule**: Work date = date of shift start (not clock-in date)
- **Example**: Clock-in 2025-01-01 22:00 → Work date 2025-01-01
- **Result**: Clock-out 2025-01-02 06:00 attaches to 2025-01-01 session

### Daily Summary Aggregation
- **Rule**: Summarize by workDate (not calendar date)
- **Example**: Session with workDate 2025-01-01 → Summary for 2025-01-01
- **Result**: Overnight shifts correctly counted toward previous day

---

## Performance Considerations

### Write Volume Optimization

1. **Batch Processing**
   - Process raw punches in batches (100-1000 per batch)
   - Use bulk operations where possible

2. **Indexes**
   - Unique indexes for idempotency
   - Compound indexes for common queries
   - Partial indexes for filtered queries (processed: false)

3. **TTL Indexes**
   - Raw punches: 90 days (configurable)
   - Reduces collection size

### Read Performance

1. **Daily Summaries**
   - Pre-aggregated data for payroll
   - Avoid on-the-fly aggregation

2. **Indexes**
   - Compound indexes for date range queries
   - Covering indexes where possible

3. **Connection Pooling**
   - Reuse connections for high-volume operations

---

## Migration Strategy

### Zero-Downtime Migration

1. **Dual Write Phase** (1 week)
   - Write to both old and new collections
   - Validate data consistency

2. **Read from New** (1 week)
   - Switch reads to new collections
   - Keep old collection as backup

3. **Migrate Historical Data** (background)
   - Migrate existing records to new collections
   - Verify data integrity

4. **Stop Writing to Old** (1 week after migration complete)
   - Remove dual write
   - Archive old collection

### Rollback Plan

- Keep old collection for 30 days
- Rollback script to revert to old collection
- Test rollback procedure

---

## Validation Checklist

### Before Deployment

- [ ] All indexes created and verified
- [ ] Idempotency tested (duplicate syncs)
- [ ] Transactions tested (rollback scenarios)
- [ ] Night shifts tested (overnight attendance)
- [ ] Manual entries tested (bypass raw punches)
- [ ] Payroll calculations verified (use summaries)
- [ ] Performance tested (high write volume)
- [ ] Migration script tested (dry run)
- [ ] Rollback procedure tested
- [ ] Monitoring and alerts configured

### After Deployment

- [ ] Monitor punch ingestion rate
- [ ] Monitor processing lag
- [ ] Monitor transaction failures
- [ ] Verify payroll accuracy
- [ ] Verify no data loss
- [ ] Verify no duplicate records

---

## API Contract Preservation

### Existing Endpoints (Unchanged)

- `GET /api/attendance?employeeId=X&month=Y&year=Z`
  - Returns same data shape
  - Reads from `attendance_sessions` instead of `attendancerecords`

- `POST /api/attendance/bulk`
  - Creates/updates attendance (manual entries)
  - Writes to `attendance_sessions` directly (bypasses raw punches)

- `PUT /api/attendance/:id`
  - Updates attendance session
  - Same validation and business logic

### New Endpoints (Optional)

- `GET /api/raw-punches/unprocessed?companyId=X`
  - Admin endpoint to view unprocessed punches

- `POST /api/raw-punches/:punchId/reprocess`
  - Admin endpoint to reprocess a punch

---

## Risk Mitigation

### Data Loss Prevention

- ✅ All writes use transactions (atomicity)
- ✅ Write concern: majority (durability)
- ✅ Idempotent operations (can retry safely)
- ✅ Audit logging (state transitions)

### Performance Degradation Prevention

- ✅ Indexes on all query patterns
- ✅ Batch processing for high volume
- ✅ Background jobs (async processing)
- ✅ Daily summaries (pre-aggregation)

### Rollback Capability

- ✅ Keep old collection for 30 days
- ✅ Dual write during migration
- ✅ Rollback script ready

---

## Conclusion

This refactoring plan separates concerns, enforces idempotency at the database level, ensures transactional integrity, and optimizes performance through pre-aggregated summaries. The phased approach allows for incremental deployment with minimal risk.

**Estimated Timeline**: 6 weeks
**Risk Level**: Medium (mitigated by phased approach and rollback plan)
**Expected Benefits**:
- ✅ Guaranteed idempotency (database-enforced)
- ✅ Full auditability (raw punches preserved)
- ✅ Transactional integrity (payroll accuracy)
- ✅ Improved performance (pre-aggregated summaries)
- ✅ Easier debugging (raw data available)
- ✅ Scalability (async processing, batch operations)

