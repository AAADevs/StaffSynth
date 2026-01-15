/**
 * Absent Computation Service
 * 
 * READ-ONLY service for computing virtual absent records.
 * 
 * CRITICAL: These functions are READ-ONLY and must NEVER mutate data.
 * They are only used for:
 * - Scheduled background jobs (end of day computation)
 * - Explicit computation requests (not during GET requests)
 * 
 * For GET requests, use AttendanceDay from database instead.
 */

import { storage } from "../storage";
import { leaveService } from "./leave-service";
import { policyResolverService } from "./policy-resolver-service";
import type { Employee } from "@shared/schema";

// Guard to prevent mutation during GET requests
let allowComputation = false;

/**
 * Enable computation (for scheduled jobs only)
 * Must be called explicitly before using compute functions
 */
export function enableComputation(): void {
  allowComputation = true;
}

/**
 * Disable computation (default state)
 */
export function disableComputation(): void {
  allowComputation = false;
}

/**
 * Check if computation is allowed
 * Throws error if computation is attempted during GET requests
 */
function assertComputationAllowed(context: string): void {
  if (!allowComputation) {
    throw new Error(
      `[READ-ONLY GUARD] Computation attempted during GET request in ${context}. ` +
      `Use AttendanceDay from database instead. ` +
      `Computation is only allowed in scheduled jobs or explicit computation requests.`
    );
  }
}

export interface VirtualAbsentRecord {
  id: number; // Negative ID to indicate virtual record
  employeeId: number;
  companyId: string;
  workDate: Date;
  clockIn: null;
  clockOut: null;
  attendanceStatus: "absent";
  source: "system";
  isVirtualAbsent: true; // Clear flag indicating this is a computed record
  employee?: Employee | null;
  // Other fields can be null/undefined for virtual records
  shiftStartDatetime?: null;
  shiftEndDatetime?: null;
  biometricStatus?: null;
  deviceId?: null;
  deviceLogHash?: null;
  notes?: null;
  stateMachineState?: "ABSENT";
  isAdjusted?: false;
  overriddenByBiometric?: false;
  createdAt?: Date;
  updatedAt?: Date;
}

interface ComputeAbsentsOptions {
  companyId: string;
  employees: Employee[];
  startDate: Date;
  endDate: Date;
  excludeEmployeeIds?: Set<number>; // Employees that already have attendance records
}

/**
 * Compute virtual absent records for a date range
 * Returns records that should be considered absent based on business rules
 * 
 * READ-ONLY: Does not mutate data. Only computes virtual records.
 * Must be called with enableComputation() first (for scheduled jobs only).
 */
