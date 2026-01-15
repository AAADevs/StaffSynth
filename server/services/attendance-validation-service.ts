import type { InsertAttendanceRecord, AttendanceRecord } from '@shared/schema';
import { storage } from '../storage';

/**
 * Validation logging utility
 */
function logValidation(level: 'info' | 'warn' | 'error', message: string, data?: any) {
  const timestamp = new Date().toISOString();
  const logMessage = `[VALIDATION ${timestamp}] ${message}`;
  
  if (level === 'error') {
    console.error(logMessage, data || '');
  } else if (level === 'warn') {
    console.warn(logMessage, data || '');
  } else {
    console.log(logMessage, data || '');
  }
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  validatedData?: AttendanceRecordLike;
}

export interface ValidationOptions {
  checkDuplicates?: boolean;
  checkShift?: boolean;
  checkBusinessHours?: boolean;
  allowDefaults?: boolean;
  userRole?: string;
}

type AttendanceRecordLike = Partial<InsertAttendanceRecord> & {
  attendanceStatus?: string;
  biometricStatus?: string;
  source?: string | null;
  notes?: string;
};

/**
 * Centralized validation service for attendance records
 * Ensures all records are created with proper validation rules
 */
export class AttendanceValidationService {
  /**
   * Validates a biometric attendance record
   * Requires: deviceId, deviceLogHash
   * NOTE: biometricStatus is NOT validated - ZKTeco devices do not guarantee it
   */
  async validateBiometricRecord(
    data: AttendanceRecordLike,
    options: ValidationOptions = {}
  ): Promise<ValidationResult> {
    const errors: string[] = [];
    const warnings: string[] = [];
    const validatedData: AttendanceRecordLike = { ...data };

    // Required fields for biometric records
    // biometric devices do not guarantee biometricStatus - do not validate it at ingestion time
    if (!data.deviceId) {
      errors.push('Biometric records must have deviceId');
    }

    if (!data.deviceLogHash) {
      errors.push('Biometric records must have deviceLogHash to prevent duplicates');
    }

    if (!data.employeeId) {
      errors.push('Employee ID is required');
    }

    if (!data.clockIn) {
      errors.push('Clock-in time is required');
    }

    if (!data.companyId) {
      errors.push('Company ID is required');
    }

    // Validate clock-in is a valid date
    if (data.clockIn) {
      const clockInDate = data.clockIn instanceof Date ? data.clockIn : new Date(data.clockIn);
      if (isNaN(clockInDate.getTime())) {
        errors.push('Invalid clock-in time');
      }
    }

    // Check for duplicates if enabled
    if (options.checkDuplicates && data.deviceLogHash && data.companyId) {
      const isDuplicate = await this.checkDuplicateHash(data.deviceLogHash, data.companyId);
      if (isDuplicate) {
        errors.push('Duplicate attendance record detected (deviceLogHash already exists)');
      }
    }

    // Validate attendance status if clock-out is provided
    if (data.clockOut && data.clockIn) {
      const statusResult = await this.validateAttendanceStatus(data, options);
      if (!statusResult.valid) {
        errors.push(...statusResult.errors);
      } else if (statusResult.validatedData?.attendanceStatus) {
        validatedData.attendanceStatus = statusResult.validatedData.attendanceStatus;
      }
    } else if (options.allowDefaults) {
      // For clock-in only records, default to 'present' (will be updated on clock-out)
      validatedData.attendanceStatus = validatedData.attendanceStatus || 'present';
    }

    // Validate business rules if enabled
    if (options.checkBusinessHours || options.checkShift) {
      const businessResult = await this.validateBusinessRules(data, options);
      if (!businessResult.valid) {
        warnings.push(...businessResult.errors); // Business rules are warnings, not errors
      }
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
      validatedData: errors.length === 0 ? validatedData : undefined,
    };
  }

