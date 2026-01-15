/**
 * Leave Service
 * Manages employee leaves and company holidays
 */

import { storage } from '../storage';

export interface Leave {
  id: number;
  employeeId?: number;
  companyId: string;
  startDate: Date;
  endDate: Date;
  type: "leave" | "holiday";
  status: "approved" | "pending" | "rejected";
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

class LeaveService {
  /**
   * Check if an employee is on leave for a specific date
   */
  async isEmployeeOnLeave(employeeId: number, date: Date, companyId: string): Promise<boolean> {
    return await storage.isEmployeeOnLeave(employeeId, companyId, date);
  }

  /**
   * Get all leaves for an employee in a date range
   */
  async getLeavesForPeriod(
    employeeId: number,
    startDate: Date,
    endDate: Date,
    companyId: string
  ): Promise<Leave[]> {
    const leaves = await (storage as any).getLeavesForDateRange(companyId, startDate, endDate, employeeId);
    return leaves.map((leave: any) => ({
      ...leave,
      startDate: new Date(leave.startDate),
      endDate: new Date(leave.endDate),
      createdAt: new Date(leave.createdAt),
      updatedAt: new Date(leave.updatedAt),
    })) as Leave[];
  }

  /**
   * Check if a date is a company holiday
   * NOTE: This method is deprecated - use storage.isCompanyHoliday(companyId, date) directly
   * Kept for backward compatibility
   */
  async isCompanyHoliday(date: Date, companyId: string): Promise<boolean> {
    // CORRECTED: storage.isCompanyHoliday expects (companyId, date) not (date, companyId)
    return await storage.isCompanyHoliday(companyId, date);
  }

  /**
   * Create a leave record
   */
  async createLeave(leave: {
    employeeId?: number;
    companyId: string;
    startDate: Date;
    endDate: Date;
    type: "leave" | "holiday";
    status?: "approved" | "pending" | "rejected";
    notes?: string;
  }): Promise<Leave> {
    const created = await (storage as any).createLeave(leave);
    return {
      ...created,
      startDate: new Date(created.startDate),
      endDate: new Date(created.endDate),
      createdAt: new Date(created.createdAt),
      updatedAt: new Date(created.updatedAt),
    } as Leave;
  }

  /**
   * Get all leaves for a company (optionally filtered by employee)
   */
  async getLeaves(companyId: string, employeeId?: number, startDate?: Date, endDate?: Date): Promise<Leave[]> {
    const leaves = await (storage as any).getLeaves(companyId, employeeId, startDate, endDate);
    return leaves.map((leave: any) => ({
      ...leave,
      startDate: new Date(leave.startDate),
      endDate: new Date(leave.endDate),
      createdAt: new Date(leave.createdAt),
      updatedAt: new Date(leave.updatedAt),
    })) as Leave[];
  }
}

export const leaveService = new LeaveService();

