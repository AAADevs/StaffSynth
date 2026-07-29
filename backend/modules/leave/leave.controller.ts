import { Response, NextFunction } from "express";
import { LeaveService } from "./leave.service";
import { AuthRequest } from "../../src/middlewares/auth.middleware";

const leaveService = new LeaveService();

export class LeaveController {
  async createPolicy(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req?.tenantId as string;
      const policy = await leaveService.createLeavePolicy(tenantId, req.body);
      res.status(201).json(policy);
    } catch (error) {
      next(error);
    }
  }

  async getLeavePolicy(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const policies = await leaveService.getLeavePolicies(req.tenantId!);
      res.json(policies);
    } catch (error) {
      next(error);
    }
  }

  async apply(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId as string;
      const { startDate, endDate, leavePolicyId, employeeId, reason } = req.body;

      if (!employeeId) {
        return res.status(400).json({ message: "Employee ID is required." });
      }
      if (!leavePolicyId) {
        return res.status(400).json({ message: "Leave policy is required." });
      }

      const startObj = new Date(startDate);
      const endObj = new Date(endDate);

      const leave = await leaveService.applyLeave({
        tenantId,
        employeeId,
        leavePolicyId,
        startDate: startObj,
        endDate: endObj,
        reason: reason ?? null,
        reviewedByUserId: req.user?.id,
      });

      res.status(201).json(leave);
    } catch (error: any) {
      const status = error.statusCode ?? 400;
      res.status(status).json({ message: error.message });
    }
  }

  async getLeaveApplications(
    req: AuthRequest,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const tenantId = req.tenantId as string;
      const employeeId = req.query.employeeId as string;

      const filters = {
        ...req.query,
        employeeId,
        tenantId,
      };

      const result = await leaveService.getLeaveApplications(tenantId, filters);
      res.json(result);
    } catch (error) {
      next(error);
    }
  }

  async updateStatus(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;
      const { status } = req.body;
      const tenantId = req?.tenantId as string;
      const leave = await leaveService.updateLeaveStatus(id, tenantId, status, {
        reviewedByUserId: req.user?.id,
        isAdminOverride: true,
        approvalComment: req.body.approvalComment ?? req.body.rejectedReason ?? null,
      });
      res.json(leave);
    } catch (error) {
      next(error);
    }
  }

  async getBalance(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req?.tenantId as string;
      const employeeId =
        (req.query.employeeId as string) || (req.user?.id as string);

      const year = req.query.year
        ? parseInt(req.query.year as string)
        : new Date().getFullYear();

      const balance = await leaveService.getEmployeeBalance(
        tenantId,
        employeeId,
        year,
      );
      res.json(balance);
    } catch (error) {
      next(error);
    }
  }

  async getAllBalances(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req?.tenantId as string;

      const year = req.query.year
        ? parseInt(req.query.year as string)
        : new Date().getFullYear();
      const page = parseInt(req.query.page as string) || 1;
      const limit = parseInt(req.query.limit as string) || 20;

      const result = await leaveService.getAllEmployeeBalances(
        tenantId,
        year,
        page,
        limit,
      );

      res.json(result);
    } catch (error) {
      next(error);
    }
  }

  async adjustBalance(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId as string;

      const { employeeId, leavePolicyId, year, adjustmentAmount } = req.body;

      if (
        !employeeId ||
        !leavePolicyId ||
        !year ||
        adjustmentAmount === undefined
      ) {
        return res
          .status(400)
          .json({ message: "Missing required fields for adjustment" });
      }

      const updatedBalance = await leaveService.adjustBalance(tenantId, {
        employeeId,
        leavePolicyId,
        year: Number(year),
        adjustmentAmount: Number(adjustmentAmount),
      });

      res.status(200).json({
        message: "Balance adjusted successfully",
        data: updatedBalance,
      });
    } catch (error) {
      next(error);
    }
  }

  /** POST /api/leaves/accrual/sync — run accrual sync for current tenant */
  async syncAccruals(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId as string;
      const year = req.body?.year
        ? Number(req.body.year)
        : new Date().getFullYear();

      const result = await leaveService.syncTenantAccruals(tenantId, year);
      res.json({
        message: "Leave accrual sync completed",
        ...result,
      });
    } catch (error) {
      next(error);
    }
  }

  /** GET /api/leaves/preview-days?startDate=&endDate= */
  async previewDays(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId as string;
      const startDate = new Date(String(req.query.startDate));
      const endDate = new Date(String(req.query.endDate));

      const preview = await leaveService.previewLeaveDays(
        tenantId,
        startDate,
        endDate,
      );
      res.json(preview);
    } catch (error: any) {
      const status = error.statusCode ?? 400;
      res.status(status).json({ message: error.message });
    }
  }
}
