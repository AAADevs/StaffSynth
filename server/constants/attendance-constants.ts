/**
 * Centralized Attendance Constants
 * Single source of truth for attendance statuses, sources, and priorities
 */

/**
 * Valid attendance statuses
 * - present: Full day attendance (>5.5 hours typically)
 * - half_day: Partial attendance (4.5-5.5 hours typically)
 * - absent: No attendance (manual only)
 * - paid_leave: Paid leave (manual only, via leave approval)
 */
export const AttendanceStatus = {
  PRESENT: 'present',
  HALF_DAY: 'half_day',
  URGENCY: 'urgency',
  ABSENT: 'absent',
  PAID_LEAVE: 'paid_leave',
} as const;

export type AttendanceStatusType = typeof AttendanceStatus[keyof typeof AttendanceStatus];

/**
 * Valid attendance record sources
 * Priority: manual > biometric > system
 */
export const AttendanceSource = {
  MANUAL: 'manual',
  BIOMETRIC: 'biometric',
  SYSTEM: 'system',
} as const;

export type AttendanceSourceType = typeof AttendanceSource[keyof typeof AttendanceSource];

/**
 * Source priority (higher number = higher priority)
 * Manual entries have the highest priority and must never be overwritten
 */
export const SOURCE_PRIORITY: Record<AttendanceSourceType, number> = {
  [AttendanceSource.MANUAL]: 100,    // Highest priority - never overwrite
  [AttendanceSource.BIOMETRIC]: 50,   // Medium priority - can be overwritten by manual
  [AttendanceSource.SYSTEM]: 10,     // Lowest priority - can be overwritten by manual or biometric
};

/**
 * Biometric status values (legacy field, kept for backward compatibility)
 */
export const BiometricStatus = {
  SUCCESS: 'success',
  FAILED: 'failed',
  MANUAL: 'manual',
} as const;

/**
 * Check if a status is manual-only (cannot be set by biometric or system)
 */
export function isManualOnlyStatus(status: string): boolean {
  return status === AttendanceStatus.ABSENT || status === AttendanceStatus.PAID_LEAVE;
}

/**
 * Check if a record source has higher priority than another
 */
export function hasHigherPriority(source1: AttendanceSourceType, source2: AttendanceSourceType): boolean {
  return SOURCE_PRIORITY[source1] > SOURCE_PRIORITY[source2];
}

/**
 * Get the source from a record (handles both source field and biometricStatus)
 */
export function getRecordSource(record: { source?: string; biometricStatus?: string }): AttendanceSourceType {
  if (record.source) {
    return record.source as AttendanceSourceType;
  }
  // Fallback to biometricStatus for backward compatibility
  if (record.biometricStatus === BiometricStatus.MANUAL) {
    return AttendanceSource.MANUAL;
  }
  if (record.biometricStatus === BiometricStatus.SUCCESS) {
    return AttendanceSource.BIOMETRIC;
  }
  return AttendanceSource.SYSTEM;
}

/**
 * Check if a record is a manual entry (highest priority)
 */
export function isManualEntry(record: { source?: string; biometricStatus?: string }): boolean {
  return getRecordSource(record) === AttendanceSource.MANUAL;
}