export async function computeAbsentRecords(
  options: ComputeAbsentsOptions
): Promise<VirtualAbsentRecord[]> {
  assertComputationAllowed('computeAbsentRecords');
  
  const { companyId, employees, startDate, endDate, excludeEmployeeIds = new Set() } = options;
  
  const absentRecords: VirtualAbsentRecord[] = [];
  const absentKeys = new Set<string>(); // Track employeeId|dateKey to prevent duplicates
  let virtualIdCounter = -1; // Negative IDs for virtual records

  // Get all attendance records for the date range to know which employees have records for which dates
  const allRecords = await storage.getAllAttendanceRecords(companyId);
  const recordsByEmployeeAndDate = new Map<string, boolean>();
  
  // Build a map of employeeId|workDate -> hasRecord
  // This ensures we don't create virtual absents for dates where employees already have attendance
  for (const record of allRecords) {
    const workDate = (record as any).workDate;
    if (!workDate) {
      // Fallback: use clockIn date if workDate is missing
      const clockIn = new Date(record.clockIn);
      const dateKey = `${record.employeeId}|${clockIn.toISOString().split('T')[0]}`;
      recordsByEmployeeAndDate.set(dateKey, true);
      continue;
    }
    
    const dateKey = `${record.employeeId}|${new Date(workDate).toISOString().split('T')[0]}`;
    recordsByEmployeeAndDate.set(dateKey, true);
  }
  
  // Also exclude employees passed in excludeEmployeeIds (they have records somewhere in the range)
  // But we still need to check per-date since an employee might have records for some dates but not others

  // Get company timezone once (used for all date normalizations)
  const companySettings = await storage.getCompanySettings(companyId);
  const companyTimezone = companySettings?.timezone || 'UTC';
  const { toZonedTime } = await import('date-fns-tz');

  // Iterate through each date in the range
  const currentDate = new Date(startDate);
  while (currentDate <= endDate) {
    const date = new Date(currentDate);
    
    // Normalize date to company timezone for accurate date comparison
    const zonedDate = toZonedTime(date, companyTimezone);
    const normalizedDate = new Date(Date.UTC(
      zonedDate.getFullYear(),
      zonedDate.getMonth(),
      zonedDate.getDate(),
      0, 0, 0, 0
    ));
    const dateIsoString = normalizedDate.toISOString().split('T')[0];
    
    // Check if date is a working day
    let isWorkingDay = false;
    try {
      isWorkingDay = await policyResolverService.isWorkingDay(companyId, date);
    } catch (error) {
      // Fail-safe: if check fails, treat as not a working day
      console.warn(`[AbsentComputation] Failed to check if ${dateIsoString} is working day:`, error);
      isWorkingDay = false;
    }

    // Check if date is a company holiday
    let isHoliday = false;
    try {
      isHoliday = await storage.isCompanyHoliday(companyId, date);
    } catch (error) {
      // Fail-safe: if check fails, treat as not a holiday
      console.warn(`[AbsentComputation] Failed to check if ${dateIsoString} is holiday:`, error);
      isHoliday = false;
    }

    // Only compute absents for working days that are not holidays
    if (isWorkingDay && !isHoliday) {
      
      // Check each employee
      for (const employee of employees) {
        // Check if employee already has a record for this specific date
        const dateKey = `${employee.id}|${dateIsoString}`;
        if (recordsByEmployeeAndDate.has(dateKey)) {
          continue; // Employee has attendance for this date, skip absent computation
        }

        // Check if employee is on leave
        let isOnLeave = false;
        try {
          isOnLeave = await leaveService.isEmployeeOnLeave(employee.id, date, companyId);
        } catch (error) {
          // Fail-safe: if check fails, treat as not on leave
          console.warn(`[AbsentComputation] Failed to check leave for employee ${employee.id} on ${date.toISOString().split('T')[0]}:`, error);
          isOnLeave = false;
        }

        // If employee is not on leave, create virtual absent record
        if (!isOnLeave) {
          // Check for duplicate (should not happen, but safety check)
          const absentKey = `${employee.id}|${dateIsoString}`;
          if (absentKeys.has(absentKey)) {
            continue; // Already created virtual absent for this employee+date
          }
          absentKeys.add(absentKey);

          // Use the already normalized date as workDate
          const workDate = normalizedDate;

          absentRecords.push({
            id: virtualIdCounter--,
            employeeId: employee.id,
            companyId: companyId,
            workDate: workDate,
            clockIn: null,
            clockOut: null,
            attendanceStatus: "absent",
            source: "system",
            isVirtualAbsent: true,
            employee: employee,
            stateMachineState: "ABSENT",
            isAdjusted: false,
            overriddenByBiometric: false,
            createdAt: date,
            updatedAt: date,
          });
        }
      }
    }

    // Move to next day
    currentDate.setDate(currentDate.getDate() + 1);
  }

  return absentRecords;
}

/**
 * Compute all attendance records (real + virtual) for a specific date
 * Returns both present and absent records for the date
 * 
 * READ-ONLY: Does not mutate data. Only computes virtual records.
 * Must be called with enableComputation() first (for scheduled jobs only).
 * 
 * For GET requests, use AttendanceDay from database instead.
 */
export interface ComputedAttendanceRecord {
  id: number;
  employeeId: number;
  companyId: string;
  workDate: Date;
  clockIn: Date | null;
  clockOut: Date | null;
  attendanceStatus: "present" | "absent" | "half_day" | "paid_leave";
  source: string;
  isVirtualAbsent?: boolean;
  employee?: Employee | null;
  biometricStatus?: string | null;
  stateMachineState?: string;
  [key: string]: any; // Allow other fields
}

