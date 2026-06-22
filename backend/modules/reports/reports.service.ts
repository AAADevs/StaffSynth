// modules/reports/reports.service.ts
import { prisma } from "../../src/services/prisma.service";
import { AttendanceStatus } from "@prisma/client";

export class ReportsService {
  async getHRStats(tenantId: string, filters: any) {
    const { departmentId, startDate, endDate, employeeType, status = 'active' } = filters;

    // 1. Build Dynamic Employee Filter
    const employeeWhere: any = { 
      tenantId, 
      status: status,
      deletedAt: null,
      ...(departmentId && { departmentId }),
      ...(employeeType && { salaryType: employeeType }) // e.g., 'monthly' or 'hourly'
    };

    // 2. Fetch Data (Headcount and Attendance in Parallel)
    const [totalEmployees, attendanceRecords] = await Promise.all([
      prisma.employee.count({ where: employeeWhere }),
      prisma.attendance.findMany({
        where: {
          tenantId,
          employee: employeeWhere,
          workDate: { gte: startDate, lte: endDate },
        },
        include: { shift: true }
      })
    ]);

    // 3. Calculation Logic
    const totalRecords = attendanceRecords.length;
    
    // Attendance Rate
    const presentCount = attendanceRecords.filter(a => a.status === AttendanceStatus.PRESENT).length;
    const attendanceRate = totalRecords > 0 ? (presentCount / totalRecords) * 100 : 0;

    // Absenteeism Rate
    const absentCount = attendanceRecords.filter(a => a.status === AttendanceStatus.ABSENT).length;
    const absenteeismRate = totalRecords > 0 ? (absentCount / totalRecords) * 100 : 0;

    // Late Arrivals (Comparison against Shift Start Time)
    const lateCount = attendanceRecords.filter(a => {
      if (!a.checkIn || !a.shift?.startTime) return false;
      // Simple string comparison for "HH:mm:ss"
      return a.checkIn > a.shift.startTime;
    }).length;

    return {
      headcount: {
        value: totalEmployees,
        label: "Active employees"
      },
      attendanceRate: {
        value: Math.round(attendanceRate),
        details: `${presentCount}/${totalRecords} days`
      },
      absenteeismRate: {
        value: Math.round(absenteeismRate),
        details: `${absentCount} working days in period`
      },
      lateArrivals: {
        value: lateCount,
        details: "After shift start time"
      }
    };
  }

  // Placeholder for Payroll Analytics (The 3rd tab in your Figma)
  async getPayrollStats(tenantId: string, month: number, year: number) {
    const payrolls = await prisma.payroll.findMany({
      where: { tenantId, month, year }
    });

    const totalCost = payrolls.reduce((sum, p) => sum + Number(p.netSalary), 0);
    
    return {
      totalPayrollCost: totalCost,
      employeeCount: payrolls.length,
      averageSalary: payrolls.length > 0 ? totalCost / payrolls.length : 0
    };
  }
}
