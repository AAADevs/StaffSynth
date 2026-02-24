/**
 * Policy Resolver Service
 * Centralized service for all policy queries
 * All attendance logic must use this service
 */

import { storage } from '../storage';
import { policyCacheService, type CompanyPolicy } from './policy-cache-service';
import { fromZonedTime, toZonedTime } from 'date-fns-tz';

interface DefaultShiftBoundaries {
  startTime: string;
  endTime: string;
}

class PolicyResolverService {
  /**
   * Get working days policy for a company (with caching)
   */
  private async getPolicy(companyId: string): Promise<CompanyPolicy> {
    // Check cache first
    const cached = policyCacheService.getPolicy(companyId);
    if (cached) {
      return cached;
    }

    // Fetch from database
    const settings = await storage.getCompanySettings(companyId);
    
    if (!settings) {
      // Return defaults if no settings found
      return this.getDefaultPolicy(companyId);
    }

    // Convert database format to policy format
    // Handle both nested workingDays object (MongoDB) and flat fields (PostgreSQL)
    let workingDays: CompanyPolicy['workingDays'];
    
    if ((settings as any).workingDays && typeof (settings as any).workingDays === 'object' && !Array.isArray((settings as any).workingDays)) {
      // Nested object format (MongoDB)
      workingDays = {
        monday: (settings as any).workingDays.monday ?? true,
        tuesday: (settings as any).workingDays.tuesday ?? true,
        wednesday: (settings as any).workingDays.wednesday ?? true,
        thursday: (settings as any).workingDays.thursday ?? true,
        friday: (settings as any).workingDays.friday ?? true,
        saturday: (settings as any).workingDays.saturday ?? false,
        sunday: (settings as any).workingDays.sunday ?? false,
      };
    } else {
      // Flat fields format (PostgreSQL schema) or defaults
      workingDays = {
        monday: (settings as any).workingDaysMonday ?? true,
        tuesday: (settings as any).workingDaysTuesday ?? true,
        wednesday: (settings as any).workingDaysWednesday ?? true,
        thursday: (settings as any).workingDaysThursday ?? true,
        friday: (settings as any).workingDaysFriday ?? true,
        saturday: (settings as any).workingDaysSaturday ?? false,
        sunday: (settings as any).workingDaysSunday ?? false,
      };
    }
    
    const policy: CompanyPolicy = {
      workingDays,
      defaultShiftStartTime: (settings as any).defaultShiftStartTime || '09:00',
      defaultShiftEndTime: (settings as any).defaultShiftEndTime || '17:00',
      companyId: companyId,
    };

    // Cache the policy
    policyCacheService.setPolicy(companyId, policy);

    return policy;
  }

  /**
   * Get default policy (Monday-Friday working, 09:00-17:00)
   */
  private getDefaultPolicy(companyId: string): CompanyPolicy {
    return {
      workingDays: {
        monday: true,
        tuesday: true,
        wednesday: true,
        thursday: true,
        friday: true,
        saturday: false,
        sunday: false,
      },
      defaultShiftStartTime: '09:00',
      defaultShiftEndTime: '17:00',
      companyId: companyId,
    };
  }

  /**
   * Check if a date is a working day for the company
   */
  async isWorkingDay(companyId: string, date: Date): Promise<boolean> {
    const policy = await this.getPolicy(companyId);
    
    // Get company timezone
    const settings = await storage.getCompanySettings(companyId);
    const timezone = settings?.timezone || 'UTC';
    
    // Convert date to company timezone
    const zonedDate = toZonedTime(date, timezone);
    const dayOfWeek = zonedDate.getDay(); // 0 = Sunday, 1 = Monday, ..., 6 = Saturday
    
    // Map day of week to policy key
    const dayMap: { [key: number]: keyof CompanyPolicy['workingDays'] } = {
      0: 'sunday',
      1: 'monday',
      2: 'tuesday',
      3: 'wednesday',
      4: 'thursday',
      5: 'friday',
      6: 'saturday',
    };

    const dayKey = dayMap[dayOfWeek];
    return policy.workingDays[dayKey] ?? false;
  }

  /**
   * Check if a date is a day-off for the company
   */
  async isDayOff(companyId: string, date: Date): Promise<boolean> {
    return !(await this.isWorkingDay(companyId, date));
  }

  /**
   * Check if a shift crosses midnight
   */
  async doesShiftCrossMidnight(startTime: string, endTime: string): Promise<boolean> {
    // Parse times (format: "HH:MM")
    const [startHour, startMin] = startTime.split(':').map(Number);
    const [endHour, endMin] = endTime.split(':').map(Number);

    const startMinutes = startHour * 60 + startMin;
    let endMinutes = endHour * 60 + endMin;

    // If end time is before or equal to start time, it crosses midnight
    if (endMinutes <= startMinutes) {
      return true;
    }

    return false;
  }