  /**
   * Validates a manual attendance record
   * Requires: biometricStatus: 'manual', explicit attendanceStatus, user authorization
   */
  async validateManualRecord(
    data: AttendanceRecordLike,
    user: { id: string; role?: string; companyId?: string },
    options: ValidationOptions = {}
  ): Promise<ValidationResult> {
    const errors: string[] = [];
    const warnings: string[] = [];
    const validatedData: AttendanceRecordLike = { ...data };

    // Required fields for manual records
    if (!data.biometricStatus || data.biometricStatus !== 'manual') {
      errors.push('Manual records must have biometricStatus: "manual"');
    }

    if (!data.attendanceStatus) {
      errors.push('Manual records must have explicit attendanceStatus');
    }

    // Validate attendance status values using centralized constants
    const attendanceConstants = await import('../constants/attendance-constants');
    const validStatuses = [attendanceConstants.AttendanceStatus.PRESENT, attendanceConstants.AttendanceStatus.HALF_DAY, attendanceConstants.AttendanceStatus.ABSENT, attendanceConstants.AttendanceStatus.PAID_LEAVE];
    if (data.attendanceStatus && !validStatuses.includes(data.attendanceStatus as any)) {
      errors.push(`Invalid attendanceStatus: ${data.attendanceStatus}. Must be one of: ${validStatuses.join(', ')}`);
    }
    
    // CRITICAL: Ensure paid_leave and absent are only set explicitly (never auto-assigned)
    if (data.attendanceStatus && attendanceConstants.isManualOnlyStatus(data.attendanceStatus as any) && data.biometricStatus !== 'manual') {
      errors.push(`${data.attendanceStatus} status can only be set via manual entry. It cannot be auto-assigned.`);
    }

    if (!data.employeeId) {
      errors.push('Employee ID is required');
    }

    if (!data.clockIn) {
      errors.push('Clock-in time is required');
    }

    if (!data.companyId) {
      errors.push('Company ID is required');
    }

    // Authorization check - user must belong to same company
    if (user.companyId && data.companyId && user.companyId !== data.companyId) {
      errors.push('User cannot create attendance records for employees in different company');
    }

    // Check user role - only admin/super_admin/manager can create manual records
    const normalizedRole = user.role?.toLowerCase().replace(/[\s-]/g, '_');
    const allowedRoles = ['admin', 'super_admin', 'manager'];
    if (normalizedRole && !allowedRoles.includes(normalizedRole)) {
      errors.push('Only Admin, Super Admin, or Manager can create manual attendance records');
    }

    // Validate clock-in is a valid date
    if (data.clockIn) {
      const clockInDate = data.clockIn instanceof Date ? data.clockIn : new Date(data.clockIn);
      if (isNaN(clockInDate.getTime())) {
        errors.push('Invalid clock-in time');
      }
    }

    // Validate clock-out if provided
    if (data.clockOut) {
      const clockOutDate = data.clockOut instanceof Date ? data.clockOut : new Date(data.clockOut);
      if (isNaN(clockOutDate.getTime())) {
        errors.push('Invalid clock-out time');
      }

      // Validate clock-out is after clock-in
      if (data.clockIn) {
        const clockInDate = data.clockIn instanceof Date ? data.clockIn : new Date(data.clockIn);
        if (clockOutDate <= clockInDate) {
          errors.push('Clock-out time must be after clock-in time');
        }
      }
    }

    // Check for duplicates if enabled (time-based for manual records)
    if (options.checkDuplicates && data.employeeId && data.clockIn && data.companyId) {
      const isDuplicate = await this.checkDuplicateTime(data.employeeId, data.clockIn, data.companyId);
      if (isDuplicate) {
        errors.push('Duplicate attendance record detected (same employee and clock-in time within 1 minute)');
      }
    }

    // Validate attendance status against hours worked if clock-out is provided
    if (data.clockOut && data.clockIn) {
      const statusResult = await this.validateAttendanceStatus(data, options);
      if (!statusResult.valid) {
        errors.push(...statusResult.errors);
      }
    }

    // Validate business rules if enabled
    if (options.checkBusinessHours || options.checkShift) {
      const businessResult = await this.validateBusinessRules(data, options);
      if (!businessResult.valid) {
        warnings.push(...businessResult.errors);
      }
    }

    // Ensure deviceLogHash is generated for manual records (if not provided)
    if (!validatedData.deviceLogHash && data.employeeId && data.clockIn && data.companyId) {
      const dateKey = new Date(data.clockIn).toISOString().split('T')[0];
      const hashInput = `manual-${data.employeeId}-${data.companyId}-${dateKey}-${data.attendanceStatus || 'present'}-${Date.now()}-${Math.random()}`;
      const crypto = await import('crypto');
      validatedData.deviceLogHash = crypto.createHash('sha256').update(hashInput).digest('hex');
    }

    const result = {
      valid: errors.length === 0,
      errors,
      warnings,
      validatedData: errors.length === 0 ? validatedData : undefined,
    };
    
    if (!result.valid) {
      logValidation('error', `Manual record validation failed: ${errors.join('; ')}`, { data, user: { id: user.id, role: user.role } });
    } else if (warnings.length > 0) {
      logValidation('warn', `Manual record validation warnings: ${warnings.join('; ')}`, { data, user: { id: user.id, role: user.role } });
    } else {
      logValidation('info', 'Manual record validated successfully', { employeeId: data.employeeId, attendanceStatus: data.attendanceStatus, userId: user.id });
    }
    
    return result;
  }

