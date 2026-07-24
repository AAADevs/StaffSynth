// modules/payroll/payroll.controller.ts
import { Response, NextFunction } from "express";
import { PayrollService } from "./payroll.service";
import { AuthRequest } from "../../src/middlewares/auth.middleware";
import { resolvePayrollApprovalScope } from "./payroll-approval-scope";

const payrollService = new PayrollService();

export class PayrollController {
  async listPeriods(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const periods = await payrollService.listPeriods(req.tenantId as string);
      res.json(periods);
    } catch (error) {
      next(error);
    }
  }

  async createPeriod(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const period = await payrollService.createPeriod(req.tenantId as string, req.body);
      res.status(201).json(period);
    } catch (error) {
      next(error);
    }
  }

  async deletePeriod(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const result = await payrollService.deletePeriod(
        req.tenantId as string,
        String(req.params.id),
      );
      res.json(result);
    } catch (error) {
      next(error);
    }
  }

  async activatePeriod(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const period = await payrollService.activatePeriod(
        req.tenantId as string,
        String(req.params.id),
      );
      res.json(period);
    } catch (error) {
      next(error);
    }
  }

  async closePeriod(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const result = await payrollService.closePeriod(
        req.tenantId as string,
        String(req.params.id),
        req.user?.id,
      );
      res.json(result);
    } catch (error) {
      next(error);
    }
  }

  async calculatePeriod(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const excludeEmployeeIds = Array.isArray(req.body?.excludeEmployeeIds)
        ? req.body.excludeEmployeeIds.map(String)
        : undefined;
      const result = await payrollService.calculatePeriodPayroll(
        req.tenantId as string,
        String(req.params.id),
        req.user?.id,
        { excludeEmployeeIds },
      );
      res.json(result);
    } catch (error) {
      next(error);
    }
  }

  async exportPaymentFile(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const result = await payrollService.exportPeriodPaymentFile(
        req.tenantId as string,
        String(req.params.id),
      );
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${result.filename}"`,
      );
      res.setHeader("X-Payment-Row-Count", String(result.rowCount));
      res.setHeader("X-Payment-Missing-Bank", String(result.missingBankCount));
      res.send(result.csv);
    } catch (error) {
      next(error);
    }
  }

  async setEntryHold(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const scope = await resolvePayrollApprovalScope(req);
      const onHold = req.body?.onHold !== false && req.body?.onHold !== "false";
      const entry = await payrollService.setEntryOnHold(
        req.tenantId as string,
        String(req.params.id),
        Boolean(onHold),
        { scope },
      );
      res.json(entry);
    } catch (error) {
      next(error);
    }
  }

  async getPeriodEntries(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const entries = await payrollService.getPeriodEntries(
        req.tenantId as string,
        String(req.params.id),
      );
      res.json(entries);
    } catch (error) {
      next(error);
    }
  }

  async approvePeriod(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const scope = await resolvePayrollApprovalScope(req);
      const result = await payrollService.approvePeriodPayroll(
        req.tenantId as string,
        String(req.params.id),
        req.user!.id,
        { scope },
      );
      res.json(result);
    } catch (error) {
      next(error);
    }
  }

  async lockPeriod(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const result = await payrollService.markPeriodPaid(
        req.tenantId as string,
        String(req.params.id),
        req.user?.id,
      );
      res.json(result);
    } catch (error) {
      next(error);
    }
  }

  async updateEntry(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const entry = await payrollService.updateEntry(
        req.tenantId as string,
        String(req.params.id),
        req.body,
      );
      res.json(entry);
    } catch (error) {
      next(error);
    }
  }

  async getEntrySnapshot(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const snapshot = await payrollService.getEntrySnapshot(
        req.tenantId as string,
        String(req.params.id),
      );
      res.json(snapshot);
    } catch (error) {
      next(error);
    }
  }

  async getPayslipPdf(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const payrollId = String(req.params.id);
      const pdf = await payrollService.generateSalarySlipPdf(
        req.tenantId as string,
        payrollId,
      );
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="salary-slip-${payrollId}.pdf"`,
      );
      res.send(pdf);
    } catch (error) {
      next(error);
    }
  }

  async getPayrollByMonth(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const year = Number(req.params.year);
      const month = Number(req.params.month);
      const entries = await payrollService.getPayrollByMonth(
        req.tenantId as string,
        year,
        month,
      );
      res.json(entries);
    } catch (error) {
      next(error);
    }
  }

  async listOverrideRequests(_req: AuthRequest, res: Response, _next?: NextFunction) {
    res.json([]);
  }

  async createOverrideRequest(_req: AuthRequest, res: Response, _next?: NextFunction) {
    res.status(501).json({ error: "Payroll override requests are not part of the MVP yet" });
  }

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
