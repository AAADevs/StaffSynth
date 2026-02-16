# Attendance Sessions Removal Report

## Summary
`attendance_days` is now the operational attendance store. Runtime session views are derived in-memory from `attendance_days` and no longer depend on persisted `attendance_sessions`.

## Migration Delivered
- Script: `server/scripts/attendance/migrate-attendance-sessions-to-days.ts`
- npm command: `npm run attendance:migrate:sessions-to-days`
- Behavior:
  - Migrates session clock-in state into `attendance_days` where needed.
  - Archives source collection by renaming to `attendance_sessions_archive_<timestamp>`.
  - Supports `--dry-run` and `--keep-source`.

## Runtime Refactors
- Added derived-session service:
  - `server/services/attendance-derived-sessions.ts`
- Replaced persisted session reads in APIs:
  - `server/routes.ts` (`/api/attendance/active`, `/api/attendance/recent`)
- Replaced persisted session reads in scheduler:
  - `server/services/notifications/scheduler.ts`
- Reconciliation no longer depends on `attendance_sessions` collection:
  - `server/services/attendance-reconciliation.ts`
- Rebuild flow no longer clears `attendance_sessions`:
  - `server/services/unified-punch-ingestion.ts`

## Manual Audit Safety
- Added append-only writer:
  - `server/services/attendance-manual-audit-writer.ts`
- Manual attendance API now appends via writer only:
  - `server/routes.ts`
- No API read paths were added for `attendance_manual_audits`.

## Obsolete Session Components (Isolated)
- Marked as legacy-only (retained for compatibility/testing):
  - `server/services/attendance-session-engine.ts`
  - `server/services/attendance-session-writer.ts`

## Files Refactored
- `server/routes.ts`
- `server/services/notifications/scheduler.ts`
- `server/services/attendance-reconciliation.ts`
- `server/services/unified-punch-ingestion.ts`
- `server/services/system-invariants.ts`
- `server/services/attendance-session-engine.ts` (legacy isolation note)
- `server/services/attendance-session-writer.ts` (legacy isolation note)
- `package.json`

## Files Added
- `server/services/attendance-derived-sessions.ts`
- `server/services/attendance-manual-audit-writer.ts`
- `server/scripts/attendance/migrate-attendance-sessions-to-days.ts`
- `ATTENDANCE_DERIVED_SESSION_ARCHITECTURE.md`

## Files Removed
- None
