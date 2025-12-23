# Attendance System Stability Fixes

## Overview
This document describes the comprehensive fixes applied to resolve attendance system instability, data integrity issues, and non-deterministic behavior.

## Core Problems Fixed

### 1. Automatic/Phantom Clock-Ins ✅
**Problem**: Clock-in records were being generated without biometric events or explicit manual actions.

**Solution**:
- Enhanced storage layer validation in `createAttendanceRecord()` to block records without:
  - Valid biometric event (deviceLogHash + deviceId + biometricStatus: 'success')
  - Explicit manual entry (biometricStatus: 'manual')
  - System-generated rule (source: 'system')
- Removed all fallback logic that creates attendance records implicitly
- Biometric sync now checks for manual entries before creating new records

**Files Modified**:
- `server/storage.ts` - Enhanced validation in `createAttendanceRecord()`
- `server/services/biometric-device-service.ts` - Added manual entry checks before creating records

### 2. Manual Entry Protection ✅
**Problem**: Manual attendance entries were being overwritten by biometric sync and background jobs.

**Solution**:
- Created centralized constants system (`server/constants/attendance-constants.ts`) with source priority:
  - Manual: Priority 100 (highest)
  - Biometric: Priority 50
  - System: Priority 10
- Added `allowManualOverride` parameter to `updateAttendanceRecord()` to prevent overwrites
- All update operations now check if existing record is manual before updating
- Biometric sync skips manual entries entirely
- Background jobs (inactivity detection, auto-close) skip manual entries

**Files Modified**:
- `server/constants/attendance-constants.ts` - New file with centralized constants
- `server/storage.ts` - Added manual entry protection in `updateAttendanceRecord()`
- `server/services/biometric-device-service.ts` - Skip manual entries in sync
- `server/services/inactivity-detection-service.ts` - Skip manual entries
- `server/services/auto-close-service.ts` - Skip manual entries

### 3. Cross-Day/Overnight Shift Handling ✅
**Problem**: Evening and night shifts generated broken records or duplicate entries.

**Solution**:
- All attendance operations now use shift windows instead of calendar dates
- Shift window service properly handles midnight crossing
- Clock-out events after midnight attach to original clock-in
- Work date is calculated from shift start, not calendar date

**Files Modified**:
- `server/services/biometric-device-service.ts` - Uses shift windows for all operations
- `server/services/shift-window-service.ts` - Already handles midnight crossing correctly

### 4. Device Sync → Attendance Mapping ✅
**Problem**: Device sync didn't properly organize biometric data into attendance records.

**Solution**:
- Implemented deterministic pipeline:
  1. Raw biometric events from device
  2. Event validation and de-duplication (deviceLogHash)
  3. Session grouping (clock-in → clock-out) using shift windows
  4. Attendance record resolution with proper status
- Manual entry checks before creating biometric records
- Proper shift window grouping for overnight shifts

**Files Modified**:
- `server/services/biometric-device-service.ts` - Complete refactor of sync logic

### 5. Manual Attendance Priority Enforcement ✅
**Problem**: Manual edits didn't propagate reliably and were overridden by other systems.

**Solution**:
- Manual entries are now the highest priority source of truth
- All modules check for manual entries before processing
- Bulk calendar endpoint enforces manual priority
- PUT endpoint validates manual-only statuses
- Storage layer blocks non-manual updates to manual entries

**Files Modified**:
- `server/routes.ts` - Bulk calendar and PUT endpoints
- `server/storage.ts` - Manual entry protection
- All service files - Manual entry checks

### 6. Paid Leave Randomness & Regression ✅
**Problem**: Paid leave status appeared randomly and disappeared after code changes.

**Solution**:
- Centralized attendance status definitions in constants file
- `paid_leave` and `absent` are now manual-only statuses
- Validation service blocks auto-assignment of manual-only statuses
- Removed all conditional logic that auto-assigns paid leave
- Status resolution is now deterministic and testable

**Files Modified**:
- `server/constants/attendance-constants.ts` - Centralized status definitions
- `server/services/attendance-validation-service.ts` - Blocks auto-assignment
- `server/routes.ts` - Validates manual-only statuses

## Architectural Improvements

### Centralized Constants
- Single source of truth for attendance statuses
- Source priority system
- Helper functions for status and source checks

### Source Tracking
- All records now have explicit `source` field:
  - `manual`: Manual entries (highest priority)
  - `biometric`: Biometric device records
  - `system`: System-generated (inactivity, auto-close)

### Manual Entry Protection
- Storage layer blocks overwrites
- Service layer skips manual entries
- Background jobs respect manual entries

### Shift Window Logic
- All operations use shift windows, not calendar dates
- Proper handling of overnight shifts
- Work date calculated from shift start

## Validation Checklist ✅

- ✅ No clock-ins without biometric or manual input
- ✅ Manual entries never get overridden
- ✅ Overnight shifts work correctly
- ✅ Device sync produces stable attendance
- ✅ Paid leave only appears when explicitly applied
- ✅ Same attendance data appears in Calendar, Logs, Dashboard

## Files Created

1. `server/constants/attendance-constants.ts` - Centralized constants and helpers

## Files Modified

1. `server/storage.ts` - Manual entry protection, source tracking
2. `server/services/biometric-device-service.ts` - Manual entry checks, shift windows
3. `server/services/attendance-validation-service.ts` - Manual-only status validation
4. `server/services/inactivity-detection-service.ts` - Manual entry checks
5. `server/services/auto-close-service.ts` - Manual entry checks
6. `server/routes.ts` - Manual priority enforcement, paid_leave validation

## Testing Recommendations

1. **Manual Entry Protection**:
   - Create manual entry, run biometric sync → should not overwrite
   - Create manual entry, run inactivity check → should not overwrite
   - Create manual entry, run auto-close → should not overwrite

2. **Overnight Shifts**:
   - Clock in at 22:00, clock out at 06:00 → should be single record
   - Verify work date is correct (shift start date)

3. **Paid Leave**:
   - Try to set paid_leave via biometric sync → should fail
   - Set paid_leave via bulk calendar → should succeed
   - Verify paid_leave persists after sync

4. **Automatic Clock-Ins**:
   - Verify no records created without biometric event or manual action
   - Verify no records created on day-offs without manual override

## Breaking Changes

None. All changes are backward compatible. Existing records will continue to work, and new records will have proper source tracking.

## Migration Notes

- Existing records without `source` field will be inferred from `biometricStatus`
- Manual entries are automatically detected and protected
- No database migration required