  /**
   * Validates attendance status based on hours worked
   * Rules:
   * - half_day: 4.5-5.5 hours
   * - present: >5.5 hours
   * - absent: no clock-in/out (manual only)
   * - paid_leave: manual only
   */
  async validateAttendanceStatus(
    data: AttendanceRecordLike,
    options: ValidationOptions = {}
  ): Promise<ValidationResult> {
    const errors: string[] = [];
    const warnings: string[] = [];

    if (!data.clockIn) {
      return { valid: true, errors: [], warnings: [] };
    }

    // If no clock-out, status validation is deferred (will be set on clock-out)
    if (!data.clockOut) {
      return { valid: true, errors: [], warnings: [] };
    }

    const clockInDate = data.clockIn instanceof Date ? data.clockIn : new Date(data.clockIn);
    const clockOutDate = data.clockOut instanceof Date ? data.clockOut : new Date(data.clockOut);

    if (isNaN(clockInDate.getTime()) || isNaN(clockOutDate.getTime())) {
      errors.push('Invalid clock-in or clock-out time');
      return { valid: false, errors, warnings: [] };
    }

    const timeDiff = clockOutDate.getTime() - clockInDate.getTime();
    const hoursWorked = timeDiff / (1000 * 60 * 60);

    // Get minimum hours thresholds from company settings
    let minHoursForHalfDay = 4.0;
    let minHoursForPresent = 6.0;
    let minShiftDurationHours = 0; // Configurable minimum shift duration threshold
    
    if (data.companyId) {
      try {
        const companySettings = await storage.getCompanySettings(data.companyId);
        if (companySettings) {
          minHoursForHalfDay = companySettings.minHoursForHalfDay || 4.0;
          minHoursForPresent = companySettings.minHoursForPresent || 6.0;
          minShiftDurationHours = (companySettings as any).minShiftDurationHours || 0;
        }
      } catch (error) {
        // Use defaults if settings fetch fails
        console.warn(`[Validation] Failed to fetch company settings for ${data.companyId}, using defaults`);
      }
    }
    
    // Flag records below minimum shift duration threshold
    if (minShiftDurationHours > 0 && hoursWorked < minShiftDurationHours && hoursWorked > 0) {
      warnings.push(
        `Shift duration (${hoursWorked.toFixed(2)}h) is below minimum threshold (${minShiftDurationHours}h). ` +
        `Record flagged for review.`
      );
      logValidation('warn', `Minimum shift duration violation: ${hoursWorked.toFixed(2)}h < ${minShiftDurationHours}h`, {
        employeeId: data.employeeId,
        clockIn: data.clockIn,
        clockOut: data.clockOut,
        hoursWorked,
        threshold: minShiftDurationHours,
      });
    }

    const validatedData: AttendanceRecordLike = { ...data };
    let reclassified = false;

    // Validate status based on hours worked and thresholds
    if (data.attendanceStatus) {
      if (data.attendanceStatus === 'half_day') {
        if (hoursWorked < 4.5 || hoursWorked > 5.5) {
          errors.push(`half_day status requires 4.5-5.5 hours worked, but got ${hoursWorked.toFixed(2)} hours`);
        }
      } else if (data.attendanceStatus === 'present') {
        // Check if hours are below minimum threshold
        if (hoursWorked < minHoursForPresent) {
          if (hoursWorked >= minHoursForHalfDay) {
            // Reclassify to half_day
            validatedData.attendanceStatus = 'half_day';
            reclassified = true;
            warnings.push(
              `Hours worked (${hoursWorked.toFixed(2)}) below minimum threshold for present (${minHoursForPresent}). Reclassified to half_day.`
            );
          } else {
            // Below half_day threshold - flag warning but keep current status
            warnings.push(
              `Hours worked (${hoursWorked.toFixed(2)}) below minimum threshold for half_day (${minHoursForHalfDay}).`
            );
          }
        } else if (hoursWorked <= 5.5) {
          warnings.push(`present status typically requires >5.5 hours, but got ${hoursWorked.toFixed(2)} hours`);
        }
      } else {
        // Check if this is a manual-only status
        const attendanceConstants = await import('../constants/attendance-constants');
        if (attendanceConstants.isManualOnlyStatus(data.attendanceStatus as any)) {
          // These statuses are manual-only and don't require hours validation
          // Note: We don't check biometricStatus here - biometric devices don't guarantee it
          if (data.source === 'biometric') {
            errors.push(`${data.attendanceStatus} status cannot be set for biometric records`);
          }
        }
      }
    } else if (options.allowDefaults) {
      // Auto-determine status based on hours and thresholds (for biometric records)
      // CRITICAL: Never auto-assign paid_leave or absent - these are manual-only
      const attendanceConstants = await import('../constants/attendance-constants');
      let autoStatus: string;
      if (hoursWorked >= minHoursForPresent) {
        autoStatus = attendanceConstants.AttendanceStatus.PRESENT;
      } else if (hoursWorked >= minHoursForHalfDay) {
        autoStatus = attendanceConstants.AttendanceStatus.HALF_DAY;
      } else {
        // Below minimum - default to half_day but flag warning
        // NEVER default to absent or paid_leave - those are manual-only
        autoStatus = attendanceConstants.AttendanceStatus.HALF_DAY;
        warnings.push(
          `Hours worked (${hoursWorked.toFixed(2)}) below minimum threshold for half_day (${minHoursForHalfDay}).`
        );
      }
      
      validatedData.attendanceStatus = autoStatus;
    }

    // Add warning to notes if hours are below threshold
    if (hoursWorked < minHoursForPresent && data.attendanceStatus !== 'absent' && data.attendanceStatus !== 'paid_leave') {
      const warningNote = `Hours worked (${hoursWorked.toFixed(2)}) below minimum threshold (${minHoursForPresent})`;
      const existingNotes = validatedData.notes || '';
      validatedData.notes = existingNotes ? `${existingNotes}\n${warningNote}` : warningNote;
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
      validatedData: errors.length === 0 ? validatedData : undefined,
    };
  }