  /**
   * Get default shift boundaries for a company
   */
  async getDefaultShiftBoundaries(companyId: string): Promise<DefaultShiftBoundaries> {
    const policy = await this.getPolicy(companyId);
    return {
      startTime: policy.defaultShiftStartTime,
      endTime: policy.defaultShiftEndTime,
    };
  }

  /**
   * Get working days configuration for a company
   */
  async getWorkingDays(companyId: string): Promise<{ [day: string]: boolean }> {
    const policy = await this.getPolicy(companyId);
    return policy.workingDays;
  }

  /**
   * Invalidate policy cache for a company
   */
  invalidateCache(companyId: string): void {
    policyCacheService.invalidatePolicy(companyId);
  }

  /**
   * Get full attendance policy settings for a company
   * Used by attendance engine to replace hardcoded constants
   */
  async getAttendancePolicy(companyId: string): Promise<{
    minHoursForPresent: number;
    minHoursForHalfDay: number;
    presentMinMinutes: number;
    halfdayMinMinutes: number;
    duplicatePunchWindowMinutes: number;
    maxShiftDurationHours: number;
    autoAbsentAfterHours: number;
    defaultShiftStartTime: string;
    defaultShiftEndTime: string;
    workingDays: { [day: string]: boolean };
  }> {
    const settings = await storage.getCompanySettings(companyId);
    const minHoursForPresent = settings?.minHoursForPresent ?? 6.0;
    const minHoursForHalfDay = settings?.minHoursForHalfDay ?? 4.0;
    return {
      minHoursForPresent,
      minHoursForHalfDay,
      presentMinMinutes: Math.round(minHoursForPresent * 60),
      halfdayMinMinutes: Math.round(minHoursForHalfDay * 60),
      duplicatePunchWindowMinutes: settings?.duplicatePunchWindowMinutes ?? 2,
      maxShiftDurationHours: settings?.maxShiftDurationHours ?? 16,
      autoAbsentAfterHours: (settings as any)?.autoAbsentAfterHours ?? 17,
      defaultShiftStartTime: settings?.defaultShiftStartTime ?? '09:00',
      defaultShiftEndTime: settings?.defaultShiftEndTime ?? '17:00',
      workingDays: (await this.getWorkingDays(companyId)),
    };
  }

  /**
   * Get leave policy settings for a company
   */
  async getLeavePolicy(companyId: string): Promise<{
    leaveTypes: any[];
    carryForwardEnabled: boolean;
  }> {
    const leaveTypes = await storage.getLeaveTypes(companyId);
    return {
      leaveTypes,
      carryForwardEnabled: leaveTypes.some((lt: any) => lt.carryForwardPercent > 0),
    };
  }

  /**
   * Get payroll policy settings for a company
   */
  async getPayrollPolicy(companyId: string): Promise<{
    defaultCurrency: string;
    payCycleType: string;
    payCycleDay: number;
    requiredDailyHours: number;
    requiredWeeklyHours: number;
    maxOvertimeHoursPerDay: number;
    breakDurationMinutes: number;
    breakDeductFromWorkHours: boolean;
  }> {
    const settings = await storage.getCompanySettings(companyId);
    return {
      defaultCurrency: settings?.defaultCurrency ?? 'PKR',
      payCycleType: (settings as any)?.payCycleType ?? 'monthly',
      payCycleDay: (settings as any)?.payCycleDay ?? 1,
      requiredDailyHours: (settings as any)?.requiredDailyHours ?? 8,
      requiredWeeklyHours: (settings as any)?.requiredWeeklyHours ?? 40,
      maxOvertimeHoursPerDay: (settings as any)?.maxOvertimeHoursPerDay ?? 4,
      breakDurationMinutes: (settings as any)?.breakDurationMinutes ?? 0,
      breakDeductFromWorkHours: (settings as any)?.breakDeductFromWorkHours ?? false,
    };
  }

  /**
   * Get security policy settings for a company
   */
  async getSecurityPolicy(companyId: string): Promise<{
    sessionTimeoutDays: number;
    allowedStaticIps: string[];
    dateFormat: string;
  }> {
    const settings = await storage.getCompanySettings(companyId);
    return {
      sessionTimeoutDays: (settings as any)?.sessionTimeoutDays ?? 7,
      allowedStaticIps: settings?.allowedStaticIps ?? [],
      dateFormat: (settings as any)?.dateFormat ?? 'DD/MM/YYYY',
    };
  }
}

export const policyResolverService = new PolicyResolverService();

