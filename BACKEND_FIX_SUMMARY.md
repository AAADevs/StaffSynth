# Backend Attendance System Fix Summary

## Root Cause

The attendance system had multiple systemic data integrity issues:

1. **Duplicate Absent Records**: No unique constraint on `(companyId, employeeId, workDate)`, allowing multiple records for the same employee+date
2. **Biometric Punches Blocked**: Manual entries blocked biometric record creation, causing valid punches to be silently skipped
3. **Synthetic Absent Generation**: APIs were generating absent entries dynamically instead of using persisted records
4. **Missing Idempotency**: Background jobs (inactivity detection) could create duplicate absent records if run multiple times
5. **Inconsistent Date Logic**: Attendance queries used `clockIn` date instead of canonical `workDate` field

## Fix Approach

### 1. Schema Changes

**Added Fields:**
- `overriddenByBiometric` (boolean): Flag to track when manual record is overridden by biometric data

**Added Unique Index:**
- `{ companyId: 1, employeeId: 1, workDate: 1 }` - **UNIQUE**
- Enforces one attendance record per employee per workDate
- Prevents duplicate absents across pages

**Schema Updates:**
- `workDate` is now required (enforced at application level, nullable in schema for backward compatibility)
- `workDate` is normalized to UTC start-of-day for consistent storage

### 2. Storage Layer Fixes

**New Method:**
- `findAttendanceByWorkDate(employeeId, companyId, workDate)` - Tenant-safe lookup by workDate

**createAttendanceRecord Changes:**
- Always derives and normalizes `workDate` from `clockIn` using company timezone
- Checks for existing record by workDate before creation (defensive check before unique index)
- Normalizes workDate to UTC start-of-day for consistent comparison

**updateAttendanceRecord Changes:**
- Already properly protects manual entries (no changes needed)
- Tenant-safe via `companyId` parameter

### 3. Biometric Service Fixes

**Key Change: Manual Records Don't Block Biometric**
- **OLD**: Checked for manual records in shift window and skipped biometric creation
- **NEW**: Checks for existing record by `workDate` (not shift window)
  - If manual record exists: DELETE it and create biometric record
  - This ensures biometric punches are NEVER silently skipped
  - Unique index prevents duplicate records

**Why Delete Instead of Update:**
- `source` and `clockIn` are immutable fields (set once, never changed)
- Cannot "convert" manual record to biometric via update
- Deletion + creation preserves data integrity and allows biometric data

### 4. Inactivity Detection Fixes

**Idempotency:**
- **OLD**: Checked by filtering records by `clockIn` date using `isSameDay()`
- **NEW**: Uses `findAttendanceByWorkDate()` to check if record exists
- Handles E11000 (duplicate key) errors gracefully
- Prevents duplicate absent records if job runs multiple times

**workDate Usage:**
- Derives `workDate` for nextWorkingDay using company timezone
- Checks for existing record by workDate (not clockIn date)
- Ensures consistent date comparison across timezones

### 5. Attendance Fetch APIs

**Already Fixed (from previous work):**
- `GET /api/attendance` returns ONLY persisted records
- No synthetic absent generation
- Pagination based on real records only

### 6. Auto-Close Service

**Already Correct:**
- Only closes biometric sessions (skips manual entries)
- Does not affect absent records
- No changes needed

## New Data Invariants

1. **One Record Per workDate**: Unique index `{ companyId, employeeId, workDate }` enforces one attendance record per employee per workDate

2. **workDate is Canonical**: All date comparisons use `workDate`, not `clockIn`. `workDate` is derived from `clockIn` using company timezone and normalized to UTC start-of-day

3. **Biometric Never Blocked**: If manual record exists for workDate, it is deleted to allow biometric record creation. Biometric punches are NEVER silently skipped

4. **Idempotent Background Jobs**: All background jobs (inactivity detection, auto-close) check for existing records before creating/updating

5. **Source of Truth**: Attendance APIs return ONLY persisted records. No dynamic generation of absent entries

6. **Tenant Safety**: All operations require `companyId` for strict tenant isolation

## Migration Notes

**Existing Data:**
- Unique index will be created on existing data (MongoDB will error if duplicates exist)
- If duplicates exist, they must be cleaned up before index creation:
  ```javascript
  // Find duplicates
  db.attendancerecords.aggregate([
    { $group: { _id: { companyId: "$companyId", employeeId: "$employeeId", workDate: "$workDate" }, count: { $sum: 1 }, ids: { $push: "$id" } } },
    { $match: { count: { $gt: 1 } } }
  ])
  ```

**Index Creation:**
- Run MongoDB index creation script to add unique index
- Index creation may take time on large collections

**workDate Backfill:**
- Existing records without `workDate` should be backfilled using `backfillWorkDate()` method
- This ensures all records have canonical workDate for proper queries

## Testing Checklist

- [ ] Biometric punch creates record even if manual entry exists for same workDate
- [ ] Deleting attendance record does NOT break future punches
- [ ] Inactivity detection creates absent record only if none exists for workDate
- [ ] Running inactivity detection twice does NOT create duplicate absents
- [ ] Attendance pages show unique rows, no duplication
- [ ] Pagination shows correct record counts
- [ ] Dashboard, stats, heatmap all match attendance table
- [ ] Manual clock-in/out always visible
- [ ] Absents appear ONLY when inactivity job runs (not dynamically generated)