  /**
   * Validates business rules (shift, hours, etc.)
   */
  async validateBusinessRules(
    data: AttendanceRecordLike,
    options: ValidationOptions = {}
  ): Promise<ValidationResult> {
    const errors: string[] = [];
    const warnings: string[] = [];

    if (!data.employeeId || !data.companyId) {
      return { valid: true, errors: [], warnings: [] };
    }

    try {
      // Import policy resolver service
      const { policyResolverService } = await import('./policy-resolver-service');
      
      // Get employee to check shift assignment
      const employee = await storage.getEmployee(data.employeeId, data.companyId);
      if (!employee) {
        errors.push('Employee not found');
        return { valid: false, errors, warnings: [] };
      }

      // Check if clock-in date is a working day (block if day-off, unless super-admin override)
      if (data.clockIn) {
        const clockInDate = data.clockIn instanceof Date ? data.clockIn : new Date(data.clockIn);
        const isWorkingDay = await policyResolverService.isWorkingDay(data.companyId, clockInDate);
        
        if (!isWorkingDay) {
          // Check if super-admin override is allowed
          const allowOverride = options.userRole && (
            options.userRole.toLowerCase() === 'super_admin' ||
            options.userRole.toLowerCase() === 'super admin' ||
            /super.*admin/i.test(options.userRole)
          );
          
          if (!allowOverride) {
            errors.push(`Clock-in date is not a working day according to company policy. Attendance cannot be created on day-offs.`);
            return { valid: false, errors, warnings: [] };
          } else {
            warnings.push(`Clock-in date is not a working day, but allowed due to super-admin override`);
          }
        }
      }

      // Check shift if enabled and employee has a shift
      if (options.checkShift && data.clockIn) {
        let shift = null;
        
        if (employee.shiftId) {
          shift = await storage.getShift(employee.shiftId);
        }
        
        // If no shift assigned, use default shift boundaries
        if (!shift) {
          const defaultShift = await policyResolverService.getDefaultShiftBoundaries(data.companyId);
          shift = {
            startTime: defaultShift.startTime,
            endTime: defaultShift.endTime,
            clockInLateMargin: 15,
            clockOutEarlyMargin: 15,
          } as any;
        }
        
        if (shift) {
          // Check if shift crosses midnight using policy resolver
          const crossesMidnight = await policyResolverService.doesShiftCrossMidnight(shift.startTime, shift.endTime);
          
          // Parse shift times (format: "HH:MM")
          const [startHour, startMin] = shift.startTime.split(':').map(Number);
          const [endHour, endMin] = shift.endTime.split(':').map(Number);

          const clockInDate = data.clockIn instanceof Date ? data.clockIn : new Date(data.clockIn);
          const clockInHour = clockInDate.getHours();
          const clockInMin = clockInDate.getMinutes();

          // Check if clock-in is within shift hours (with margin)
          const clockInMinutes = clockInHour * 60 + clockInMin;
          const shiftStartMinutes = startHour * 60 + startMin;
          let shiftEndMinutes = endHour * 60 + endMin;
          
          // If shift crosses midnight, adjust end time
          if (crossesMidnight) {
            shiftEndMinutes += 24 * 60; // Add 24 hours
          }

          const lateMargin = shift.clockInLateMargin || 15; // Default 15 minutes

          if (clockInMinutes < shiftStartMinutes - lateMargin || (clockInMinutes > shiftEndMinutes && !crossesMidnight)) {
            warnings.push(`Clock-in time (${clockInHour}:${clockInMin.toString().padStart(2, '0')}) is outside shift hours (${shift.startTime}-${shift.endTime})`);
          }

          // Check clock-out if provided
          if (data.clockOut) {
            const clockOutDate = data.clockOut instanceof Date ? data.clockOut : new Date(data.clockOut);
            const clockOutHour = clockOutDate.getHours();
            const clockOutMin = clockOutDate.getMinutes();
            const clockOutMinutes = clockOutHour * 60 + clockOutMin;

            const earlyMargin = shift.clockOutEarlyMargin || 15; // Default 15 minutes

            if (clockOutMinutes < shiftStartMinutes || (clockOutMinutes > shiftEndMinutes + earlyMargin && !crossesMidnight)) {
              warnings.push(`Clock-out time (${clockOutHour}:${clockOutMin.toString().padStart(2, '0')}) is outside shift hours (${shift.startTime}-${shift.endTime})`);
            }
          }
        }
      }
    } catch (error: any) {
      // Business rule validation failures are warnings, not errors
      warnings.push(`Business rule validation failed: ${error.message}`);
    }

    return {
      valid: true, // Business rules are warnings, not blocking errors
      errors: [],
      warnings,
    };
  }

