import { Response, NextFunction } from "express";
import { EmployeeService } from "./employee.service";
import { AuthRequest } from "../../src/middlewares/auth.middleware";
import { zkService } from "../../src/services/zk.service";
import { DeviceService } from "../device/device.service";
import logger from "../../src/common/logger";
import {
  buildAttendanceCsv,
  buildOffboardRecordsPdf,
  emailOffboardExport,
  loadOffboardExportPackage,
} from "./employee-offboard-export.service";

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

      const deleted = await employeeService.permanentDelete(id, tenantId);
      res.json({ success: true, hardDeleted: true, ...deleted });
    } catch (error) {
      next(error);
    }
  }

  async downloadOffboardAttendanceCsv(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;
      const tenantId = req.tenantId as string;

      const pkg = await loadOffboardExportPackage(id, tenantId);
      const csv = buildAttendanceCsv(pkg);
      const safeCode = pkg.employee.employeeId.replace(/[^a-zA-Z0-9_-]/g, "_");

      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="attendance-${safeCode}.csv"`,
      );
      res.setHeader("X-Data-Retention-Until", pkg.dataRetentionUntil.toISOString());
      res.send(csv);
    } catch (error) {
      next(error);
    }
  }

  async downloadOffboardRecordsPdf(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;
      const tenantId = req.tenantId as string;

      const pkg = await loadOffboardExportPackage(id, tenantId);
      const pdf = await buildOffboardRecordsPdf(pkg);
      const safeCode = pkg.employee.employeeId.replace(/[^a-zA-Z0-9_-]/g, "_");

      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="offboard-records-${safeCode}.pdf"`,
      );
      res.setHeader("X-Data-Retention-Until", pkg.dataRetentionUntil.toISOString());
      res.send(pdf);
    } catch (error) {
      next(error);
    }
  }

  async emailOffboardExport(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;
      const tenantId = req.tenantId as string;
      const sentByUserId = req.user?.id as string;
      const { email, includeCsv, includePdf } = req.body as {
        email: string;
        includeCsv: boolean;
        includePdf: boolean;
      };

      const result = await emailOffboardExport({
        employeeId: id,
        tenantId,
        toEmail: email,
        includeCsv,
        includePdf,
        sentByUserId,
      });

      res.json({ success: true, ...result });
    } catch (error) {
      next(error);
    }
  }
}
