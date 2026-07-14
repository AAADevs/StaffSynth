import { Response, NextFunction } from "express";
import { AuthRequest } from "../../src/middlewares/auth.middleware";
import { UserController } from "../user/user.controller";
import { ReportsController } from "../reports/reports.controller";
import { UserService } from "../user/user.service";
import { TenantSettingService } from "../tenant/tenant-setting.service";
import { DeviceService } from "../device/device.service";
import { EmployeeService } from "../employee/employee.service";
import { prisma } from "../../src/services/prisma.service";
import { AttendanceStatus, LeaveStatus } from "@prisma/client";
import { zkService } from "../../src/services/zk.service";
import { runNightlyReconciliation } from "../../src/attendance/attendance-reconciliation.service";
import { deviceManagerService } from "../device/device-manager.service";
import { attendanceAdminService } from "../../src/attendance/attendance-admin.service";
import { punchRejectionService } from "../../src/attendance/punch-rejection.service";
import { getMyAttendance } from "../../src/attendance/my-attendance.service";
import { getTeamAttendanceToday } from "../../src/attendance/team-attendance-today.service";
import { getResolvedPermissionKeys } from "../../src/middlewares/rbac.middleware";
import { HolidayService } from "../holiday/holiday.service";
import { restoreActiveEmployeeAttendance } from "../employee/employee-archive.service";
import { PayrollService } from "../payroll/payroll.service";
import { LoanService } from "../loan/loan.service";
import { LeaveService } from "../leave/leave.service";
import { deleteTenantAndAllData } from "../tenant/tenant-delete.service";
import { getOnlineUsersSnapshot } from "../../src/services/online-users.service";
import {
  listNotifications,
  unreadNotificationCount,
  markNotificationsRead,
  markAllNotificationsRead,
  clearNotifications,
  clearAllNotifications,
} from "../../src/notifications/notification.service";
import { notificationEvents } from "../../src/notifications/notification-events.service";
import {
  mapUser,
  mapCompanySettings,
  mapBiometricDevice,
  mapEmployees,
  permissionsForRole,
  assertLegacyTenantScope,
  mapLeavePolicyToLegacy,
  isSuperAdminRole,
} from "./compat.mapper";

const holidayService = new HolidayService();
const loanService = new LoanService();
const leaveService = new LeaveService();

function mapHolidayToLegacy(
  holiday: { id: string; name: string; startDate: Date; isRecurring: boolean; createdAt: Date },
  tenantId: string,
) {
  return {
    id: holiday.id,
    companyId: tenantId,
    name: holiday.name,
    date: holiday.startDate.toISOString(),
    isRecurring: holiday.isRecurring,
    createdAt: holiday.createdAt.toISOString(),
  };
}

function toIsoOrNull(value?: Date | null) {
  return value ? value.toISOString() : null;
}

function normalizeTaskStatus(status?: string | null) {
  return String(status ?? "todo").toLowerCase();
}

const userController = new UserController();
const reportsController = new ReportsController();
const userService = new UserService();
const settingService = new TenantSettingService();
const deviceService = new DeviceService();
const employeeService = new EmployeeService();

function mapLeaveApplicationToLegacy(app: any) {
  return {
    id: app.id,
    employeeId: app.employeeId,
    employeeName: app.employee
      ? `${app.employee.firstName ?? ""} ${app.employee.lastName ?? ""}`.trim()
      : undefined,
    leaveTypeId: app.leavePolicyId,
    leavePolicyId: app.leavePolicyId,
    startDate: app.startDate,
    endDate: app.endDate,
    totalDays: Number(app.totalDays ?? 0),
    status: String(app.status ?? "").toLowerCase(),
    notes: app.reason ?? app.notes ?? null,
    rejectedReason: app.rejectedReason ?? null,
    assignedApproverEmployeeId: app.assignedApproverEmployeeId ?? null,
    assignedApproverName: app.assignedApprover
      ? `${app.assignedApprover.firstName ?? ""} ${app.assignedApprover.lastName ?? ""}`.trim()
      : null,
    reviewedByUserId: app.reviewedByUserId ?? null,
    reviewedByName: app.reviewedByUser
      ? `${app.reviewedByUser.firstName ?? ""} ${app.reviewedByUser.lastName ?? ""}`.trim() ||
        app.reviewedByUser.name
      : null,
    reviewedAt: app.reviewedAt ?? null,
    approvedAt: app.reviewedAt ?? null,
    approvalComment: app.approvalComment ?? null,
    createdAt: app.createdAt,
    updatedAt: app.updatedAt,
  };
}

function mapLeavePolicyToAdminLegacy(policy: any, tenantId: string) {
  return {
    ...mapLeavePolicyToLegacy(policy, tenantId),
    leaveTypeId: policy.id,
    methodType: policy.isAccrued ? "accrual" : "front_load",
    accrualFrequency: "monthly",
    accrualRate: Number(policy.accrualPerMonth ?? 0),
    accrualCap: null,
    carryOverType: Number(policy.carryForwardPercent ?? 0) > 0 ? "percentage" : "none",
    carryOverValue: Number(policy.carryForwardPercent ?? 0) || null,
    carryOverCap: null,
    proRataEnabled: true,
    allowNegativeBalance: false,
    negativeBalanceLimit: null,
  };
}

function mapAdminLeavePolicyPayload(body: any) {
  const isAccrued = body.methodType
    ? String(body.methodType).toLowerCase() === "accrual"
    : Boolean(body.isAccrued);
  const accrualPerMonth =
    body.accrualRate ?? body.accrualPerMonth ?? (body.maxDaysPerYear ? Number(body.maxDaysPerYear) / 12 : 0);

  return {
    ...body,
    isAccrued,
    accrualPerMonth,
    carryForwardPercent:
      body.carryOverType === "percentage"
        ? Number(body.carryOverValue ?? 0)
        : Number(body.carryForwardPercent ?? 0),
    requiresApproval: body.requiresApproval ?? true,
    isPaid: body.isPaid ?? true,
  };
}

function mapLeaveBalanceToAdminLegacy(balance: any) {
  const entitlement = Number(balance.entitlement ?? balance.totalAllocated ?? 0);
  return {
    id: balance.id ?? `${balance.employeeId}:${balance.policyId}:${balance.year}`,
    employeeId: balance.employeeId,
    employeeName: balance.employeeName,
    leaveTypeId: balance.policyId ?? balance.leavePolicyId,
    leaveTypeName: balance.policyName ?? balance.policy?.name,
    year: Number(balance.year ?? new Date().getFullYear()),
    totalAccrued: 0,
    frontLoadedAmount: entitlement,
    used: Number(balance.used ?? 0),
    carriedOver: Number(balance.carriedOver ?? 0),
    forfeited: Number(balance.forfeited ?? 0),
    adjustment: Number(balance.adjustment ?? 0),
  };
}

export class CompatController {
  private async getLinkedEmployeeId(req: AuthRequest): Promise<string | null> {
    if (!req.user?.id || !req.tenantId) return null;
    const user = await prisma.user.findFirst({
      where: {
        id: req.user.id,
        tenantId: req.tenantId,
        isActive: true,
        deletedAt: null,
      },
      select: { employeeId: true },
    });
    return user?.employeeId ?? null;
  }