  /**
   * Checks for duplicate deviceLogHash (for biometric records)
   */
  /**
   * Check for duplicate deviceLogHash
   * TENANT-SAFE: Uses direct MongoDB query with companyId + deviceLogHash for efficiency
   * Relies on unique index { deviceLogHash: 1, companyId: 1 } for fast lookup
   */
  private async checkDuplicateHash(deviceLogHash: string, companyId: string): Promise<boolean> {
    try {
      // TENANT-SAFE: Use direct MongoDB query instead of loading all records
      const existing = await storage.findAttendanceByDeviceLogHash(deviceLogHash, companyId);
      return existing !== undefined;
    } catch (error) {
      // If check fails, assume no duplicate (fail open for availability)
      console.error('[VALIDATION] Error checking duplicate hash:', error);
      return false;
    }
  }

  /**
   * Reclassify attendance status based on hours worked and company thresholds
   */
  async reclassifyByHours(
    data: AttendanceRecordLike,
    companyId: string
  ): Promise<ValidationResult> {
    if (!data.clockIn || !data.clockOut) {
      return { valid: true, errors: [], warnings: [] };
    }

    const clockInDate = data.clockIn instanceof Date ? data.clockIn : new Date(data.clockIn);
    const clockOutDate = data.clockOut instanceof Date ? data.clockOut : new Date(data.clockOut);
    const timeDiff = clockOutDate.getTime() - clockInDate.getTime();
    const hoursWorked = timeDiff / (1000 * 60 * 60);

    // Get thresholds from company settings
    const companySettings = await storage.getCompanySettings(companyId);
    const minHoursForHalfDay = companySettings?.minHoursForHalfDay || 4.0;
    const minHoursForPresent = companySettings?.minHoursForPresent || 6.0;

    const validatedData: AttendanceRecordLike = { ...data };
    const warnings: string[] = [];

    // Determine appropriate status
    let newStatus: string;
    if (hoursWorked >= minHoursForPresent) {
      newStatus = 'present';
    } else if (hoursWorked >= minHoursForHalfDay) {
      newStatus = 'half_day';
    } else {
      // Below minimum - suggest half_day but flag warning
      newStatus = 'half_day';
      warnings.push(
        `Hours worked (${hoursWorked.toFixed(2)}) below minimum threshold for half_day (${minHoursForHalfDay}).`
      );
    }

    // Update status if changed
    if (data.attendanceStatus !== newStatus) {
      validatedData.attendanceStatus = newStatus;
      const reclassificationNote = `Reclassified from ${data.attendanceStatus || 'unknown'} to ${newStatus} based on hours worked (${hoursWorked.toFixed(2)}h)`;
      const existingNotes = validatedData.notes || '';
      validatedData.notes = existingNotes ? `${existingNotes}\n${reclassificationNote}` : reclassificationNote;
    }

    return {
      valid: true,
      errors: [],
      warnings,
      validatedData,
    };
  }

