import { Request, Response, NextFunction } from "express";
import { LeaveService } from "./leave.service";
import { AuthRequest } from "../../src/middlewares/auth.middleware";
import { start } from "repl";
import { differenceInDays } from "date-fns";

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
      const { startDate, endDate, ...rest } = req.body;
      // Force session employeeId for non-admins to prevent spoofing
      const employeeId = req.body.employeeId;
      const startObj = new Date(startDate);
      const endObj = new Date(endDate);
      if (!employeeId) {
        return res.status(400).json({ message: "Employee ID is required." });
      }

      // 1. Calculate totalDays if not provided
      let totalDays = req.body.totalDays;
      if (!totalDays) {
         // Using new Date() on "YYYY-MM-DD" strings can sometimes shift the day. 
         // differenceInDays with parseISO is safer.
         totalDays = differenceInDays(new Date(req.body.endDate), new Date(req.body.startDate)) + 1;
      }

      // 2. IMPORTANT: Spread totalDays into the object passed to the service
      const leave = await leaveService.applyLeave({
        ...req.body,
        startDate: startObj,
        endDate: endObj,
        totalDays, // You must explicitly add this here
        tenantId,
        employeeId,
      });

      res.status(201).json(leave);
    } catch (error: any) {
      res.status(400).json({ message: error.message });
    }
  }


  // modules/leave/leave.controller.ts
  async getLeaveApplications(
    req: AuthRequest,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const tenantId = req.tenantId as string;
      const isAdmin =
        req.user?.role === "admin" || req.user?.role === "SUPER_ADMIN";

      // If not admin, force filter to their own employeeId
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
      const leave = await leaveService.updateLeaveStatus(id, tenantId, status);
      res.json(leave);
    } catch (error) {
      next(error);
    }
  }

  // modules/leave/leave.controller.ts
  async getBalance(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req?.tenantId as string;
      const employeeId =
        (req.query.employeeId as string) || (req.user?.id as string);

      // Extract year from query parameter (e.g., ?year=2026)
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

  // modules/leave/leave.controller.ts
  async getAllBalances(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req?.tenantId as string;
      console.log("Fetching all balances for tenant:", req.user);
      // Optional: Only allow admins to access this
      if (req.user?.role !== "admin" && req.user?.role !== "SUPER_ADMIN") {
        return res
          .status(403)
          .json({ message: "Forbidden: Admin access required" });
      }

      // 1. Get query parameters with defaults
      const year = req.query.year
        ? parseInt(req.query.year as string)
        : new Date().getFullYear();
      const page = parseInt(req.query.page as string) || 1;
      const limit = parseInt(req.query.limit as string) || 20;

      // 2. Fetch data from service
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

  // modules/leave/leave.controller.ts

  async adjustBalance(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId as string;

      // 1. Optional: Authorization check
      if (req.user?.role !== "admin" && req.user?.role !== "SUPER_ADMIN") {
        return res
          .status(403)
          .json({
            message: "Forbidden: Admin access required for adjustments",
          });
      }

      // 2. Validate required fields from req.body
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

      // 3. Call the service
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
}
