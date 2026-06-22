/**
 * Attendance module — ported from staffsynth-front/server (Mongo).
 * PostgreSQL backend owns punch processing and shift logic here.
 */

export * from "./shift-punch-classifier";
export * from "./shift-window.service";
export * from "./attendance-engine";
export * from "./punch-processor.service";
export * from "./manual-audit.service";
export * from "./manual-override.service";
export * from "./employee-lock.service";
export * from "./punch-ingestion.service";
export * from "./attendance-events.service";
export * from "./attendance-summary.service";
export * from "./attendance-report.service";
export * from "./attendance-reconciliation.service";
// attendance-scheduler is started from server.ts only — not re-exported here
// (re-exporting caused a circular import with modules/attendance/attendance.service)
