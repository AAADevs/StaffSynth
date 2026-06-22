/**
 * Centralized attendance constants (ported from Mongo frontend server).
 */

export const AttendanceStatus = {
  PRESENT: "present",
  HALF_DAY: "half_day",
  URGENCY: "urgency",
  ABSENT: "absent",
  PAID_LEAVE: "paid_leave",
} as const;

export type AttendanceStatusType =
  (typeof AttendanceStatus)[keyof typeof AttendanceStatus];

export const AttendanceSource = {
  MANUAL: "manual",
  BIOMETRIC: "biometric",
  SYSTEM: "system",
} as const;

export type AttendanceSourceType =
  (typeof AttendanceSource)[keyof typeof AttendanceSource];

export const SOURCE_PRIORITY: Record<AttendanceSourceType, number> = {
  [AttendanceSource.MANUAL]: 100,
  [AttendanceSource.BIOMETRIC]: 50,
  [AttendanceSource.SYSTEM]: 10,
};

export const BiometricStatus = {
  SUCCESS: "success",
  FAILED: "failed",
  MANUAL: "manual",
} as const;

export function isManualOnlyStatus(status: string): boolean {
  return (
    status === AttendanceStatus.ABSENT ||
    status === AttendanceStatus.PAID_LEAVE
  );
}

export function hasHigherPriority(
  source1: AttendanceSourceType,
  source2: AttendanceSourceType,
): boolean {
  return SOURCE_PRIORITY[source1] > SOURCE_PRIORITY[source2];
}

export function getRecordSource(record: {
  source?: string;
  biometricStatus?: string;
}): AttendanceSourceType {
  if (record.source) {
    return record.source as AttendanceSourceType;
  }
  if (record.biometricStatus === BiometricStatus.MANUAL) {
    return AttendanceSource.MANUAL;
  }
  if (record.biometricStatus === BiometricStatus.SUCCESS) {
    return AttendanceSource.BIOMETRIC;
  }
  return AttendanceSource.SYSTEM;
}

export function isManualEntry(record: {
  source?: string;
  biometricStatus?: string;
}): boolean {
  return getRecordSource(record) === AttendanceSource.MANUAL;
}
