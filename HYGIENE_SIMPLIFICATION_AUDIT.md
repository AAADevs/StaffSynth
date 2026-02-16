# Hygiene & Simplification Audit (2026-02-16)

## Dependency Graph
- Source: `scripts/dependency-audit.js`
- Output: `AUDIT_DEP_GRAPH.json`
- Post-cleanup summary:
  - Nodes: **217**
  - Edges: **761**
  - Zero-incoming nodes: **1** (`server/services/timezone-service.ts`, non-attendance)
  - Wrapper candidates: **1** (`client/src/hooks/usePermissions.ts`)

## Duplicate / Legacy / Dead Complexity Findings
### Legacy or duplicate attendance layers removed
- Removed dead legacy attendance services that were no longer referenced:
  - `server/services/absent-computation-service.ts`
  - `server/services/attendance-daily-evaluator.ts`
  - `server/services/attendance-state-service.ts`
  - `server/services/attendance-status-derivation.ts`
  - `server/services/auto-absent-detection.ts`
  - `server/services/shift-policy.ts`
  - `server/services/attendance-engine-index.ts`
  - `server/services/biometric-sync-engine.ts`
  - `server/services/attendance-computation-engine.ts`
  - `server/services/manual-override-handler.ts`
  - `server/services/attendance-session-engine.ts`
  - `server/services/attendance-session-writer.ts`
  - `server/services/attendance-statistics-service.ts`

### Unused wrappers / helper layers simplified
- Removed unused writer API:
  - Deleted `upsertRawLog` from `server/services/raw-log-writer.ts`
  - Removed its unused import in `server/services/unified-punch-ingestion.ts`
- Collapsed wrapper-on-wrapper:
  - Inlined `useUnreadNotificationCount` into `client/src/components/notification-bell.tsx`
  - Deleted `client/src/hooks/useUnreadNotificationCount.ts`

### Unused UI / component surface removed
- Removed dead components:
  - `client/src/components/DashboardMedia.tsx`
  - `client/src/components/attendance/AttendanceTableV2.tsx`
  - `client/src/components/device-diagnostics.tsx`
  - `client/src/components/manual-attendance-form.tsx`
  - `client/src/components/manual-device-user.tsx`
  - `client/src/components/theme-toggle.tsx`
- Removed dead UI primitives:
  - `client/src/components/ui/accordion.tsx`
  - `client/src/components/ui/aspect-ratio.tsx`
  - `client/src/components/ui/breadcrumb.tsx`
  - `client/src/components/ui/carousel.tsx`
  - `client/src/components/ui/chart.tsx`
  - `client/src/components/ui/collapsible.tsx`
  - `client/src/components/ui/command.tsx`
  - `client/src/components/ui/context-menu.tsx`
  - `client/src/components/ui/drawer.tsx`
  - `client/src/components/ui/dropdown-menu.tsx`
  - `client/src/components/ui/hover-card.tsx`
  - `client/src/components/ui/input-otp.tsx`
  - `client/src/components/ui/liquid-button.tsx`
  - `client/src/components/ui/menubar.tsx`
  - `client/src/components/ui/navigation-menu.tsx`
  - `client/src/components/ui/pagination.tsx`
  - `client/src/components/ui/radio-group.tsx`
  - `client/src/components/ui/resizable.tsx`
  - `client/src/components/ui/sidebar.tsx`
  - `client/src/components/ui/toggle-group.tsx`
  - `client/src/components/ui/toggle.tsx`
- Removed dead utility hooks/libs:
  - `client/src/hooks/use-mobile.tsx`
  - `client/src/lib/authUtils.ts`

### Unused server plumbing removed
- `server/middleware/company-isolation.ts`
- `server/migrations/backfill-work-date.ts`

## Files to Delete (Executed)
All files listed above were deleted in this refactor.

## Files to Merge
### Executed
- `client/src/hooks/useUnreadNotificationCount.ts` -> merged into `client/src/components/notification-bell.tsx`.

### Remaining candidate (not merged yet)
- `client/src/hooks/usePermissions.ts` -> single consumer in `client/src/components/payroll-breakdown-drawer.tsx`.
  - Keep as reusable boundary for now, or inline if you want stricter flattening.

## Simplified Flow Diagram
```mermaid
flowchart LR
  A[Client UI] --> B[apiRequest / React Query]
  B --> C[Express routes]
  C --> D[Service layer]
  D --> E[Writer/Repository boundary]
  E --> F[(MongoDB attendance_days)]
  D --> G[(raw_attendance_logs)]

  subgraph Attendance Runtime
    H[unified-punch-ingestion] --> I[attendance-punch-processor]
    I --> J[attendance-writer]
    H --> K[raw-log-writer]
    C --> L[attendance-view repository]
  end
```

## Attendance Pipeline Canonicalization (Before -> After)

### Before (duplicated/shadowed)
- Pipeline A (canonical): `unified-punch-ingestion` -> `attendance-punch-processor` -> `attendance-writer` / `raw-log-writer` -> `attendance_days`
- Pipeline B (shadow): `biometric-sync-engine` / `attendance-computation-engine` stack
- Pipeline C (shadow): `attendance-session-engine` / `attendance-session-writer` persisted-session path
- Pipeline D (shadow): `manual-override-handler` legacy branch
- Extra dead analytics surface: `attendance-statistics-service`

### After (canonical-only)
- **Raw**: device/API punches enter via ingestion routes into `unified-punch-ingestion`
- **Normalize**: timestamp/user normalization + shift-window resolution + punch pairing via `attendance-punch-processor`
- **Persist**: transactional writes to `raw_attendance_logs` (`raw-log-writer`) and `attendance_days` (`attendance-writer`)
- **Read**: `attendance-view` repository + derived open sessions from `attendance_days`
- **Manual override**: direct route-path canonical write/audit path (legacy override service removed)

### Canonical Architecture (Final)
```mermaid
flowchart LR
  R[Raw Punch Sources] --> I[unified-punch-ingestion]
  I --> N[Normalize + Pairing]
  N --> P1[raw-log-writer -> raw_attendance_logs]
  N --> P2[attendance-writer -> attendance_days]
  P2 --> Q[attendance-view repository]
  P2 --> D[derived open sessions]
  Q --> U[Attendance APIs / Dashboard]
  D --> U
```

## Validation
- Type-check passed after cleanup:
  - `npm run check`
