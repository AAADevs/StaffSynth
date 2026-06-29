import { Response, NextFunction } from "express";
import { AttendanceService } from "./attendance.service";
import { AuthRequest } from "../../src/middlewares/auth.middleware";
import logger from "../../src/common/logger";
import { TenantSettingService } from "../tenant/tenant-setting.service";
import { EmployeeService } from "../employee/employee.service";
import { subDays } from "date-fns";
import { attendanceEvents } from "../../src/attendance/attendance-events.service";
import {
  ingestPunchBatch,
  parseDeviceLocalTime,
} from "../../src/attendance/punch-ingestion.service";
import { prisma } from "../../src/services/prisma.service";
import { runNightlyReconciliation } from "../../src/attendance/attendance-reconciliation.service";
import { listAttendanceActivityLogs } from "../../src/attendance/activity-log.service";
import { overrideRequestService } from "../../src/attendance/override-request.service";

const attendanceService = new AttendanceService();
const tenantSettingService = new TenantSettingService();
const employeeService = new EmployeeService();

export class AttendanceController {
  // Get all records for the tenant with pagination
  async getAll(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const {
        startDate,
        endDate,
        page,
        limit,
        employeeId,
        status,
        month,
        year,
      } = req.query;

      // Parse pagination values with defaults
      const pageNum = parseInt(page as string) || 1;
      const limitNum = parseInt(limit as string) || 10;
      const offset = (pageNum - 1) * limitNum;

      const settings = await tenantSettingService.getByTenantId(req.tenantId!);
      const timezone = settings?.timezone || "Asia/Karachi";

      const { records, total } = await attendanceService.getAll(
        req.tenantId!,
        startDate as string,
        endDate as string,
        limitNum,
        offset,
        employeeId as string,
        status as string,
        month ? parseInt(month as string) : undefined,
        year ? parseInt(year as string) : undefined,
        settings ?? undefined,
      );

      const mapped = attendanceService.mapRecordsForList(records, timezone);
      const syncStatus = await attendanceService.getSyncStatus(req.tenantId!);

      res.json({
        data: mapped,
        records: mapped,
        total,
        syncStatus,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum),
        hasMore: pageNum * limitNum < total,
        meta: {
          total,
          page: pageNum,
          limit: limitNum,
          totalPages: Math.ceil(total / limitNum),
        },
      });
    } catch (error) {
      next(error);
    }
  }

  async getActive(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const settings = await tenantSettingService.getByTenantId(req.tenantId!);
      const timezone = settings?.timezone || "Asia/Karachi";
      const sessions = await attendanceService.getActiveSessions(
        req.tenantId!,
        timezone,
      );
      res.json({ records: sessions, sessions });
    } catch (error) {
      next(error);
    }
  }

  async getRecent(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const limit = parseInt(req.query.limit as string) || 20;
      const settings = await tenantSettingService.getByTenantId(req.tenantId!);
      const timezone = settings?.timezone || "Asia/Karachi";
      const records = await attendanceService.getRecent(req.tenantId!, limit);
      const mapped = attendanceService.mapRecordsForList(records, timezone);
      // Legacy Mongo API returns a bare array (staffsynth-front dashboard calls .forEach)
      res.json(mapped);
    } catch (error) {
      next(error);
    }
  }

  // Get specific employee records
  async getAttendanceByEmployee(
    req: AuthRequest,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const { id } = req.params; // Employee UUID
      const settings = await tenantSettingService.getByTenantId(req.tenantId!);
      const records = await attendanceService.getAttendanceByEmployee(
        id as string,
        req.tenantId!,
        req.query.month,
        req.query.year,
        settings ?? undefined,
      );
      res.json(records);
    } catch (error) {
      next(error);
    }
  }

  // In your Controller
  async repairHistory(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      // FIX: Use optional chaining and a fallback string to satisfy TS2345
      const tenantId = req.user?.tenantId || "";

      if (!tenantId) {
        return res
          .status(401)
          .json({ message: "Unauthorized: No tenant found." });
      }

      const settings = await tenantSettingService.getByTenantId(tenantId);
      const employees = await employeeService.getAll(tenantId);

      // FIX: Parse dates safely
      const startDate = req.query.startDate
        ? new Date(req.query.startDate as string)
        : subDays(new Date(), 90);

      const endDate = req.query.endDate
        ? new Date(req.query.endDate as string)
        : new Date();

      if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
        return res.status(400).json({ message: "Invalid date format." });
      }

      // const employeeIds = employees.map((e: any) => e.id);

      // Start background process
      attendanceService
        .backfillAbsents(employees, startDate, endDate, tenantId, settings)
        .catch((err) => {
          logger.error("Backfill failed", err);
        });

      res.json({ message: "Historical repair started." });
    } catch (error) {
      next(error);
    }
  }

  private requestId(req: AuthRequest): string | undefined {
    const raw = req.headers["x-request-id"];
    return typeof raw === "string" ? raw : undefined;
  }

  private isAuditComplianceError(message: string): boolean {
    return message.includes("min 5 chars") || message.includes("audit compliance");
  }

  async upsert(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const adminId = req.user?.id;
      if (!adminId) {
        return res
          .status(401)
          .json({ message: "Admin user context not found." });
      }

      const record = await attendanceService.upsertSingle(
        req.tenantId!,
        req.body,
        adminId,
        this.requestId(req),
      );

      res.status(200).json({
        message: "Attendance saved successfully",
        data: record,
      });
    } catch (error: any) {
      if (this.isAuditComplianceError(error?.message ?? "")) {
        return res.status(400).json({ error: error.message });
      }
      next(error);
    }
  }

  async create(req: AuthRequest, res: Response, next: NextFunction) {
    return this.upsert(req, res, next);
  }

  async bulkUpdate(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { updates, overrideReason, reason } = req.body;
      const adminId = req.user?.id;
      if (!adminId) {
        return res
          .status(401)
          .json({ message: "Admin user context not found." });
      }
      if (!updates || !Array.isArray(updates)) {
        return res.status(400).json({ message: "Invalid updates format." });
      }

      const defaultReason = (overrideReason ?? reason ?? "").toString().trim();

      const result = await attendanceService.bulkManualUpdate(
        req.tenantId!,
        updates,
        adminId,
        defaultReason || undefined,
        this.requestId(req),
      );

      res.json({
        message: "Attendance updated successfully",
        updatedCount: result.length,
      });
    } catch (error: any) {
      if (this.isAuditComplianceError(error?.message ?? "")) {
        return res.status(400).json({ error: error.message });
      }
      next(error);
    }
  }

  async update(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const adminId = req.user?.id;
      if (!adminId) {
        return res
          .status(401)
          .json({ message: "Admin user context not found." });
      }

      const settings = await tenantSettingService.getByTenantId(req.tenantId!);
      const timezone = settings?.timezone || "Asia/Karachi";

      const result = await attendanceService.updateManualById(
        req.tenantId!,
        req.params.id as string,
        req.body,
        adminId,
        timezone,
        this.requestId(req),
      );

      return res
        .status(200)
        .json({ message: "Updated successfully", data: result });
    } catch (error: any) {
      if (this.isAuditComplianceError(error?.message ?? "")) {
        return res.status(400).json({ error: error.message });
      }
      if (error?.message === "Attendance record not found") {
        return res.status(404).json({ error: error.message });
      }
      next(error);
    }
  }

  async delete(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const adminId = req.user?.id;
      if (!adminId) {
        return res
          .status(401)
          .json({ message: "Admin user context not found." });
      }

      const reason = req.body?.overrideReason ?? req.body?.reason;

      const result = await attendanceService.deleteManual(
        req.tenantId!,
        req.params.id as string,
        adminId,
        reason,
        this.requestId(req),
      );

      res.json({ message: "Attendance record deleted", ...result });
    } catch (error: any) {
      if (this.isAuditComplianceError(error?.message ?? "")) {
        return res.status(400).json({ error: error.message });
      }
      if (error?.message === "Attendance record not found") {
        return res.status(404).json({ error: error.message });
      }
      next(error);
    }
  }

  async getAudits(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const limit = parseInt(req.query.limit as string) || 100;
      const audits = await attendanceService.getManualAudits(req.tenantId!, {
        employeeId: req.query.employeeId as string | undefined,
        workDate: req.query.workDate as string | undefined,
        limit,
      });
      res.json({ audits, total: audits.length });
    } catch (error) {
      next(error);
    }
  }

  // modules/attendance/attendance.controller.ts
  async getEvents(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      attendanceEvents.subscribe(req.tenantId!, res);
    } catch (error) {
      next(error);
    }
  }

  async getSummary(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const settings = await tenantSettingService.getByTenantId(req.tenantId!);
      const timezone = settings?.timezone || "Asia/Karachi";
      const date = req.query.date
        ? new Date(String(req.query.date))
        : new Date();
      const summary = await attendanceService.getSummary(
        req.tenantId!,
        timezone,
        date,
      );
      res.json(summary);
    } catch (error) {
      next(error);
    }
  }

  async getList(req: AuthRequest, res: Response, next: NextFunction) {
    return this.getAll(req, res, next);
  }

  async getRange(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const start = String(req.query.startDate ?? req.query.start ?? "");
      const end = String(req.query.endDate ?? req.query.end ?? "");
      if (!start || !end) {
        return res
          .status(400)
          .json({ error: "startDate and endDate are required" });
      }
      const settings = await tenantSettingService.getByTenantId(req.tenantId!);
      const result = await attendanceService.getRange(
        req.tenantId!,
        start,
        end,
        settings ?? undefined,
      );
      res.json(result);
    } catch (error) {
      next(error);
    }
  }

  async getReportPdf(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const start = String(req.query.start ?? req.query.startDate ?? "");
      const end = String(req.query.end ?? req.query.endDate ?? "");
      if (!start || !end) {
        return res.status(400).json({ error: "start and end are required" });
      }
      const pdf = await attendanceService.buildPdfReport(
        req.tenantId!,
        start,
        end,
      );
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="attendance-report-${start}-to-${end}.pdf"`,
      );
      res.send(pdf);
    } catch (error) {
      next(error);
    }
  }

  async repair(req: AuthRequest, res: Response, next: NextFunction) {
    return this.repairHistory(req, res, next);
  }

  async clearAll(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const result = await attendanceService.clearAll(req.tenantId!);
      res.json({ success: true, ...result });
    } catch (error) {
      next(error);
    }
  }

  async finalize(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const settings = await tenantSettingService.getByTenantId(req.tenantId!);
      const result = await attendanceService.finalizeDay(req.tenantId!, settings);
      res.json(result);
    } catch (error) {
      next(error);
    }
  }

  async clockOut(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const adminId = req.user?.id;
      if (!adminId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      const settings = await tenantSettingService.getByTenantId(req.tenantId!);
      const timezone = settings?.timezone || "Asia/Karachi";
      const reason = req.body?.overrideReason ?? req.body?.reason;
      const result = await attendanceService.clockOut(
        req.tenantId!,
        req.params.id as string,
        adminId,
        timezone,
        reason,
      );
      res.json({ success: true, data: result });
    } catch (error: any) {
      if (error?.message === "Attendance record not found") {
        return res.status(404).json({ error: error.message });
      }
      next(error);
    }
  }

  async createOverride(req: AuthRequest, res: Response, next: NextFunction) {
    const originalId = req.body?.originalRecordId ?? req.body?.id;
    if (!originalId) {
      return res.status(400).json({ error: "originalRecordId is required" });
    }
    req.params = { ...req.params, id: String(originalId) };
    req.body = {
      ...req.body,
      originalRecordId: String(originalId),
      clockIn: req.body.clockIn,
      clockOut: req.body.clockOut,
    };
    return this.update(req, res, next);
  }

  async updateOverride(req: AuthRequest, res: Response, next: NextFunction) {
    return this.update(req, res, next);
  }

  async deleteOverride(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const adminId = req.user?.id;
      if (!adminId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      const result = await attendanceService.deleteManual(
        req.tenantId!,
        req.params.id as string,
        adminId,
        req.body?.overrideReason ?? "Override revoked",
        this.requestId(req),
      );
      res.json({ success: true, deletedId: result.deletedId });
    } catch (error: any) {
      if (error?.message === "Attendance record not found") {
        return res.status(404).json({ error: error.message });
      }
      next(error);
    }
  }

  async reconcile(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const days = parseInt(String(req.query.days ?? "7"), 10) || 7;
      const result = await runNightlyReconciliation(req.tenantId!, days);
      res.json({ success: true, ...result });
    } catch (error) {
      next(error);
    }
  }

  /** Public ZKTeco push webhook — no session auth. */
  async pushZkteco(req: any, res: Response, next: NextFunction) {
    try {
      const pushDeviceId =
        (req.query.deviceId as string) || (req.query.device_id as string);
      const token =
        (req.query.token as string) || (req.query.secret as string);

      if (!pushDeviceId || !token) {
        return res
          .status(400)
          .json({ error: "Missing deviceId or token in query string" });
      }

      const device = await prisma.device.findFirst({
        where: { pushDeviceId },
        include: { tenant: { include: { settings: true } } },
      });

      if (!device || !device.pushSecret || token !== device.pushSecret) {
        return res.status(401).json({ error: "Invalid device or token" });
      }

      const logs: any[] = Array.isArray(req.body)
        ? req.body
        : req.body?.logs ?? [];

      const timezone = device.tenant.settings?.timezone || "Asia/Karachi";
      const inputs = [];

      for (const log of logs) {
        const deviceUserId = String(
          log.UserID ?? log.deviceUserId ?? log.userId ?? "",
        );
        const timeRaw = log.LogTime ?? log.timestamp ?? log.punchTime;
        if (!deviceUserId || !timeRaw) continue;

        const punchTimeUTC = parseDeviceLocalTime(String(timeRaw), timezone);
        if (!punchTimeUTC) continue;

        inputs.push({
          tenantId: device.tenantId,
          deviceId: device.id,
          deviceUserId,
          punchTimeUTC,
          deviceName: device.name,
          punchType: log.Type === "CheckOut" ? 1 : 0,
        });
      }

      const result = await ingestPunchBatch(
        inputs,
        device.tenant.settings ?? undefined,
      );

      await prisma.device.update({
        where: { id: device.id },
        data: {
          lastOnline: new Date(),
          lastSyncError:
            result.failed > 0 ? `${result.failed} punches failed` : null,
        },
      });

      attendanceEvents.emit({
        type: "device.sync.completed",
        tenantId: device.tenantId,
      });

      res.json({
        success: true,
        received: logs.length,
        processed: result.total,
        created: result.successful,
        duplicates: result.duplicates,
        failed: result.failed,
      });
    } catch (error) {
      next(error);
    }
  }

  async createOverrideRequest(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const record = await overrideRequestService.createRequest(
        req.tenantId!,
        req.params.id as string,
        req.user!.id,
        req.body.requestReason,
        req.user?.role?.toLowerCase() ?? "admin",
        req.body.requestType,
        req.body.metadata,
      );
      res.status(201).json(record);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  }

  async listOverrideRequests(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const records = await overrideRequestService.listRequests(
        req.tenantId!,
        req.query.status as string | undefined,
      );
      res.json(records);
    } catch (error) {
      next(error);
    }
  }

  async getOverrideRequest(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const record = await overrideRequestService.getRequest(
        req.tenantId!,
        req.params.id as string,
      );
      res.json(record);
    } catch (error: any) {
      res.status(404).json({ error: error.message });
    }
  }

  async approveOverrideRequest(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const record = await overrideRequestService.approve(
        req.tenantId!,
        req.params.id as string,
        req.user!.id,
        req.body.approvalReason,
      );
      res.json(record);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  }

  async rejectOverrideRequest(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const record = await overrideRequestService.reject(
        req.tenantId!,
        req.params.id as string,
        req.user!.id,
        req.body.approvalReason,
      );
      res.json(record);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  }

  async getHeatmap(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { employeeId, startDate, endDate } = req.query;

      // 1. Validation for required date range
      if (!startDate || !endDate) {
        return res
          .status(400)
          .json({ error: "startDate and endDate are required" });
      }

      // 2. Parse dates and check for validity to avoid "Invalid Date" errors in the service
      const parsedStart = new Date(startDate as string);
      const parsedEnd = new Date(endDate as string);

      if (isNaN(parsedStart.getTime()) || isNaN(parsedEnd.getTime())) {
        return res.status(400).json({ error: "Invalid date format provided" });
      }

      // 3. Call the service with clean types
      const settings = await tenantSettingService.getByTenantId(req.tenantId!);

      const data = await attendanceService.getHeatmapData(
        req.tenantId!,
        {
          employeeId: employeeId ? (employeeId as string) : undefined,
          startDate: parsedStart,
          endDate: parsedEnd,
        },
        settings ?? undefined,
      );

      res.json(data);
    } catch (error:any) {
      // Better to pass to next(error) if you have a global error handler,
      // otherwise stick to your current catch block
      res.status(500).json({ error: "Failed to fetch heatmap data", message:error.message });
    }
  }

  async getActivityLogs(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const limit = parseInt(String(req.query.limit ?? "50"), 10) || 50;
      const cursor =
        typeof req.query.cursor === "string" ? req.query.cursor : undefined;

      res.json(
        await listAttendanceActivityLogs(req.tenantId!, { limit, cursor }),
      );
    } catch (error) {
      next(error);
    }
  }
}
