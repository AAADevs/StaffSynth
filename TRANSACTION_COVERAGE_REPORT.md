# Transaction Coverage Report

## Scope
Write entrypoint call-chain analysis and transaction enforcement for:
- API handlers
- Cron jobs
- Sync engines
- Manual overrides

## Standards Enforced
- Single transaction helper: `withTransaction()` in [server/lib/with-transaction.ts](server/lib/with-transaction.ts)
- Writers require explicit `ClientSession` and throw if missing:
  - [server/services/attendance-writer.ts](server/services/attendance-writer.ts)
  - [server/services/raw-log-writer.ts](server/services/raw-log-writer.ts)
- Nested `startSession`/`startTransaction` blocks removed from covered entrypoints.

## Coverage Matrix

| Category | Entrypoint | Call Chain | Transaction Owner | Coverage |
|---|---|---|---|---|
| API handler | `applyManualAttendanceOverride` | `routes` -> `applyManualAttendanceOverride` -> `withTransaction` -> `upsertAttendanceDay` | Entrypoint helper | ✅ Direct |
| API handler | Biometric ingest routes | `routes` -> `ingestPunchBatch` -> `ingestPunch` -> `withTransaction` -> `upsertAttendanceDay`/raw log writes | `ingestPunch` | ✅ Inherited |
| Cron job | `processAutoAbsent` | `processAutoAbsent` -> `withTransaction` -> `persistComputedAttendance` | Per-employee write | ✅ Direct |
| Cron job | `closeExpiredOpenSessions` | `closeExpiredOpenSessions` -> `withTransaction` -> `persistComputedAttendance` | Per-session write | ✅ Direct |
| Sync engine | `syncBiometricPunches` | `syncBiometricPunches` -> `ingestPunchBatch` -> `ingestPunch` -> `withTransaction` | `ingestPunch` | ✅ Inherited |
| Sync engine | `reprocessUnprocessedPunches` | `reprocessRawLogs` -> `ingestPunchBatch` -> `ingestPunch` -> `withTransaction` | `ingestPunch` | ✅ Inherited |
| Manual override | `manualAttendanceOverride` | `manualAttendanceOverride` -> `withTransaction` -> `persistComputedAttendance` | Entrypoint helper | ✅ Direct |
| Manual override | `unlockAttendanceDay` | `unlockAttendanceDay` -> `withTransaction` -> `persistComputedAttendance` | Entrypoint helper | ✅ Direct |
| Manual override | `addManualPunch` | `addManualPunch` -> `ingestPunch` -> `withTransaction` | `ingestPunch` | ✅ Inherited |

## Nested Transaction Removals
- Removed duplicate transaction/write block in `applyManualAttendanceOverride` (single write path retained).
- Replaced manual session lifecycle in:
  - [server/services/unified-punch-ingestion.ts](server/services/unified-punch-ingestion.ts)
  - [server/services/manual-override-handler.ts](server/services/manual-override-handler.ts)
  - [server/services/auto-absent-cron.ts](server/services/auto-absent-cron.ts)

## Verification
- Type check: `npm run check` ✅

## Residual Notes
- Sync entrypoints do not open their own DB transaction; they delegate to `ingestPunch`, which now owns transaction boundaries via `withTransaction()`.
- Writer-level guardrails prevent accidental non-transactional writes by throwing immediately when `session` is missing.
