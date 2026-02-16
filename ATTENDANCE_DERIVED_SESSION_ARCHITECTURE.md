# Attendance Architecture (Derived Sessions)

## Goal
`attendance_days` is the only operational attendance store.

## Runtime Principles
- `attendance_days` stores both open and closed day state.
- Open session = `clockInUTC != null` and `clockOutUTC == null` in `attendance_days`.
- `attendance_sessions` is legacy and must be archived/removed.
- `attendance_manual_audits` is append-only and write-only from runtime APIs.

## Diagram

```mermaid
flowchart TD
  A[Biometric / Manual Punch] --> B[unified-punch-ingestion]
  B --> C[withTransaction]
  C --> D[raw-log-writer]
  C --> E[attendance-writer]
  D --> F[(raw_attendance_logs)]
  E --> G[(attendance_days)]

  H[API: attendance active/recent] --> I[attendance-derived-sessions]
  I --> J[attendance-view repository]
  J --> G

  K[Manual override API] --> L[attendance-writer]
  K --> M[attendance-manual-audit-writer]
  L --> G
  M --> N[(attendance_manual_audits append-only)]

  O[Legacy migration script] --> P[(attendance_sessions)]
  O --> G
  O --> Q[(attendance_sessions_archive_*)]
```

## Refactor Scope
- Replaced persisted session reads in runtime APIs/schedulers with derived in-memory sessions from `attendance_days`.
- Added migration script to fold `attendance_sessions` into `attendance_days` and archive source collection.
- Isolated obsolete persisted-session services as legacy-only modules.
