/**
 * Immutable Fields Enforcement
 * 
 * This module provides utilities to enforce immutability rules on MongoDB documents.
 * Immutable fields cannot be modified after creation or after initial set.
 */

/**
 * Fields that are IMMUTABLE (never modified after creation)
 */
export const IMMUTABLE_FIELDS = {
  attendanceRecords: [
    'id',
    'companyId',
    'employeeId',
    'createdAt'
  ],
  biometricDevices: [
    'id',
    'deviceId',
    'companyId',
    'createdAt'
  ],
  employees: [
    'id',
    'employeeId',
    'companyId',
    'createdAt'
  ],
  payrollRecords: [
    'id',
    'employeeId',
    'companyId',
    'payPeriodStart',
    'payPeriodEnd',
    'createdAt'
  ],
  employeeLoans: [
    'id',
    'employeeId',
    'companyId',
    'loanType',
    'totalAmount',
    'monthlyDeduction',
    'startDate',
    'expectedEndDate',
    'createdAt'
  ],
  leaves: [
    'id',
    'companyId',
    'employeeId',
    'startDate',
    'endDate',
    'type',
    'createdAt'
  ]
};

/**
 * Fields that are IMMUTABLE AFTER INITIAL SET (can be set once, then never changed)
 */
export const IMMUTABLE_AFTER_SET_FIELDS = {
  attendanceRecords: [
    'clockIn',
    'clockOut',
    'shiftStartDatetime',
    'shiftEndDatetime',
    'workDate',
    'source',
    'deviceLogHash',
    'deviceId'
  ],
  payrollRecords: [
    'regularHours',
    'overtimeHours',
    'totalHours',
    'basicSalary',
    'medicalAllowance',
    'transportationAllowance',
    'regularPay',
    'overtimePay',
    'grossSalary',
    'taxDeduction',
    'loanDeduction',
    'advanceDeduction',
    'netSalary',
    'totalPay',
    'calculatedAt',
    'calculatedBy'
  ]
};

/**
 * Check if a field is immutable for a given collection
 */
export function isImmutableField(collectionName: string, fieldName: string): boolean {
  const fields = IMMUTABLE_FIELDS[collectionName as keyof typeof IMMUTABLE_FIELDS];
  return fields ? fields.includes(fieldName) : false;
}

/**
 * Check if a field is immutable after initial set
 */
export function isImmutableAfterSet(collectionName: string, fieldName: string): boolean {
  const fields = IMMUTABLE_AFTER_SET_FIELDS[collectionName as keyof typeof IMMUTABLE_AFTER_SET_FIELDS];
  return fields ? fields.includes(fieldName) : false;
}

/**
 * Validate update operation - prevent modification of immutable fields
 */
export function validateImmutableFields(
  collectionName: string,
  existingDoc: any,
  updateData: any
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  
  // Check immutable fields (never modified)
  const immutableFields = IMMUTABLE_FIELDS[collectionName as keyof typeof IMMUTABLE_FIELDS] || [];
  for (const field of immutableFields) {
    if (field in updateData && existingDoc && existingDoc[field] !== undefined) {
      if (updateData[field] !== existingDoc[field]) {
        errors.push(`Field '${field}' is immutable and cannot be modified`);
      }
    }
  }
  
  // Check immutable-after-set fields (can be set once, then never changed)
  const immutableAfterSetFields = IMMUTABLE_AFTER_SET_FIELDS[collectionName as keyof typeof IMMUTABLE_AFTER_SET_FIELDS] || [];
  for (const field of immutableAfterSetFields) {
    if (field in updateData && existingDoc && existingDoc[field] !== undefined && existingDoc[field] !== null) {
      if (updateData[field] !== existingDoc[field]) {
        errors.push(`Field '${field}' is immutable after initial set and cannot be modified`);
      }
    }
  }
  
  return {
    valid: errors.length === 0,
    errors
  };
}

