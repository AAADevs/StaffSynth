// modules/reports/reports.controller.ts
import { Response, NextFunction } from 'express';
import { ReportsService } from './reports.service';
import { AuthRequest } from '../../src/middlewares/auth.middleware';

const reportsService = new ReportsService();

function toDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function resolveDateRange(period?: string, startDate?: string, endDate?: string) {
  if (startDate && endDate) {
    return {
      startDate: startDate.slice(0, 10),
      endDate: endDate.slice(0, 10),
    };
  }

  const now = new Date();
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const start = new Date(end);

  switch (period) {
    case "week":
      // Rolling 7-day window ending today (Mon–Sun agnostic, always 7 calendar days).
      start.setDate(end.getDate() - 6);
      break;
    case "quarter":
      start.setMonth(end.getMonth() - 3);
      start.setDate(end.getDate() + 1);
      break;
    case "year":
      start.setMonth(0, 1);
      end.setMonth(11, 31);
      break;
    case "month":
    default:
      start.setDate(1);
      end.setMonth(start.getMonth() + 1, 0);
      break;
  }

  return {
    startDate: toDateKey(start),
    endDate: toDateKey(end),
  };
}

export class ReportsController {
  async getStats(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId as string;
      
      const range = resolveDateRange(
        req.query.period as string,
        req.query.startDate as string,
        req.query.endDate as string,
      );

      const filters = {
        departmentId: req.query.departmentId as string,
        employeeType: req.query.employeeType as string,
        status: req.query.status as string || 'active',
        startDate: range.startDate,
        endDate: range.endDate,
      };

      const stats = await reportsService.getHRStats(tenantId, filters);
      
      res.json(stats);
    } catch (error) {
      next(error);
    }
  }

  async getPayrollSummary(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId as string;
      const month = parseInt(req.query.month as string) || new Date().getMonth() + 1;
      const year = parseInt(req.query.year as string) || new Date().getFullYear();

      const stats = await reportsService.getPayrollStats(tenantId, month, year);
      res.json(stats);
    } catch (error) {
      next(error);
    }
  }

  async getEmployeeAnalytics(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId as string;
      const employeeId = req.params.id as string;
      const range = resolveDateRange(
        req.query.period as string,
        req.query.startDate as string,
        req.query.endDate as string,
      );

      const analytics = await reportsService.getEmployeeAnalytics(tenantId, employeeId, {
        period: (req.query.period as string) || "month",
        startDate: range.startDate,
        endDate: range.endDate,
      });

      res.json(analytics);
    } catch (error) {
      next(error);
    }
  }
}
