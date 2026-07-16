import { Response, NextFunction } from "express";
import { EmployeeService } from "./employee.service";
import { AuthRequest } from "../../src/middlewares/auth.middleware";
import { TenantSettingController } from "../tenant/tenant.controller";
import { zkService } from "../../src/services/zk.service";
import { DeviceService } from "../device/device.service";
import logger from "../../src/common/logger";

const employeeService = new EmployeeService();
const deviceService = new DeviceService();

export class EmployeeController {
  async create(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId as string; // Injected by tenantIsolationMiddleware

      // Pass the body and the validated tenantId
      const employee = await employeeService.create(req.body, tenantId!);

      if (employee) {
        const device = await deviceService.getDeviceBytenant(tenantId);
        if (device) {
          // 2. Trigger sync in background (fire and forget)
          zkService
            .fetchAttendance(device.id)
            .catch((err) =>
              logger.error(
                `Auto-sync failed after employee creation: ${err.message}`,
              ),
            );
        }
      }
      res.status(201).json(employee);
    } catch (error) {
      next(error);
    }
  }

  async getAll(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId;
      const employees = await employeeService.getAll(tenantId!);
      res.json(employees);
    } catch (error) {
      next(error);
    }
  }

  async assignReportingManager(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const employeeId = req.params.id as string;
      const tenantId = req.tenantId as string;
      const reportingManagerId =
        req.body.reportingManagerId === undefined || req.body.reportingManagerId === ""
          ? null
          : (req.body.reportingManagerId as string | null);

      const employee = await employeeService.assignReportingManager(
        employeeId,
        reportingManagerId,
        tenantId,
      );

      res.json(employee);
    } catch (error) {
      next(error);
    }
  }

  async getMyDirectReports(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId as string;
      const userId = req.user?.id as string;
      const directReports = await employeeService.getMyDirectReports(userId, tenantId);
      res.json(directReports);
    } catch (error) {
      next(error);
    }
  }

  async getOrgTree(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId as string;
      const tree = await employeeService.getOrgTree(tenantId);
      res.json(tree);
    } catch (error) {
      next(error);
    }
  }

  async getMyReportingManager(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId as string;
      const userId = req.user?.id as string;
      const reportingManager = await employeeService.getMyReportingManager(userId, tenantId);
      res.json(reportingManager);
    } catch (error) {
      next(error);
    }
  }

  async update(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      // FIX: Cast id as string to solve TS2345
      const id = req.params.id as string;
      const tenantId = req.tenantId as string; // Ensure tenantId is treated as string

      // Pass the casted id
      const updatedEmployee = await employeeService.update(
        id,
        req.body,
        tenantId!,
      );

      if (updatedEmployee) {
        const device = await deviceService.getDeviceBytenant(tenantId);
        if (device) {
          // 2. Trigger sync in background (fire and forget)
          zkService
            .fetchAttendance(device.id)
            .catch((err) =>
              logger.error(
                `Auto-sync failed after employee creation: ${err.message}`,
              ),
            );
        }
      }

      res.json(updatedEmployee);
    } catch (error) {
      next(error);
    }
  }

  async delete(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;
      const tenantId = req.tenantId as string;

      const archived = await employeeService.softDelete(id, tenantId);
      res.json({ success: true, archived });
    } catch (error) {
      next(error);
    }
  }

  async getDisabled(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId as string;
      const employees = await employeeService.getDisabled(tenantId);
      res.json(employees);
    } catch (error) {
      next(error);
    }
  }

  async offboard(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;
      const tenantId = req.tenantId as string;
      const performedByUserId = req.user?.id as string;

      const employee = await employeeService.offboard(id, tenantId, performedByUserId, req.body);
      res.json(employee);
    } catch (error) {
      next(error);
    }
  }

  async restore(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;
      const tenantId = req.tenantId as string;
      const employee = await employeeService.restore(id, tenantId);
      res.json(employee);
    } catch (error) {
      next(error);
    }
  }

  async permanentDelete(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;
      const tenantId = req.tenantId as string;

      if (String(req.user?.role ?? "").toUpperCase() !== "SUPER_ADMIN") {
        res.status(403).json({ message: "Only Super Admins can permanently delete employees." });
        return;
      }

      const archived = await employeeService.permanentDelete(id, tenantId);
      res.json({ success: true, archived });
    } catch (error) {
      next(error);
    }
  }
}
