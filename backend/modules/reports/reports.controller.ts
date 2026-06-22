// modules/reports/reports.controller.ts
import { Response, NextFunction } from 'express';
import { ReportsService } from './reports.service';
import { AuthRequest } from '../../src/middlewares/auth.middleware';

const reportsService = new ReportsService();

export class ReportsController {
  async getStats(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId as string;
      
      // Determine Date Range
      const now = new Date();
      const firstDay = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().split('T')[0];
      const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().split('T')[0];

      const filters = {
        departmentId: req.query.departmentId as string,
        employeeType: req.query.employeeType as string,
        status: req.query.status as string || 'active',
        startDate: (req.query.startDate as string) || firstDay,
        endDate: (req.query.endDate as string) || lastDay,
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
}
