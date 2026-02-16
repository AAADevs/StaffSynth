# Ingestion & Rebuild Lock Audit Report

## Objectives
- Ensure every ingestion/rebuild path acquires per-employee lock.
- Centralize lock acquisition inside canonical ingest function.
- Remove scattered/bypass processing paths.
- Ensure idempotency is based on `raw_attendance_logs` unique key.
- Add retry/backoff.

## Canonical Lock Owner
- Canonical ingest function: [server/services/unified-punch-ingestion.ts](server/services/unified-punch-ingestion.ts)
- Per-employee lock acquisition now happens inside `ingestPunch()`:
  - `acquireEmployeeProcessingLock(companyId, employeeId)`
  - `releaseEmployeeLock(...)` in `finally`

## Idempotency Enforcement
- Unique-key filter centralized via `rawLogUniqueFilter(input)` in [server/services/unified-punch-ingestion.ts](server/services/unified-punch-ingestion.ts).
- Filter fields match `raw_attendance_logs` unique key:
  - `companyId`, `deviceId`, `deviceUserId`, `punchTimeUTC`

## Retry/Backoff Added
- Lock acquisition retry/backoff in canonical path:
  - exponential backoff + jitter in `acquireEmployeeProcessingLock(...)`
- Ingestion retry/backoff for transient failures:
  - `ingestWithRetry(...)`
  - used by `ingestPunchBatch(...)`

## Bypass Removal / Refactors
- Rebuild replay now goes through canonical ingestion:
  - [server/services/attendance-punch-processor.ts](server/services/attendance-punch-processor.ts)
  - `rebuildAttendanceFromLogs(...)` now calls `ingestPunchBatch(...)` (no direct `processEmployeePunch` replay)
- Re-evaluation path now replays through canonical ingestion:
  - [server/index.ts](server/index.ts)
  - replaced direct `processEmployeePunch(...)` with `ingestPunch(...)` after resetting raw log state
- Removed unused legacy sync write path from [server/services/unified-punch-ingestion.ts](server/services/unified-punch-ingestion.ts) that could bypass canonical ingest semantics.

## Lock Coverage Matrix
| Path | Entry | Canonical lock path | Covered |
|---|---|---|---|
| Device pull sync | `biometric-device-service -> ingestPunchBatch` | `ingestPunch -> acquireEmployeeProcessingLock` | ✅ |
| API ingest endpoints | `routes -> ingestPunchBatch` | `ingestPunch -> acquireEmployeeProcessingLock` | ✅ |
| Biometric sync engine | `syncBiometricPunches -> ingestPunchBatch` | `ingestPunch -> acquireEmployeeProcessingLock` | ✅ |
| Raw reprocess | `reprocessRawLogs -> ingestPunchBatch` | `ingestPunch -> acquireEmployeeProcessingLock` | ✅ |
| Last-N-days reprocess | `reprocessLastNDays -> ingestPunchBatch` | `ingestPunch -> acquireEmployeeProcessingLock` | ✅ |
| Raw-log rebuild | `rebuildAttendanceFromRawLogs -> ingestPunchBatch` | `ingestPunch -> acquireEmployeeProcessingLock` | ✅ |
| Biometric-log rebuild | `rebuildAttendanceFromLogs -> ingestPunchBatch` | `ingestPunch -> acquireEmployeeProcessingLock` | ✅ |
| Re-evaluation replay | `index re-eval -> ingestPunch` | `ingestPunch -> acquireEmployeeProcessingLock` | ✅ |
| Manual punch add | `manual-override-handler -> ingestPunch` | `ingestPunch -> acquireEmployeeProcessingLock` | ✅ |

## Verification Evidence
- Direct `processEmployeePunch(...)` usage is now limited to:
  - canonical ingest internals and function definition; no external ingestion/rebuild bypass.
- `acquireEmployeeLock(...)`/`releaseEmployeeLock(...)` usage appears in canonical ingest path only.
- Type check passes: `npm run check`.