export async function computeDailyAttendance(
  companyId: string,
  targetDate: Date
): Promise<ComputedAttendanceRecord[]> {
  assertComputationAllowed('computeDailyAttendance');
  // Normalize target date to company timezone
  const companySettings = await storage.getCompanySettings(companyId);
  const companyTimezone = companySettings?.timezone || 'UTC';
  const { toZonedTime } = await import('date-fns-tz');
  const zonedDate = toZonedTime(targetDate, companyTimezone);
  const normalizedDate = new Date(Date.UTC(
    zonedDate.getFullYear(),
    zonedDate.getMonth(),
    zonedDate.getDate(),
    0, 0, 0, 0
  ));
  const tomorrowDate = new Date(normalizedDate);
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);

  // Get all real attendance records for this date
  const allRecords = await storage.getAllAttendanceRecords(companyId);
  const realRecordsForDate: ComputedAttendanceRecord[] = [];
  const recordsByEmployeeAndDate = new Map<string, boolean>();

  for (const record of allRecords) {
    const workDate = (record as any).workDate;
    let recordDate: Date;
    
    if (workDate) {
      recordDate = new Date(workDate);
    } else {
      // Fallback to clockIn if workDate is missing
      recordDate = new Date(record.clockIn);
    }

    // Normalize record date for comparison
    const normalizedRecordDate = new Date(Date.UTC(
      recordDate.getFullYear(),
      recordDate.getMonth(),
      recordDate.getDate(),
      0, 0, 0, 0
    ));

    // Check if this record is for the target date
    if (normalizedRecordDate.getTime() === normalizedDate.getTime()) {
      // Filter out any records with attendanceStatus='absent' (should not exist in DB)
      if ((record as any).attendanceStatus !== 'absent') {
        // Determine actual status: present if has clockIn, absent if no clockIn/clockOut
        let status: "present" | "absent" | "half_day" | "paid_leave" = "present";
        if ((record as any).attendanceStatus === "paid_leave") {
          status = "paid_leave";
        } else if ((record as any).attendanceStatus === "half_day") {
          status = "half_day";
        } else if (record.clockIn && !record.clockOut) {
          status = "present"; // Active session
        } else if (record.clockIn && record.clockOut) {
          status = "present"; // Completed session
        }

        realRecordsForDate.push({
          ...record,
          workDate: (record as any).workDate || recordDate,
          source: (record as any).source || "biometric",
          attendanceStatus: status,
          isVirtualAbsent: false,
        } as ComputedAttendanceRecord);

        // Track that this employee has a record for this date
        const dateKey = `${record.employeeId}|${normalizedDate.toISOString().split('T')[0]}`;
        recordsByEmployeeAndDate.set(dateKey, true);
      }
    }
  }

  // Get all active employees
  const employees = await storage.getEmployees(companyId);
  const activeEmployees = employees.filter(emp => emp.status === "active");

  // Compute virtual absent records for this date
  const virtualAbsents = await computeAbsentRecords({
    companyId,
    employees: activeEmployees as any,
    startDate: normalizedDate,
    endDate: new Date(tomorrowDate.getTime() - 1), // End of target date
  });

  // Combine real records and virtual absents
  const allComputedRecords: ComputedAttendanceRecord[] = [
    ...realRecordsForDate,
    ...virtualAbsents.map(absent => ({
      ...absent,
      attendanceStatus: "absent" as const,
      isVirtualAbsent: true,
    } as ComputedAttendanceRecord)),
  ];

  return allComputedRecords;
}

/**
 * Compute absent count for today only
 * 
 * READ-ONLY: Does not mutate data.
 * Must be called with enableComputation() first (for scheduled jobs only).
 * 
 * For GET requests, use AttendanceDay from database instead.
 */
export async function computeAbsentToday(companyId: string): Promise<number> {
  assertComputationAllowed('computeAbsentToday');
  // Get today's workDate in company timezone
  // Use the same logic as getStats
  const companySettings = await storage.getCompanySettings(companyId);
  const timezone = companySettings?.timezone || 'UTC';
  const { toZonedTime } = await import('date-fns-tz');
  const now = new Date();
  const zonedNow = toZonedTime(now, timezone);
  const todayWorkDate = new Date(Date.UTC(
    zonedNow.getFullYear(),
    zonedNow.getMonth(),
    zonedNow.getDate(),
    0, 0, 0, 0
  ));
  const tomorrowWorkDate = new Date(todayWorkDate);
  tomorrowWorkDate.setDate(tomorrowWorkDate.getDate() + 1);

  // Get all active employees
  const employees = await storage.getEmployees(companyId);
  const activeEmployees = employees.filter(emp => emp.status === "active");

  // Get employees with attendance records for today
  const allRecords = await storage.getAllAttendanceRecords(companyId);
  const employeesWithRecordsToday = new Set<number>();
  for (const record of allRecords) {
    const workDate = (record as any).workDate;
    if (workDate) {
      const recordWorkDate = new Date(workDate);
      if (recordWorkDate >= todayWorkDate && recordWorkDate < tomorrowWorkDate) {
        employeesWithRecordsToday.add(record.employeeId);
      }
    }
  }

  // Compute absents for today using the same logic
  const absentRecords = await computeAbsentRecords({
    companyId,
    employees: activeEmployees as any,
    startDate: todayWorkDate,
    endDate: new Date(tomorrowWorkDate.getTime() - 1), // End of today
    excludeEmployeeIds: employeesWithRecordsToday,
  });

  return absentRecords.length;
}