  private async getLinkedEmployee(req: AuthRequest) {
    const employeeId = await this.getLinkedEmployeeId(req);
    if (!employeeId) return null;

    return prisma.employee.findFirst({
      where: {
        id: employeeId,
        tenantId: req.tenantId!,
        deletedAt: null,
      },
      include: {
        department: { select: { id: true, name: true } },
        shift: { select: { id: true, name: true, startTime: true, endTime: true } },
        user: { select: { id: true, email: true, name: true, firstName: true, lastName: true } },
      },
    });
  }

  private mapMyProfile(employee: any) {
    return {
      id: employee.id,
      employeeId: employee.employeeId,
      firstName: employee.firstName,
      lastName: employee.lastName,
      fullName: `${employee.firstName ?? ""} ${employee.lastName ?? ""}`.trim(),
      email: employee.email ?? employee.user?.email ?? "",
      loginEmail: employee.user?.email ?? "",
      phone: employee.phone ?? "",
      photoUrl: employee.photoUrl ?? "",
      position: employee.position ?? "",
      status: employee.status,
      hireDate: toIsoOrNull(employee.hireDate),
      department: employee.department,
      shift: employee.shift,
      user: employee.user,
      createdAt: employee.createdAt.toISOString(),
      updatedAt: employee.updatedAt.toISOString(),
    };
  }

  /** GET /api/auth/user — legacy session-style current user */
  async getAuthUser(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) return res.status(401).json({ message: "Unauthorized" });

      const user = await userService.getById(userId);
      if (!user) return res.status(404).json({ message: "User not found" });