  /**
   * Checks for duplicate time-based records (for manual records)
   * Considers records within 1 minute as duplicates
   */
  private async checkDuplicateTime(
    employeeId: number,
    clockIn: Date | string,
    companyId: string
  ): Promise<boolean> {
    try {
      const clockInDate = clockIn instanceof Date ? clockIn : new Date(clockIn);
      const clockInMs = clockInDate.getTime();

      const allRecords = await storage.getAllAttendanceRecords(companyId);
      return allRecords.some((rec: any) => {
        if (rec.employeeId !== employeeId) return false;
        if (!rec.clockIn) return false;
        const recClockIn = new Date(rec.clockIn).getTime();
        return Math.abs(recClockIn - clockInMs) < 60000; // Within 1 minute
      });
    } catch (error) {
      // If check fails, assume no duplicate (fail open for availability)
      return false;
    }
  }

  /**
   * Checks for duplicate punches (clock-ins or clock-outs) within time window
   * Returns duplicate type: "clock_in", "clock_out", or null
   */
  async checkDuplicatePunch(
    employeeId: number,
    punchTime: Date | string,
    punchType: "clock_in" | "clock_out",
    companyId: string,
    activeSessionId?: number
  ): Promise<"clock_in" | "clock_out" | null> {
    try {
      const punchDate = punchTime instanceof Date ? punchTime : new Date(punchTime);
      const punchMs = punchDate.getTime();

      // Get duplicate window from company settings (default: 2 minutes)
      const companySettings = await storage.getCompanySettings(companyId);
      const windowMinutes = companySettings?.duplicatePunchWindowMinutes || 2;
      const windowMs = windowMinutes * 60 * 1000;

      const allRecords = await storage.getAllAttendanceRecords(companyId);
      
      for (const rec of allRecords) {
        if (rec.employeeId !== employeeId) continue;
        
        // Skip the current active session if checking clock-out
        if (activeSessionId && rec.id === activeSessionId) continue;

        if (punchType === "clock_in") {
          // Check for duplicate clock-ins
          if (rec.clockIn) {
            const recClockIn = new Date(rec.clockIn).getTime();
            const timeDiff = Math.abs(recClockIn - punchMs);
            if (timeDiff < windowMs) {
              return "clock_in";
            }
          }
        } else if (punchType === "clock_out") {
          // Check for duplicate clock-outs for the same active session
          if (rec.clockOut && rec.clockIn) {
            const recClockOut = new Date(rec.clockOut).getTime();
            const timeDiff = Math.abs(recClockOut - punchMs);
            
            // Also check if this clock-out belongs to the same active session
            // by checking if clock-in is close (within same day)
            const recClockIn = new Date(rec.clockIn).getTime();
            const isSameSession = Math.abs(recClockIn - punchMs) < 24 * 60 * 60 * 1000; // Same day
            
            if (timeDiff < windowMs && isSameSession) {
              return "clock_out";
            }
          }
        }
      }
      
      return null;
    } catch (error) {
      // If check fails, assume no duplicate (fail open for availability)
      return null;
    }
  }
}

export const attendanceValidationService = new AttendanceValidationService();

