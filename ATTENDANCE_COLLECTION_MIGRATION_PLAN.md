# Attendance Collection Migration Plan

## Detected Attendance Collections (Codebase Inventory)

Canonical collections:
- `attendance_days`
- `attendance_sessions`
- `raw_attendance_logs`
- `biometric_logs`
- `attendance_employee_locks`
- `attendance_alerts`
- `attendance_manual_audits`

Legacy collections to eliminate:
- `attendance_days_v2`
- `attendance_sessions_v2`
- `raw_punches`

## Implemented Changes

1. Added migration script:
   - `server/scripts/attendance/migrate-attendance-days-v2.ts`
   - Behavior:
     - If `attendance_days_v2` does not exist, exits safely.
     - Archives all source docs to `attendance_days_v2_history`.
     - Deduplicates by `(companyId, employeeId, workDate)` (latest record wins).
     - Upserts into `attendance_days`.
     - Optional source drop via `--drop-source`.

2. Added npm command:
   - `npm run attendance:migrate:days-v2`

3. Removed runtime legacy references:
   - `server/services/attendance-reconciliation.ts` now uses canonical collections.
   - `server/services/unified-punch-ingestion.ts` stale `attendance_days_v2` comment removed.

4. Added startup assertion:
   - `server/services/system-invariants.ts`
   - Startup validation now fails if legacy collections exist (`attendance_days_v2`, `attendance_sessions_v2`, `raw_punches`).
   - Warns on unknown `attendance_*` collections (excluding `_history` suffix).

## Execution Runbook

1. Dry run migration:
   - `npm run attendance:migrate:days-v2 -- --dry-run`

2. Execute migration:
   - `npm run attendance:migrate:days-v2`

3. Optional cleanup after verification:
   - `npm run attendance:migrate:days-v2 -- --drop-source`

4. Restart service (startup validation will block if legacy collections still exist).

## Verification Checklist

- `attendance_days_v2_history` contains archived source docs.
- `attendance_days` contains merged records for all source keys.
- No collections remain from: `attendance_days_v2`, `attendance_sessions_v2`, `raw_punches`.
- `npm run check` passes.
- Reconciliation and attendance APIs behave normally after restart.

## Rollback Notes

- Migration preserves source history in `attendance_days_v2_history`.
- If needed, records can be restored from history back into `attendance_days` using key-based replay.