      const tenant = await prisma.tenant.findUnique({ where: { id: user.tenantId } });
      res.json(mapUser({ ...user, tenant }));
    } catch (error) {
      next(error);
    }
  }

  /** GET /api/stats — dashboard stats (legacy shape) */
  async getStats(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId!;
      const today = new Date().toISOString().split("T")[0];

      const [totalEmployees, todayAttendance] = await Promise.all([
        prisma.employee.count({ where: { tenantId, status: "active", deletedAt: null } }),
        prisma.attendance.findMany({
          where: {
            tenantId,
            workDate: today,
            employee: { deletedAt: null },
          },
        }),
      ]);

      const activeSessions = todayAttendance.filter((a) => a.checkIn && !a.checkOut).length;
      const presentToday = todayAttendance.filter(
        (a) =>
          Boolean(a.checkIn) ||
          a.status === AttendanceStatus.PRESENT ||
          a.status === AttendanceStatus.LATE ||
          a.status === AttendanceStatus.HALF_DAY,
      ).length;
      const absentToday = todayAttendance.filter(
        (a) => a.status === AttendanceStatus.ABSENT && !a.checkIn,
      ).length;

      res.json({
        totalEmployees,
        presentToday,
        absentToday,
        activeSessions,
        onLeaveToday: todayAttendance.filter((a) => a.status === AttendanceStatus.LEAVE || a.status === AttendanceStatus.PAID_LEAVE).length,
        comparison: {
          period: "yesterday",
          label: "vs yesterday",
          presentToday: presentToday,
          absentToday: absentToday,
          totalEmployees,
          activeSessions,
        },
      });
    } catch (error) {
      next(error);
    }
  }

  /** GET /api/settings/company */
  async getCompanySettings(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId!;
      const [settings, tenant] = await Promise.all([
        settingService.getByTenantId(tenantId),
        prisma.tenant.findUnique({ where: { id: tenantId } }),
      ]);
      res.json(mapCompanySettings(settings, tenant?.name));
    } catch (error) {
      next(error);
    }
  }

  /** GET /api/settings/timezone — readable by any authenticated tenant user */
  async getCompanyTimezone(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId!;
      const settings = await settingService.getByTenantId(tenantId);
      res.json({ timezone: settings?.timezone || "Asia/Karachi" });
    } catch (error) {
      next(error);
    }
  }

  /** PUT /api/settings/company/logo — legacy JSON body after object upload */
  async updateCompanyLogo(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId!;
      const { logoURL } = req.body;
      if (!logoURL) {
        return res.status(400).json({ error: "logoURL is required" });
      }

      let objectPath = String(logoURL);
      if (objectPath.startsWith("http")) {
        objectPath = new URL(objectPath).pathname;
      }

      await settingService.updateSettings(tenantId, { logoUrl: objectPath });
      res.status(200).json({ objectPath });
    } catch (error) {
      next(error);
    }
  }

  /** POST /api/photos/upload */
  async uploadPhoto(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const file = (req as AuthRequest & { file?: Express.Multer.File }).file;
      if (!file) {
        return res.status(400).json({ error: "No file uploaded" });
      }
      const tenantId = req.tenantId!;
      const filePath = `/uploads/tenants/${tenantId}/photos/${file.filename}`;
      res.status(200).json({ filePath, url: filePath });
    } catch (error) {
      next(error);
    }
  }

  /** POST /api/documents/upload */
  async uploadDocument(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const file = (req as AuthRequest & { file?: Express.Multer.File }).file;
      if (!file) {
        return res.status(400).json({ error: "No file uploaded" });
      }
      const tenantId = req.tenantId!;
      const filePath = `/uploads/tenants/${tenantId}/documents/${file.filename}`;
      res.status(200).json({ filePath, url: filePath });
    } catch (error) {
      next(error);
    }
  }

  /** POST /api/objects/upload */
  async uploadObject(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const file = (req as AuthRequest & { file?: Express.Multer.File }).file;
      if (!file) {
        return res.status(400).json({ error: "No file uploaded" });
      }
      const tenantId = req.tenantId!;
      const objectPath = `/uploads/tenants/${tenantId}/photos/${file.filename}`;
      await settingService.updateSettings(tenantId, { logoUrl: objectPath });
      res.status(200).json({ objectPath, uploadURL: objectPath });
    } catch (error) {
      next(error);
    }
  }

  /** GET /api/company-holidays — legacy shape (date field, companyId) */
  async getCompanyHolidays(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId!;
      const holidays = await holidayService.getAll(tenantId);
      res.json(holidays.map((h) => mapHolidayToLegacy(h, tenantId)));
    } catch (error) {
      next(error);
    }
  }

  /** POST /api/company-holidays */
  async createCompanyHoliday(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId!;
      const { name, date, isRecurring } = req.body;
      if (!name || !date) {
        return res.status(400).json({ error: "name and date are required" });
      }
      const holiday = await holidayService.create(tenantId, {
        name,
        startDate: date,
        endDate: date,
        isRecurring: isRecurring ?? false,
      });
      res.json(mapHolidayToLegacy(holiday, tenantId));
    } catch (error: any) {
      res.status(400).json({ error: error.message || "Failed to create holiday" });
    }
  }

  /** PUT /api/company-holidays/:id */
  async updateCompanyHoliday(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId!;
      const { name, date, isRecurring } = req.body;
      const holiday = await holidayService.update(tenantId, req.params.id as string, {
        name,
        date,
        isRecurring,
      });
      res.json(mapHolidayToLegacy(holiday, tenantId));
    } catch (error: any) {
      if (error.message === "Holiday not found") {
        return res.status(404).json({ error: error.message });
      }
      res.status(400).json({ error: error.message || "Failed to update holiday" });
    }
  }

  /** DELETE /api/company-holidays/:id */
  async deleteCompanyHoliday(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId!;
      await holidayService.delete(tenantId, req.params.id as string);
      res.json({ success: true });
    } catch (error: any) {
      if (error.message === "Holiday not found") {
        return res.status(404).json({ error: error.message });
      }
      res.status(400).json({ error: error.message || "Failed to delete holiday" });
    }
  }

  /** PUT /api/settings/company */
  async updateCompanySettings(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId!;
      const scopeError = assertLegacyTenantScope(req.body, tenantId);
      if (scopeError) {
        return res.status(403).json({ error: scopeError });
      }

      const updated = await settingService.updateSettings(tenantId, req.body);
      const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
      res.json(mapCompanySettings(updated, tenant?.name));
    } catch (error) {
      next(error);
    }
  }

  /** GET /api/biometric-devices */
  async getBiometricDevices(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const devices = await deviceService.getAll(req.tenantId!);
      res.json(devices.map(mapBiometricDevice));
    } catch (error) {
      next(error);
    }
  }

  /** POST /api/biometric-devices */
  async createBiometricDevice(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId!;
      const scopeError = assertLegacyTenantScope(req.body, tenantId);
      if (scopeError) {
        return res.status(403).json({ error: scopeError });
      }

      const device = await deviceService.create(req.body, tenantId);
      res.status(201).json(mapBiometricDevice(device));
    } catch (error) {
      next(error);
    }
  }

  /** GET /api/user/permissions */
  async getUserPermissions(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const permissions = await getResolvedPermissionKeys(req);
      res.json(permissions);
    } catch (error) {
      next(error);
    }
  }

  /** GET /api/users — plural alias for /api/user/all */
  async getUsers(req: AuthRequest, res: Response, next: NextFunction) {
    return userController.getUsers(req, res, next);
  }

  /** GET /api/employees with legacy shape */
  async getEmployees(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const employees = await employeeService.getAll(req.tenantId!);
      res.json(mapEmployees(employees as Record<string, unknown>[]));
    } catch (error) {
      next(error);
    }
  }

  /** GET /api/reports — alias for hr-stats */
  async getReports(req: AuthRequest, res: Response, next: NextFunction) {
    return reportsController.getStats(req, res, next);
  }

  /** POST /api/device/sync-month — legacy bulk calendar auto-sync */
  async syncMonth(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId!;
      const devices = await prisma.device.findMany({
        where: { tenantId, isActive: true },
      });
      for (const d of devices) {
        zkService.fetchAttendance(d.id).catch(() => undefined);
      }
      res.json({
        success: true,
        message: `Sync started for ${devices.length} device(s)`,
      });
    } catch (error) {
      next(error);
    }
  }

  /** GET /api/device/status — legacy device health */
  async getDeviceStatus(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const devices = await deviceService.getAll(req.tenantId!);
      res.json({
        devices: devices.map((d) => ({
          id: d.id,
          name: d.name,
          isOnline: d.lastOnline
            ? Date.now() - d.lastOnline.getTime() < 5 * 60_000
            : false,
          lastOnline: d.lastOnline,
          syncMode: d.syncMode,
        })),
      });
    } catch (error) {
      next(error);
    }
  }

  /** POST /api/biometric-devices/:id/sync-attendance */
  async syncDeviceAttendance(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;
      zkService.fetchAttendance(id).catch(() => undefined);
      res.json({ success: true, message: "Sync started in background" });
    } catch (error) {
      next(error);
    }
  }

  /** POST /api/admin/reconciliation/run */
  async runReconciliation(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const days = parseInt(String(req.body?.days ?? "7"), 10) || 7;
      const result = await runNightlyReconciliation(req.tenantId!, days);
      res.json({ success: true, ...result });
    } catch (error) {
      next(error);
    }
  }

  /** GET /api/admin/reconciliation/summary */
  async getReconciliationSummary(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const pending = await prisma.rawPunch.count({
        where: { tenantId: req.tenantId!, isProcessed: false },
      });
      res.json({ pendingPunches: pending, status: pending > 0 ? "needs_attention" : "ok" });
    } catch (error) {
      next(error);
    }
  }

  // --- Biometric device manager ---
  async getDeviceDiagnostics(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const data = await deviceManagerService.getDiagnostics(req.tenantId!);
      res.json(data);
    } catch (error) {
      next(error);
    }
  }

  async getEmployeeSyncStatus(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      res.json(await deviceManagerService.getEmployeeSyncStatus(req.tenantId!));
    } catch (error) {
      next(error);
    }
  }

  async addDeviceUser(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      res.json(await deviceManagerService.addUserToDevice(req.tenantId!, req.body));
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  }

  async removeDeviceUser(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      res.json(
        await deviceManagerService.removeUserFromDevice(
          req.tenantId!,
          req.body.userId,
          req.body.deviceId,
        ),
      );
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  }

  async syncUsersFromLogs(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      res.json(await deviceManagerService.syncUsersFromLogs(req.tenantId!));
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  }

  async syncEmployeesFromDevice(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      res.json(await deviceManagerService.syncEmployeesFromDevice(req.tenantId!));
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  }

  async updateBiometricDevice(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId!;
      const scopeError = assertLegacyTenantScope(req.body, tenantId);
      if (scopeError) {
        return res.status(403).json({ error: scopeError });
      }

      const id = req.params.id as string;
      const device = await deviceService.update(id, tenantId, req.body);
      res.json(mapBiometricDevice(device));
    } catch (error: any) {
      if (error.message === "Device not found") {
        return res.status(404).json({ error: error.message });
      }
      next(error);
    }
  }

  async deleteBiometricDevice(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;
      const existing = await prisma.device.findFirst({
        where: { id, tenantId: req.tenantId! },
      });
      if (!existing) return res.status(404).json({ error: "Device not found" });
      await deviceService.delete(id, req.tenantId!);
      res.json({ success: true });
    } catch (error) {
      next(error);
    }
  }

  async testDeviceConnection(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const result = await deviceManagerService.testConnection(
        req.tenantId!,
        req.params.id as string,
      );
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message, message: error.message });
    }
  }

  async getBiometricDeviceStatus(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      res.json(
        await deviceManagerService.getDeviceStatus(
          req.tenantId!,
          req.params.id as string,
        ),
      );
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  }

  async getDeviceSyncLogs(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const limit = parseInt(String(req.query.limit ?? "100"), 10) || 100;
      res.json(
        await deviceManagerService.getSyncLogs(
          req.tenantId!,
          req.params.id as string,
          limit,
        ),
      );
    } catch (error) {
      next(error);
    }
  }

  async downloadDeviceLogsCsv(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const csv = await deviceManagerService.downloadLogsCsv(
        req.tenantId!,
        req.params.id as string,
      );
      res.setHeader("Content-Type", "text/csv");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="device-logs-${req.params.id}.csv"`,
      );
      res.send(csv);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  }

  async uploadDeviceLogs(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const settings = await settingService.getByTenantId(req.tenantId!);
      const tz = settings?.timezone ?? "Asia/Karachi";
      res.json(
        await deviceManagerService.uploadLogs(
          req.tenantId!,
          req.params.id as string,
          req.body.logs ?? [],
          tz,
          { finalize: req.body.finalize !== false },
        ),
      );
    } catch (error: any) {
      res.status(400).json({ error: error.message, errors: error.errors });
    }
  }

  /** POST /api/admin/employees/reconcile-archives — restore attendance wrongly hidden for active employees */
  async reconcileEmployeeArchives(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const result = await restoreActiveEmployeeAttendance(req.tenantId!);
      res.json({ success: true, ...result });
    } catch (error) {
      next(error);
    }
  }

  // --- Admin ops ---
  async getReconciliationReports(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const limit = parseInt(String(req.query.limit ?? "10"), 10) || 10;
      res.json(await attendanceAdminService.getReconciliationReports(req.tenantId!, limit));
    } catch (error) {
      next(error);
    }
  }

  async rebuildAttendance(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      res.json(
        await attendanceAdminService.rebuildAttendance(
          req.tenantId!,
          req.body?.deviceId,
        ),
      );
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  }

  async reprocessAttendance(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      res.json(
        await attendanceAdminService.reprocessLastNDays(
          req.tenantId!,
          req.body?.daysBack ?? 7,
          req.body?.deviceId,
        ),
      );
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  }

  async dedupAttendance(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      res.json(await attendanceAdminService.dedupAttendanceDays(req.tenantId!));
    } catch (error) {
      next(error);
    }
  }

  async fixTimezoneOffset(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      res.json(await attendanceAdminService.fixTimezoneOffset(req.tenantId!));
    } catch (error) {
      next(error);
    }
  }

  /** POST /api/admin/attendance/repair-device-timestamps — fix UTC-server wall-clock ingest bug */
  async repairDeviceWallClockTimestamps(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const daysBack = parseInt(String(req.body?.daysBack ?? 30), 10) || 30;
      const apply =
        req.body?.dryRun === false ||
        req.body?.dryRun === "false" ||
        req.body?.confirm === true ||
        req.body?.confirm === "true";
      res.json(
        await attendanceAdminService.repairDeviceWallClockTimestamps(req.tenantId!, {
          daysBack,
          dryRun: !apply,
        }),
      );
    } catch (error) {
      next(error);
    }
  }

  async getUnmappedDeviceUsers(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      res.json(await attendanceAdminService.getUnmappedDeviceUsers(req.tenantId!));
    } catch (error) {
      next(error);
    }
  }

  async getMappingConflicts(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      res.json(await attendanceAdminService.getMappingConflicts(req.tenantId!));
    } catch (error) {
      next(error);
    }
  }

  async mapDeviceUser(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      res.json(
        await attendanceAdminService.mapEmployeeBiometric(
          req.tenantId!,
          req.params.employeeId as string,
          req.body.biometricId,
        ),
      );
    } catch (error: any) {
      if (error.status === 409) {
        return res.status(409).json({
          error: error.message,
          conflictingEmployee: error.conflictingEmployee,
        });
      }
      res.status(400).json({ error: error.message });
    }
  }

  async getDeviceMappingStats(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      res.json(await attendanceAdminService.getMappingStats(req.tenantId!));
    } catch (error) {
      next(error);
    }
  }

  async reprocessDeviceMapping(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const start = req.body.startDate ?? "2026-02-14";
      const end = req.body.endDate ?? "2026-02-16";
      res.json(
        await attendanceAdminService.reprocessMappingRange(
          req.tenantId!,
          start,
          end,
          req.body.deviceId,
        ),
      );
    } catch (error) {
      next(error);
    }
  }

  async reprocessDevice(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      res.json(
        await attendanceAdminService.reprocessDevice(
          req.tenantId!,
          req.params.id as string,
        ),
      );
    } catch (error) {
      next(error);
    }
  }

  async getRejections(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const hoursBack = parseInt(String(req.query.hoursBack ?? "24"), 10) || 24;
      const limit = parseInt(String(req.query.limit ?? "100"), 10) || 100;
      res.json(
        await punchRejectionService.getRejections(
          req.tenantId!,
          hoursBack,
          limit,
          req.query.reason as string | undefined,
        ),
      );
    } catch (error) {
      next(error);
    }
  }

  async getRejectionStats(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const hoursBack = parseInt(String(req.query.hoursBack ?? "24"), 10) || 24;
      res.json(await punchRejectionService.getRejectionStats(req.tenantId!, hoursBack));
    } catch (error) {
      next(error);
    }
  }

  async getAlerts(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const limit = parseInt(String(req.query.limit ?? "50"), 10) || 50;
      res.json(await punchRejectionService.getAlerts(req.tenantId!, limit));
    } catch (error) {
      next(error);
    }
  }

  async acknowledgeAlert(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const result = await punchRejectionService.acknowledgeAlert(
        req.params.alertId as string,
        req.tenantId!,
      );
      if (!result) return res.status(404).json({ error: "Alert not found" });
      res.json(result);
    } catch (error) {
      next(error);
    }
  }

  async autoCloseSessions(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      res.json(await attendanceAdminService.autoCloseSessions(req.tenantId!));
    } catch (error) {
      next(error);
    }
  }

  async inactivityCheck(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId!;
      const scopeError = assertLegacyTenantScope(req.body ?? {}, tenantId);
      if (scopeError) {
        return res.status(403).json({ error: scopeError });
      }
      res.json(await attendanceAdminService.inactivityCheck(tenantId));
    } catch (error) {
      next(error);
    }
  }

  // --- Employee self-service: profile, company info, and tasks ---
  async getMyProfile(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const employee = await this.getLinkedEmployee(req);
      if (!employee) {
        return res.status(400).json({ error: "Current user is not linked to an employee profile" });
      }

      res.json(this.mapMyProfile(employee));
    } catch (error) {
      next(error);
    }
  }

  async updateMyProfile(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const employee = await this.getLinkedEmployee(req);
      if (!employee) {
        return res.status(400).json({ error: "Current user is not linked to an employee profile" });
      }

      const employeeData: Record<string, unknown> = {};
      if (typeof req.body.firstName === "string") employeeData.firstName = req.body.firstName.trim();
      if (typeof req.body.lastName === "string") employeeData.lastName = req.body.lastName.trim();
      if (typeof req.body.email === "string") employeeData.email = req.body.email.trim() || null;
      if (typeof req.body.phone === "string") employeeData.phone = req.body.phone.trim() || null;
      if (typeof req.body.photoUrl === "string") employeeData.photoUrl = req.body.photoUrl.trim() || null;

      const nextFirstName = String(employeeData.firstName ?? employee.firstName);
      const nextLastName = String(employeeData.lastName ?? employee.lastName);

      const [updated] = await prisma.$transaction([
        prisma.employee.update({
          where: { id: employee.id },
          data: employeeData,
          include: {
            department: { select: { id: true, name: true } },
            shift: { select: { id: true, name: true, startTime: true, endTime: true } },
            user: { select: { id: true, email: true, name: true, firstName: true, lastName: true } },
          },
        }),
        prisma.user.updateMany({
          where: {
            id: req.user!.id,
            tenantId: req.tenantId!,
            employeeId: employee.id,
            deletedAt: null,
          },
          data: {
            firstName: nextFirstName,
            lastName: nextLastName,
            name: `${nextFirstName} ${nextLastName}`.trim(),
          },
        }),
      ]);

      res.json(this.mapMyProfile(updated));
    } catch (error: any) {
      res.status(400).json({ error: error.message || "Failed to update profile" });
    }
  }

  async getMyHolidays(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const year = Number(req.query.year ?? new Date().getFullYear());
      const start = new Date(Date.UTC(year, 0, 1));
      const end = new Date(Date.UTC(year + 1, 0, 1));
      const upcoming = String(req.query.upcoming ?? "false") === "true";
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const holidays = await prisma.holiday.findMany({
        where: {
          tenantId: req.tenantId!,
          OR: upcoming
            ? [{ startDate: { gte: today } }, { isRecurring: true }]
            : [{ startDate: { gte: start, lt: end } }, { isRecurring: true }],
        },
        orderBy: [{ startDate: "asc" }, { name: "asc" }],
      });

      res.json(
        holidays.map((holiday) => ({
          id: holiday.id,
          name: holiday.name,
          startDate: holiday.startDate.toISOString(),
          endDate: toIsoOrNull(holiday.endDate),
          isRecurring: holiday.isRecurring,
        })),
      );
    } catch (error) {
      next(error);
    }
  }

  async getMyDirectory(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
      const departmentId = typeof req.query.departmentId === "string" ? req.query.departmentId : undefined;
      const where: any = {
        tenantId: req.tenantId!,
        status: "active",
        deletedAt: null,
        ...(departmentId ? { departmentId } : {}),
      };

      if (q) {
        where.OR = [
          { employeeId: { contains: q, mode: "insensitive" } },
          { firstName: { contains: q, mode: "insensitive" } },
          { lastName: { contains: q, mode: "insensitive" } },
          { email: { contains: q, mode: "insensitive" } },
          { position: { contains: q, mode: "insensitive" } },
        ];
      }

      const employees = await prisma.employee.findMany({
        where,
        include: {
          department: { select: { id: true, name: true } },
          shift: { select: { id: true, name: true } },
        },
        orderBy: [{ department: { name: "asc" } }, { firstName: "asc" }, { lastName: "asc" }],
      });

      res.json(
        employees.map((employee) => ({
          id: employee.id,
          employeeId: employee.employeeId,
          firstName: employee.firstName,
          lastName: employee.lastName,
          fullName: `${employee.firstName ?? ""} ${employee.lastName ?? ""}`.trim(),
          email: employee.email ?? "",
          phone: employee.phone ?? "",
          photoUrl: employee.photoUrl ?? "",
          position: employee.position ?? "",
          department: employee.department,
          shift: employee.shift,
        })),
      );
    } catch (error) {
      next(error);
    }
  }

  async getMyOrgChart(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const departments = await prisma.department.findMany({
        where: {
          tenantId: req.tenantId!,
          isActive: true,
        },
        include: {
          employees: {
            where: { status: "active", deletedAt: null },
            select: {
              id: true,
              employeeId: true,
              firstName: true,
              lastName: true,
              email: true,
              phone: true,
              photoUrl: true,
              position: true,
            },
            orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
          },
        },
        orderBy: { name: "asc" },
      });

      res.json(
        departments.map((department) => ({
          id: department.id,
          name: department.name,
          employees: department.employees.map((employee) => ({
            ...employee,
            fullName: `${employee.firstName ?? ""} ${employee.lastName ?? ""}`.trim(),
          })),
        })),
      );
    } catch (error) {
      next(error);
    }
  }

  async getMyAnnouncements(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const now = new Date();
      const limit = Math.min(Number(req.query.limit ?? 50) || 50, 100);
      const announcements = await (prisma as any).announcement.findMany({
        where: {
          tenantId: req.tenantId!,
          isPublished: true,
          publishedAt: { lte: now },
          audience: { in: ["all", "employees"] },
          OR: [{ expiresAt: null }, { expiresAt: { gte: now } }],
        },
        orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
        take: limit,
      });

      res.json(
        announcements.map((announcement: any) => ({
          id: announcement.id,
          title: announcement.title,
          body: announcement.body,
          audience: announcement.audience,
          publishedAt: announcement.publishedAt.toISOString(),
          expiresAt: toIsoOrNull(announcement.expiresAt),
          createdAt: announcement.createdAt.toISOString(),
        })),
      );
    } catch (error) {
      next(error);
    }
  }

  async getMyTasks(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const employeeId = await this.getLinkedEmployeeId(req);
      if (!employeeId) {
        return res.status(400).json({ error: "Current user is not linked to an employee profile" });
      }

      const tasks = await (prisma as any).task.findMany({
        where: {
          tenantId: req.tenantId!,
          assignedEmployeeId: employeeId,
        },
        orderBy: [{ status: "asc" }, { dueDate: "asc" }, { createdAt: "desc" }],
      });

      res.json(tasks.map((task: any) => ({
        ...task,
        status: normalizeTaskStatus(task.status),
        dueDate: toIsoOrNull(task.dueDate),
        completedAt: toIsoOrNull(task.completedAt),
        createdAt: task.createdAt.toISOString(),
        updatedAt: task.updatedAt.toISOString(),
      })));
    } catch (error) {
      next(error);
    }
  }

  async createMyTask(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const employeeId = await this.getLinkedEmployeeId(req);
      if (!employeeId) {
        return res.status(400).json({ error: "Current user is not linked to an employee profile" });
      }

      const task = await (prisma as any).task.create({
        data: {
          tenantId: req.tenantId!,
          assignedEmployeeId: employeeId,
          createdByUserId: req.user!.id,
          title: String(req.body.title).trim(),
          description: req.body.description ? String(req.body.description).trim() : null,
          priority: req.body.priority ?? "normal",
          dueDate: req.body.dueDate ? new Date(req.body.dueDate) : null,
        },
      });

      res.status(201).json({
        ...task,
        status: normalizeTaskStatus(task.status),
        dueDate: toIsoOrNull(task.dueDate),
        completedAt: toIsoOrNull(task.completedAt),
        createdAt: task.createdAt.toISOString(),
        updatedAt: task.updatedAt.toISOString(),
      });
    } catch (error: any) {
      res.status(400).json({ error: error.message || "Failed to create task" });
    }
  }

  async updateMyTask(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const employeeId = await this.getLinkedEmployeeId(req);
      if (!employeeId) {
        return res.status(400).json({ error: "Current user is not linked to an employee profile" });
      }

      const existing = await (prisma as any).task.findFirst({
        where: {
          id: String(req.params.id),
          tenantId: req.tenantId!,
          assignedEmployeeId: employeeId,
        },
      });
      if (!existing) {
        return res.status(404).json({ error: "Task not found" });
      }

      const data: Record<string, unknown> = {};
      if (typeof req.body.title === "string") data.title = req.body.title.trim();
      if (typeof req.body.description === "string") data.description = req.body.description.trim() || null;
      if (typeof req.body.priority === "string") data.priority = req.body.priority;
      if (typeof req.body.status === "string") {
        data.status = req.body.status;
        data.completedAt = req.body.status === "done" ? new Date() : null;
      }
      if (Object.prototype.hasOwnProperty.call(req.body, "dueDate")) {
        data.dueDate = req.body.dueDate ? new Date(req.body.dueDate) : null;
      }

      const task = await (prisma as any).task.update({
        where: { id: existing.id },
        data,
      });

      res.json({
        ...task,
        status: normalizeTaskStatus(task.status),
        dueDate: toIsoOrNull(task.dueDate),
        completedAt: toIsoOrNull(task.completedAt),
        createdAt: task.createdAt.toISOString(),
        updatedAt: task.updatedAt.toISOString(),
      });
    } catch (error: any) {
      res.status(400).json({ error: error.message || "Failed to update task" });
    }
  }

  async deleteMyTask(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const employeeId = await this.getLinkedEmployeeId(req);
      if (!employeeId) {
        return res.status(400).json({ error: "Current user is not linked to an employee profile" });
      }

      const existing = await (prisma as any).task.findFirst({
        where: {
          id: String(req.params.id),
          tenantId: req.tenantId!,
          assignedEmployeeId: employeeId,
        },
      });
      if (!existing) {
        return res.status(404).json({ error: "Task not found" });
      }

      await (prisma as any).task.delete({ where: { id: existing.id } });
      res.json({ success: true, deletedId: existing.id });
    } catch (error) {
      next(error);
    }
  }

  // --- My attendance ---
  async getMyAttendance(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const user = await userService.getById(req.user!.id);
      if (!user?.employeeId) {
        return res.status(400).json({ error: "No employee linked to this user" });
      }
      const month = req.query.month
        ? parseInt(String(req.query.month), 10)
        : undefined;
      const year = req.query.year
        ? parseInt(String(req.query.year), 10)
        : undefined;
      const startDate = req.query.startDate
        ? new Date(String(req.query.startDate))
        : undefined;
      const endDate = req.query.endDate
        ? new Date(String(req.query.endDate))
        : undefined;

      const settings = await settingService.getByTenantId(req.tenantId!);
      const records = await getMyAttendance(req.tenantId!, user.employeeId, {
        month,
        year,
        startDate,
        endDate,
        timezone: settings?.timezone,
      });
      res.json(records);
    } catch (error) {
      next(error);
    }
  }

  /** GET /api/my/payroll — employee self-service salary history */
  async getMyPayroll(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const user = await userService.getById(req.user!.id);
      if (!user?.employeeId) {
        return res.status(400).json({ error: "No employee linked to this user" });
      }

      const year =
        parseInt(String(req.query.year), 10) || new Date().getFullYear();
      const payrollService = new PayrollService();
      const entries = await payrollService.listEmployeePayslips(
        req.tenantId!,
        user.employeeId,
        year,
      );

      res.json(entries);
    } catch (error) {
      next(error);
    }
  }

  /** GET /api/my/salary-slip/:id/pdf — download salary slip PDF */
  async getMySalarySlipPdf(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const user = await userService.getById(req.user!.id);
      if (!user?.employeeId) {
        return res.status(400).json({ error: "No employee linked to this user" });
      }

      const payrollId = String(req.params.id);
      const payrollService = new PayrollService();
      const pdf = await payrollService.generateSalarySlipPdf(
        req.tenantId!,
        payrollId,
        user.employeeId,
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

  /** GET /api/employee-loans */
  async getEmployeeLoans(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { employeeId, loanType, archived } = req.query;
      const archivedFilter =
        archived === "true" ? true : archived === "false" ? false : false;
      const loans = await loanService.getAll(req.tenantId!, {
        employeeId: employeeId ? String(employeeId) : undefined,
        loanType: loanType ? String(loanType) : undefined,
        archived: archivedFilter,
      });
      res.json(loans);
    } catch (error) {
      next(error);
    }
  }

  /** POST /api/employee-loans */
  async createEmployeeLoan(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { employeeId, loanType, totalAmount, monthlyDeduction, startDate, notes } =
        req.body;

      if (!employeeId || !loanType || totalAmount == null || !monthlyDeduction || !startDate) {
        return res.status(400).json({
          error: "employeeId, loanType, totalAmount, monthlyDeduction, and startDate are required",
        });
      }

      const loan = await loanService.create(req.tenantId!, {
        employeeId: String(employeeId),
        loanType: String(loanType).toLowerCase() === "advance" ? "advance" : "loan",
        totalAmount: Number(totalAmount),
        monthlyDeduction: Number(monthlyDeduction),
        startDate: String(startDate),
        notes: notes ? String(notes) : undefined,
      });

      res.json(loan);
    } catch (error: any) {
      if (error.message === "Employee not found") {
        return res.status(404).json({ error: error.message });
      }
      res.status(400).json({ error: error.message || "Failed to create loan" });
    }
  }

  /** PATCH /api/employee-loans/:id */
  async updateEmployeeLoan(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;
      const loan = await loanService.update(req.tenantId!, id, req.body);
      res.json(loan);
    } catch (error: any) {
      if (error.message === "Loan not found") {
        return res.status(404).json({ error: error.message });
      }
      res.status(400).json({ error: error.message || "Failed to update loan" });
    }
  }

  /** PATCH /api/employee-loans/:id/archive */
  async archiveEmployeeLoan(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;
      const loan = await loanService.archive(req.tenantId!, id);
      res.json(loan);
    } catch (error: any) {
      if (error.message === "Loan not found") {
        return res.status(404).json({ error: error.message });
      }
      res.status(400).json({ error: error.message || "Failed to archive loan" });
    }
  }

  /** PATCH /api/employee-loans/:id/restore */
  async restoreEmployeeLoan(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;
      const loan = await loanService.restore(req.tenantId!, id);
      res.json(loan);
    } catch (error: any) {
      if (error.message === "Loan not found") {
        return res.status(404).json({ error: error.message });
      }
      res.status(400).json({ error: error.message || "Failed to restore loan" });
    }
  }

  /** DELETE /api/employee-loans/:id */
  async deleteEmployeeLoan(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;
      await loanService.delete(req.tenantId!, id);
      res.json({ success: true });
    } catch (error: any) {
      if (error.message === "Loan not found") {
        return res.status(404).json({ error: error.message });
      }
      next(error);
    }
  }

  /** GET /api/leave-types — legacy leave type list */
  async getLeaveTypes(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId!;
      const policies = await prisma.leavePolicy.findMany({
        where: { tenantId },
        orderBy: { createdAt: "desc" },
      });
      res.json(policies.map((policy) => mapLeavePolicyToLegacy(policy, tenantId)));
    } catch (error) {
      next(error);
    }
  }

  /** GET /api/my/leave-types — employee self-service leave types */
  async getMyLeaveTypes(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId!;
      const policies = await leaveService.getLeavePolicies(tenantId);
      res.json(policies.map((policy) => mapLeavePolicyToLegacy(policy, tenantId)));
    } catch (error) {
      next(error);
    }
  }

  /** GET /api/my/leave-balance — employee self-service balance */
  async getMyLeaveBalance(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const employeeId = await this.getLinkedEmployeeId(req);
      if (!employeeId) {
        return res.status(400).json({ error: "Current user is not linked to an employee profile" });
      }

      const year = Number(req.query.year ?? new Date().getFullYear());
      const balances = await leaveService.getEmployeeBalance(req.tenantId!, employeeId, year);
      res.json(
        balances.map((b: any) => ({
          leaveTypeId: b.policyId,
          leaveTypeName: b.policyName,
          total: Number(b.entitlement ?? 0),
          used: Number(b.used ?? 0),
          remaining: Number(b.remaining ?? 0),
          carriedOver: Number(b.carriedOver ?? 0),
          accrued: Number(b.accrued ?? 0),
          frontLoaded: Number(b.frontLoaded ?? b.entitlement ?? 0),
          adjustment: Number(b.adjustment ?? 0),
          forfeited: Number(b.forfeited ?? 0),
        })),
      );
    } catch (error) {
      next(error);
    }
  }

  /** GET /api/my/leave-requests — employee self-service request history */
  async getMyLeaveRequests(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const employeeId = await this.getLinkedEmployeeId(req);
      if (!employeeId) {
        return res.status(400).json({ error: "Current user is not linked to an employee profile" });
      }

      const result = await leaveService.getLeaveApplications(req.tenantId!, {
        employeeId,
        year: req.query.year,
        limit: 100,
      });
      res.json((result.data ?? []).map(mapLeaveApplicationToLegacy));
    } catch (error) {
      next(error);
    }
  }

  /** POST /api/my/leave-requests — employee self-service apply */
  async createMyLeaveRequest(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const employeeId = await this.getLinkedEmployeeId(req);
      if (!employeeId) {
        return res.status(400).json({ error: "Current user is not linked to an employee profile" });
      }

      const startDate = new Date(req.body.startDate);
      const endDate = new Date(req.body.endDate);
      if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
        return res.status(400).json({ error: "Invalid leave date range" });
      }

      const leave = await leaveService.applyLeave({
        tenantId: req.tenantId!,
        employeeId,
        leavePolicyId: req.body.leaveTypeId ?? req.body.leavePolicyId,
        startDate,
        endDate,
        reason: req.body.notes ?? req.body.reason ?? null,
        reviewedByUserId: req.user?.id,
      });

      res.status(201).json(mapLeaveApplicationToLegacy(leave));
    } catch (error) {
      next(error);
    }
  }

  /** DELETE /api/my/leave-requests/:id — cancel pending own request */
  async cancelMyLeaveRequest(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const employeeId = await this.getLinkedEmployeeId(req);
      if (!employeeId) {
        return res.status(400).json({ error: "Current user is not linked to an employee profile" });
      }

      const result = await leaveService.cancelPendingLeave(
        req.tenantId!,
        String(req.params.id),
        employeeId,
      );
      res.json(result);
    } catch (error) {
      next(error);
    }
  }

  /** GET /api/admin/leave-requests — legacy admin request queue */
  async getAdminLeaveRequests(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const filters: Record<string, unknown> = {
        ...req.query,
        limit: req.query.limit ?? 100,
      };
      if (typeof filters.status === "string") {
        filters.status = String(filters.status).toUpperCase();
      }

      const result = await leaveService.getLeaveApplications(req.tenantId!, filters);
      res.json((result.data ?? []).map(mapLeaveApplicationToLegacy));
    } catch (error) {
      next(error);
    }
  }

  /** GET /api/my/team/today-status — today's attendance for manager direct reports */
  async getMyTeamTodayStatus(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const managerEmployeeId = await this.getLinkedEmployeeId(req);
      if (!managerEmployeeId) {
        return res.status(400).json({ error: "Current user is not linked to an employee profile" });
      }

      const result = await getTeamAttendanceToday(req.tenantId!, managerEmployeeId);
      res.json(result);
    } catch (error) {
      next(error);
    }
  }

  /** GET /api/my/team/leave-requests — manager queue for direct-report leave requests */
  async getMyTeamLeaveRequests(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const managerEmployeeId = await this.getLinkedEmployeeId(req);
      if (!managerEmployeeId) {
        return res.status(400).json({ error: "Current user is not linked to an employee profile" });
      }

      const filters: Record<string, unknown> = {
        ...req.query,
        limit: req.query.limit ?? 100,
      };
      if (typeof filters.status === "string") {
        filters.status = String(filters.status).toUpperCase();
      }

      const result = await leaveService.getTeamLeaveApplications(
        req.tenantId!,
        managerEmployeeId,
        filters,
      );
      res.json((result.data ?? []).map(mapLeaveApplicationToLegacy));
    } catch (error) {
      next(error);
    }
  }

  /** PATCH /api/my/team/leave-requests/:id/status — manager approve/reject for own team */
  async updateMyTeamLeaveRequestStatus(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const managerEmployeeId = await this.getLinkedEmployeeId(req);
      if (!managerEmployeeId) {
        return res.status(400).json({ error: "Current user is not linked to an employee profile" });
      }

      const status = String(req.body.status ?? "").toUpperCase();
      if (!["APPROVED", "REJECTED"].includes(status)) {
        return res.status(400).json({ error: "Invalid leave status" });
      }

      const leave = await leaveService.updateLeaveStatus(
        String(req.params.id),
        req.tenantId!,
        status,
        {
          reviewedByUserId: req.user?.id,
          reviewerEmployeeId: managerEmployeeId,
          approvalComment: req.body.approvalComment ?? req.body.rejectedReason ?? null,
        },
      );
      res.json(mapLeaveApplicationToLegacy(leave));
    } catch (error) {
      next(error);
    }
  }

  /** PATCH /api/admin/leave-requests/:id/status — approve/reject legacy request */
  async updateAdminLeaveRequestStatus(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const status = String(req.body.status ?? "").toUpperCase();
      if (!["APPROVED", "REJECTED", "PENDING"].includes(status)) {
        return res.status(400).json({ error: "Invalid leave status" });
      }

      const leave = await leaveService.updateLeaveStatus(
        String(req.params.id),
        req.tenantId!,
        status,
        {
          reviewedByUserId: req.user?.id,
          isAdminOverride: true,
          approvalComment: req.body.approvalComment ?? req.body.rejectedReason ?? null,
        },
      );
      res.json(mapLeaveApplicationToLegacy(leave));
    } catch (error) {
      next(error);
    }
  }

  /** GET /api/leave-policies — admin policy list used by legacy UI */
  async getLeavePolicies(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId!;
      const policies = await prisma.leavePolicy.findMany({
        where: { tenantId },
        orderBy: { createdAt: "desc" },
      });
      res.json(policies.map((policy) => mapLeavePolicyToAdminLegacy(policy, tenantId)));
    } catch (error) {
      next(error);
    }
  }

  /** POST /api/leave-policies — admin policy create used by legacy UI */
  async createLeavePolicy(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId!;
      const scopeError = assertLegacyTenantScope(req.body, tenantId);
      if (scopeError) {
        return res.status(403).json({ error: scopeError });
      }
      if (!req.body.name) {
        return res.status(400).json({ error: "Policy name is required" });
      }

      const policy = await leaveService.createLeavePolicy(
        tenantId,
        mapAdminLeavePolicyPayload(req.body),
      );
      res.status(201).json(mapLeavePolicyToAdminLegacy(policy, tenantId));
    } catch (error: any) {
      res.status(400).json({ error: error.message || "Failed to create leave policy" });
    }
  }

  /** PATCH /api/leave-policies/:id — admin policy update used by legacy UI */
  async updateLeavePolicy(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId!;
      const scopeError = assertLegacyTenantScope(req.body, tenantId);
      if (scopeError) {
        return res.status(403).json({ error: scopeError });
      }

      const policy = await leaveService.updateLeavePolicy(
        String(req.params.id),
        tenantId,
        mapAdminLeavePolicyPayload(req.body),
      );
      res.json(mapLeavePolicyToAdminLegacy(policy, tenantId));
    } catch (error: any) {
      if (error.message === "Leave type not found") {
        return res.status(404).json({ error: "Leave policy not found" });
      }
      res.status(400).json({ error: error.message || "Failed to update leave policy" });
    }
  }

  /** DELETE /api/leave-policies/:id — admin policy delete used by legacy UI */
  async deleteLeavePolicy(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      await leaveService.deleteLeavePolicy(String(req.params.id), req.tenantId!);
      res.json({ success: true });
    } catch (error: any) {
      if (error.message === "Leave type not found") {
        return res.status(404).json({ error: "Leave policy not found" });
      }
      res.status(500).json({ error: error.message || "Failed to delete leave policy" });
    }
  }

  /** GET /api/admin/leave-balances — admin balance list used by legacy UI */
  async getAdminLeaveBalances(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const year = Number(req.query.year ?? new Date().getFullYear());
      const page = Number(req.query.page ?? 1);
      const limit = Number(req.query.limit ?? 100);
      const result = await leaveService.getAllEmployeeBalances(req.tenantId!, year, page, limit);
      res.json((result.data ?? []).map(mapLeaveBalanceToAdminLegacy));
    } catch (error) {
      next(error);
    }
  }

  /** POST /api/admin/leave-balances/adjust — admin balance adjustment used by legacy UI */
  async adjustAdminLeaveBalance(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId!;
      const employeeInput = String(req.body.employeeId ?? "").trim();
      const leavePolicyId = String(req.body.leavePolicyId ?? req.body.leaveTypeId ?? "").trim();
      const adjustmentAmount = Number(req.body.adjustmentAmount ?? req.body.adjustment);
      const year = Number(req.body.year ?? new Date().getFullYear());

      if (!employeeInput || !leavePolicyId || !year || Number.isNaN(adjustmentAmount)) {
        return res.status(400).json({ error: "Employee, leave type, year, and adjustment are required" });
      }

      const employee = await prisma.employee.findFirst({
        where: {
          tenantId,
          deletedAt: null,
          OR: [{ id: employeeInput }, { employeeId: employeeInput }],
        },
        select: { id: true },
      });
      if (!employee) {
        return res.status(404).json({ error: "Employee not found" });
      }

      const updated = await leaveService.adjustBalance(tenantId, {
        employeeId: employee.id,
        leavePolicyId,
        year,
        adjustmentAmount,
      });

      res.json({
        success: true,
        data: mapLeaveBalanceToAdminLegacy({
          id: updated.id,
          employeeId: updated.employeeId,
          policyId: updated.leavePolicyId,
          year: updated.year,
          entitlement: updated.totalAllocated,
          used: updated.used,
        }),
      });
    } catch (error: any) {
      res.status(400).json({ error: error.message || "Failed to adjust leave balance" });
    }
  }

  /** GET /api/leave-settings-audit — no persisted audit table yet */
  async getLeaveSettingsAudit(_req: AuthRequest, res: Response) {
    res.json([]);
  }

  /** POST /api/leave-types */
  async createLeaveType(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId!;
      const scopeError = assertLegacyTenantScope(req.body, tenantId);
      if (scopeError) {
        return res.status(403).json({ error: scopeError });
      }

      const { name } = req.body;
      if (!name) {
        return res.status(400).json({ error: "Leave type name is required" });
      }

      const policy = await leaveService.createLeavePolicy(tenantId, req.body);
      res.status(201).json(mapLeavePolicyToLegacy(policy, tenantId));
    } catch (error: any) {
      res.status(400).json({ error: error.message || "Failed to create leave type" });
    }
  }

  /** PATCH /api/leave-types/:id */
  async updateLeaveType(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId!;
      const scopeError = assertLegacyTenantScope(req.body, tenantId);
      if (scopeError) {
        return res.status(403).json({ error: scopeError });
      }

      const id = req.params.id as string;
      const updated = await leaveService.updateLeavePolicy(id, tenantId, req.body);
      res.json(mapLeavePolicyToLegacy(updated, tenantId));
    } catch (error: any) {
      if (error.message === "Leave type not found") {
        return res.status(404).json({ error: error.message });
      }
      res.status(400).json({ error: error.message || "Failed to update leave type" });
    }
  }

  /** DELETE /api/leave-types/:id */
  async deleteLeaveType(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId!;
      const id = req.params.id as string;
      await leaveService.deleteLeavePolicy(id, tenantId);
      res.json({ success: true });
    } catch (error: any) {
      if (error.message === "Leave type not found") {
        return res.status(404).json({ error: error.message });
      }
      res.status(500).json({ error: error.message || "Failed to delete leave type" });
    }
  }

  /** GET /api/system/online-users — tenant-scoped; never accepts tenantId from client */
  async getOnlineUsers(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.user?.tenantId;
      if (!tenantId || req.tenantId !== tenantId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const snapshot = await getOnlineUsersSnapshot(tenantId);
      res.json(snapshot);
    } catch (error) {
      next(error);
    }
  }

  /** GET /api/system/super-admins/current */
  async getCurrentSuperAdmin(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });

      const user = await prisma.user.findUnique({
        where: { id: userId },
        include: { tenant: true },
      });
      if (!user) {
        return res.status(403).json({ error: "Forbidden: User not found" });
      }

      if (!isSuperAdminRole(user.role)) {
        return res.status(403).json({ error: "Forbidden: Super Admin access required" });
      }

      res.json([
        {
          ...mapUser(user),
          companyName: user.tenant?.name ?? "Unknown Company",
          createdAt: user.createdAt.toISOString(),
        },
      ]);
    } catch (error) {
      next(error);
    }
  }

  /** DELETE /api/system/super-admins/current */
  async deleteCurrentSuperAdmin(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });

      const user = await prisma.user.findUnique({ where: { id: userId } });
      if (!user) {
        return res.status(403).json({ error: "Forbidden: User not found" });
      }

      if (!isSuperAdminRole(user.role)) {
        return res.status(403).json({ error: "Forbidden: Super Admin access required" });
      }

      if (!user.tenantId) {
        return res.status(400).json({ error: "User is not associated with a company" });
      }

      await deleteTenantAndAllData(user.tenantId);

      res.clearCookie("auth_token", {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
      });

      res.json({ success: true, message: "Account and company deleted successfully" });
    } catch (error) {
      next(error);
    }
  }

  async getNotifications(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const page = parseInt(String(req.query.page ?? "1"), 10) || 1;
      const limit = parseInt(String(req.query.limit ?? "50"), 10) || 50;
      const includeSystemBroadcasts = isSuperAdminRole(req.user?.role);
      const result = await listNotifications(
        req.tenantId!,
        req.user?.id,
        page,
        limit,
        includeSystemBroadcasts,
      );
      res.json(result);
    } catch (error) {
      next(error);
    }
  }

  async getNotificationUnreadCount(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const includeSystemBroadcasts = isSuperAdminRole(req.user?.role);
      const result = await unreadNotificationCount(
        req.tenantId!,
        req.user?.id,
        includeSystemBroadcasts,
      );
      res.json(result);
    } catch (error) {
      next(error);
    }
  }

  async markNotificationsRead(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
      const includeSystemBroadcasts = isSuperAdminRole(req.user?.role);
      const result = await markNotificationsRead(
        req.tenantId!,
        req.user?.id,
        ids,
        includeSystemBroadcasts,
      );
      res.json(result);
    } catch (error) {
      next(error);
    }
  }

  async markAllNotificationsRead(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const includeSystemBroadcasts = isSuperAdminRole(req.user?.role);
      const result = await markAllNotificationsRead(
        req.tenantId!,
        req.user?.id,
        includeSystemBroadcasts,
      );
      res.json(result);
    } catch (error) {
      next(error);
    }
  }

  async clearNotifications(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String).filter(Boolean) : [];
      const includeSystemBroadcasts = isSuperAdminRole(req.user?.role);
      const result = await clearNotifications(
        req.tenantId!,
        req.user?.id,
        ids,
        includeSystemBroadcasts,
      );
      res.json(result);
    } catch (error) {
      next(error);
    }
  }

  async clearAllNotifications(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const includeSystemBroadcasts = isSuperAdminRole(req.user?.role);
      const result = await clearAllNotifications(
        req.tenantId!,
        req.user?.id,
        includeSystemBroadcasts,
      );
      res.json(result);
    } catch (error) {
      next(error);
    }
  }

  async streamNotifications(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      notificationEvents.subscribe(
        req.tenantId!,
        req.user?.id,
        isSuperAdminRole(req.user?.role),
        res,
      );
    } catch (error) {
      next(error);
    }
  }
}
