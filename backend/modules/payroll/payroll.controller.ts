// modules/payroll/payroll.controller.ts
import { Response, NextFunction } from "express";
import { PayrollService } from "./payroll.service";
import { AuthRequest } from "../../src/middlewares/auth.middleware";

const payrollService = new PayrollService();

export class PayrollController {
  async getDraft(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId as string;
      const { startDate, endDate } = req.query;

      if (!startDate || !endDate) {
        return res
          .status(400)
          .json({ message: "Start and End dates are required." });
      }

      const draft = await payrollService.calculateDraftPayroll(
        tenantId,
        startDate as string,
        endDate as string,
      );

      res.json(draft);
    } catch (error) {
      next(error);
    }
  }

  async saveRecord(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId as string;
      const record = await payrollService.savePayrollRecord(tenantId, req.body);
      res.status(201).json(record);
    } catch (error) {
      next(error);
    }
  }

  async getPayrollByEmployee(
    req: AuthRequest,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const tenantId = req.tenantId!;
      // Get employeeId from the secure session (req.user)
      const employeeId = req.query?.employeeId as string;
      const year =
        parseInt(req.query.year as string) || new Date().getFullYear();

      if (!employeeId) {
        return res
          .status(400)
          .json({ message: "User not linked to an employee profile" });
      }

      const data = await payrollService.getEmployeePayrollSummary(
        tenantId,
        employeeId,
        year,
      );
      res.json(data);
    } catch (error) {
      next(error);
    }
  }

  // modules/payroll/payroll.controller.ts
  // modules/payroll/payroll.controller.ts

  async approve(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId!;
      const adminId = req.user!.id;

      // Use type assertion (as string) or extract from params
      const payrollId = req.params.id as string;

      // Alternatively, if it's from the query:
      // const payrollId = String(req.query.id);

      const approved = await payrollService.approvePayroll(
        tenantId,
        payrollId,
        adminId,
      );
      res.json(approved);
    } catch (error) {
      next(error);
    }
  }
}
