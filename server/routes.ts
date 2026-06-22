import type { Express } from "express";
import express from "express";
import { createServer, type Server } from "http";
import * as crypto from "crypto";
import { formatInTimeZone, fromZonedTime, toZonedTime } from "date-fns-tz";
import { getDateKey, type DateKey } from "./utils/date-key";
import {
  storage,
  RawAttendanceLogModel,
  type RawAttendanceLogDoc,
  EmployeeModel,
  EmployeeLoanModel,
  EmployeeLeaveModel,
  getTodayStats
} from "./storage";
import { companyService } from "./modules/companies/service";
import { zktecoService } from "./services/zkteco-service";
import { setupAuth, isAuthenticated } from "./auth";
import { z } from "zod";
import type { InsertEmployee } from "@shared/schema";
import {
  insertEmployeeSchema,
  insertDepartmentSchema,
  insertShiftSchema,
  insertAttendanceRecordSchema,
  insertCompanySettingsSchema,
  insertBiometricDeviceSchema,
  insertEmployeeLoanSchema,
} from "@shared/schema";
import {
  extractClientIP,
  testBiometricConnection,
  syncAttendanceLogs,
} from "./services/biometric-device-service";
import { ObjectStorageService, ObjectNotFoundError } from "./objectStorage";
import { ObjectPermission } from "./objectAcl";
import { getUserPermissions, formatPermission } from "./permissions";
import { emailService, EmailService } from "./services/email-service";
import * as path from "path";
import * as fs from "fs";
import puppeteer from "puppeteer";

// ============================================================================
// SHARED HELPERS (defined once at top level in namespace)
// ============================================================================

// Helper function to check if user has admin access (legacy role or custom roles)
async function hasAdminAccess(userId: string): Promise<boolean> {
  const user = await storage.getUser(userId);
  if (!user) return false;

  // Check legacy role - Admin, Super Admin, and Manager can access
  const normalizedRole = user.role?.toLowerCase().replace(/[\s-]/g, "_");
  if (
    normalizedRole === "admin" ||
    normalizedRole === "super_admin" ||
    normalizedRole === "manager"
  ) {
    return true;
  }

  // Check custom roles for admin permissions
  const userRoles = await storage.getUserRoles(userId);
  if (userRoles && userRoles.length > 0) {
    const roleIds = userRoles.map((ur: any) => ur.roleId);
    const permissions = await storage.getPermissionsByRoleIds(roleIds);
    const permissionStrings = permissions.map((p: any) =>
      formatPermission(p.resource, p.action),
    );

    // Check if user has users:view or users:manage permission
    if (
      permissionStrings.includes("users:view") ||
      permissionStrings.includes("users:manage")
    ) {
      return true;
    }
  }

  return false;
}

// Helper function to check if user can manage company holidays (Super Admin or Company Admin only)
async function canManageCompanyHolidays(
  userId: string,
  companyId: string,
): Promise<boolean> {
  const user = await storage.getUser(userId);
  if (!user) return false;

  const role = user.role || "";
  const normalizedRole = role.toLowerCase().replace(/[\s-]/g, "_");

  // Super Admin can manage any company's holidays
  const isSuperAdmin =
    normalizedRole === "super_admin" ||
    role.toLowerCase() === "super admin" ||
    role.toLowerCase() === "super-admin" ||
    /super.*admin/i.test(role);

  if (isSuperAdmin) {
    return true;
  }

  // Company Admin can manage their own company's holidays
  // Check if user is Admin/Manager role and belongs to the same company
  const isCompanyAdmin =
    (normalizedRole === "admin" || normalizedRole === "manager") &&
    user.companyId === companyId;

  if (isCompanyAdmin) {
    return true;
  }

  return false;
}

// Helper function to check if user can update company timezone (Super Admin or Company Admin only)
async function canUpdateTimezone(
  userId: string,
  companyId: string,
): Promise<boolean> {
  const user = await storage.getUser(userId);
  if (!user) return false;

  const role = user.role || "";
  const normalizedRole = role.toLowerCase().replace(/[\s-]/g, "_");

  // Super Admin can update any company's timezone
  const isSuperAdmin =
    normalizedRole === "super_admin" ||
    role.toLowerCase() === "super admin" ||
    role.toLowerCase() === "super-admin" ||
    /super.*admin/i.test(role);

  if (isSuperAdmin) {
    return true;
  }

  // Company Admin can update their own company's timezone
  // Check if user is Admin/Manager role and belongs to the same company
  const isCompanyAdmin =
    (normalizedRole === "admin" || normalizedRole === "manager") &&
    user.companyId === companyId;

  if (isCompanyAdmin) {
    return true;
  }

  // Check custom roles for company admin permissions (optional enhancement)
  // For now, only legacy roles are supported

  return false;
}

function getEmployeeDisplayName(employee: unknown, employeeId: number): string {
  const fallback = `Employee ${employeeId}`;
  if (typeof employee !== "object" || employee === null) return fallback;

  const record = employee as Record<string, unknown>;
  const fullName =
    typeof record.fullName === "string" ? record.fullName.trim() : "";
  if (fullName) return fullName;

  const displayName =
    typeof record.displayName === "string" ? record.displayName.trim() : "";
  if (displayName) return displayName;

  const firstName =
    typeof record.firstName === "string" ? record.firstName.trim() : "";
  const lastName =
    typeof record.lastName === "string" ? record.lastName.trim() : "";
  const combined = `${firstName} ${lastName}`.trim();
  if (combined) return combined;
  if (firstName) return firstName;

  return fallback;
}

type RateLimitEntry = { count: number; resetAt: number };
const rateLimitBuckets = new Map<string, RateLimitEntry>();

function isRateLimited(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const entry = rateLimitBuckets.get(key);
  if (!entry || now > entry.resetAt) {
    rateLimitBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return false;
  }
  entry.count += 1;
  if (entry.count > limit) {
    return true;
  }
  return false;
}

function maskValue(value: string | null | undefined): string | null {
  if (!value) return null;
  const raw = String(value);
  if (raw.length <= 4) return "*".repeat(raw.length);
  return `${raw.slice(0, 2)}***${raw.slice(-2)}`;
}

function maskGroupJid(value: string | null | undefined): string | null {
  if (!value) return null;
  const raw = String(value);
  const [prefix, suffix] = raw.split("@");
  if (!suffix) return maskValue(raw);
  return `${maskValue(prefix)}@${suffix}`;
}

const whatsappIntegrationInputSchema = z.object({
  enabled: z.boolean().optional(),
  provider: z.string().optional(),
  phoneNumber: z.string().trim().min(3).optional(),
  businessAccountId: z.string().trim().optional(),
  groupJid: z.string().trim().min(3).optional(),
  notifyClockIn: z.boolean().optional(),
  notifyClockOut: z.boolean().optional(),
  notifyMissed: z.boolean().optional(),
  notifyManualOverride: z.boolean().optional(),
  templateApproved: z.boolean().optional(),
  templateStatus: z.enum(["pending", "approved", "rejected"]).optional(),
  rateLimitPerMinute: z.number().int().min(1).max(100).optional(),
  accessToken: z.string().trim().min(10).optional(),
});

type ManualAttendanceOverrideInput = {
  companyId: string;
  employeeId: number;
  adminId: string;
  reason: string;
  clockIn?: string | Date | null;
  clockOut?: string | Date | null;
  attendanceStatus?: string;
  workDate?: string;
  requestId?: string | null;
};

type ManualAttendanceOverrideResult = {
  apiRecord: any;
  dayRecord: any;
  engineRecord: any;
  auditId: string | null;
};

function normalizeManualStatus(
  raw?: string,
): "present" | "halfday" | "absent" | "paid_leave" | null {
  if (!raw) return null;
  const normalized = String(raw).toLowerCase().trim().replace(/\s+/g, "_");
  if (normalized === "present") return "present";
  if (normalized === "half_day" || normalized === "halfday") return "halfday";
  if (normalized === "absent") return "absent";
  if (normalized === "paid_leave" || normalized === "paidleave")
    return "paid_leave";
  throw new Error(
    `Invalid attendanceStatus "${raw}". Allowed: present, half_day, absent, paid_leave.`,
  );
}

function statusToUpper(
  status: "present" | "halfday" | "absent" | "paid_leave",
): "PRESENT" | "HALF_DAY" | "ABSENT" | "PAID_LEAVE" {
  if (status === "present") return "PRESENT";
  if (status === "halfday") return "HALF_DAY";
  if (status === "paid_leave") return "PAID_LEAVE";
  return "ABSENT";
}

function statusToLower(
  status: string | undefined,
): "present" | "half_day" | "absent" | "paid_leave" {
  const normalized = String(status || "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "_");
  if (normalized === "present") return "present";
  if (normalized === "half_day" || normalized === "halfday") return "half_day";
  if (normalized === "paid_leave" || normalized === "paidleave")
    return "paid_leave";
  if (normalized === "absent") return "absent";
  return "present";
}

function parseWorkDateToUTC(workDateStr: string, timezone: string): Date {
  const parts = String(workDateStr)
    .split("-")
    .map((v) => parseInt(v, 10));
  if (parts.length !== 3 || parts.some((v) => isNaN(v))) {
    throw new Error("workDate must be in YYYY-MM-DD format");
  }
  const [year, month, day] = parts;
  const local = new Date(year, month - 1, day, 0, 0, 0, 0);
  return fromZonedTime(local, timezone);
}

async function applyManualAttendanceOverride(
  input: ManualAttendanceOverrideInput,
): Promise<ManualAttendanceOverrideResult> {
  const reason = String(input.reason || "").trim();
  if (!reason || reason.length < 5) {
    throw new Error(
      "overrideReason (or reason) is required (min 5 chars) for audit compliance",
    );
  }

  const adminId = String(input.adminId || "system");
  const companyId = String(input.companyId || "");
  const employeeId = Number(input.employeeId);
  if (!companyId) {
    throw new Error("User must be associated with a company");
  }
  if (!employeeId || Number.isNaN(employeeId)) {
    throw new Error("employeeId is required");
  }

  const employee = await storage.getEmployee(employeeId, companyId);
  if (!employee) {
    throw new Error("Employee not found or does not belong to your company");
  }

  const companySettings = await storage.getCompanySettings(companyId);
  const timezone = companySettings?.timezone || "UTC";

  const parseOptionalDate = (
    value: string | Date | null | undefined,
  ): Date | null | undefined => {
    if (value === undefined) return undefined;
    if (value === null) return null;
    const date = value instanceof Date ? value : new Date(value);
    if (isNaN(date.getTime())) {
      throw new Error("Invalid clockIn/clockOut timestamp");
    }
    return date;
  };

  const clockInInput = parseOptionalDate(input.clockIn);
  const clockOutInput = parseOptionalDate(input.clockOut);
  const workDateAnchor =
    clockInInput ??
    clockOutInput ??
    (input.workDate ? parseWorkDateToUTC(input.workDate, timezone) : null);
  if (!workDateAnchor) {
    throw new Error("clockIn or workDate is required");
  }

  const { shiftWindowService } =
    await import("./services/shift-window-service");
  const shift = employee?.shift ?? null;
  const anchorTime = clockInInput ?? workDateAnchor;
  const window = await shiftWindowService.getShiftWindow(
    anchorTime,
    shift as any,
    companyId,
    employeeId,
  );

  // Attendance day reads go through attendance-view repository
  const { getAttendanceView } = await import("./repositories/attendance-view");

  const mongoose = await import("mongoose");
  const { withTransaction } = await import("./lib/with-transaction");
  // Use the canonical computeAttendanceStatus from the engine (single source of truth)
  const { computeAttendanceStatus: engineComputeStatus } =
    await import("./models/attendance-engine");
  const computeAttendanceStatus = (
    workMinutes: number,
  ): "present" | "halfday" | "absent" => {
    const presentMin =
      companySettings?.minHoursForPresent != null
        ? Math.round(companySettings.minHoursForPresent * 60)
        : 420;
    const halfMin =
      companySettings?.minHoursForHalfDay != null
        ? Math.round(companySettings.minHoursForHalfDay * 60)
        : 300;
    return engineComputeStatus(workMinutes, {
      presentMinMinutes: presentMin,
      halfdayMinMinutes: halfMin,
    }) as "present" | "halfday" | "absent";
  };
  const isValidTransition = (from: string, to: string): boolean => {
    const valid: Record<string, string[]> = {
      NONE: ["IN", "OUT"],
      IN: ["OUT", "CLOSED"],
      OUT: ["IN", "CLOSED"],
      CLOSED: [],
    };
    return (valid[from] || []).includes(to);
  };

  const workDateStr: DateKey = formatInTimeZone(
    window.workDate,
    timezone,
    "yyyy-MM-dd",
  ) as DateKey;
  const filters = { companyId, employeeId, workDate: workDateStr };
  const results = (await getAttendanceView(filters)) as any[];
  const existingDay = results && results.length > 0 ? results[0] : undefined; // Fetch first matching record
  const existingEngine = (await getAttendanceView({
    op: "findOne",
    filters: { companyId, employeeId, workDate: window.workDate },
  })) as any;

  let clockInUTC =
    clockInInput !== undefined
      ? clockInInput
      : (existingDay?.clockIn ?? existingEngine?.clockIn ?? null);
  let clockOutUTC =
    clockOutInput !== undefined
      ? clockOutInput
      : (existingDay?.clockOut ?? existingEngine?.clockOut ?? null);

  if (
    clockInUTC &&
    clockOutUTC &&
    clockOutUTC.getTime() < clockInUTC.getTime()
  ) {
    throw new Error("clockOut must be after clockIn");
  }

  const normalizedStatus = normalizeManualStatus(input.attendanceStatus);
  const isNoTimeStatus =
    normalizedStatus === "absent" || normalizedStatus === "paid_leave";
  if (isNoTimeStatus) {
    if (
      (clockInInput !== undefined && clockInInput !== null) ||
      (clockOutInput !== undefined && clockOutInput !== null)
    ) {
      throw new Error(
        "absent/paid_leave cannot include clockIn/clockOut times",
      );
    }
    clockInUTC = null;
    clockOutUTC = null;
  }

  if (!normalizedStatus && (!clockInUTC || !clockOutUTC)) {
    throw new Error(
      "clockIn and clockOut are required unless attendanceStatus is absent or paid_leave",
    );
  }

  if (
    normalizedStatus &&
    normalizedStatus !== "absent" &&
    normalizedStatus !== "paid_leave" &&
    (!clockInUTC || !clockOutUTC)
  ) {
    throw new Error(
      "clockIn and clockOut are required for present/half_day entries",
    );
  }

  const workMinutes =
    clockInUTC && clockOutUTC
      ? Math.max(
          0,
          Math.floor(
            (clockOutUTC.getTime() - clockInUTC.getTime()) / (1000 * 60),
          ),
        )
      : 0;

  let status: "present" | "halfday" | "absent" | "paid_leave";
  if (normalizedStatus === "absent" || normalizedStatus === "paid_leave") {
    status = normalizedStatus;
  } else if (normalizedStatus) {
    status = normalizedStatus;
  } else {
    status = computeAttendanceStatus(workMinutes);
  }

  const fromState = existingEngine?.state || "NONE";
  let toState: "NONE" | "IN" | "OUT" | "CLOSED";
  if (clockInUTC && clockOutUTC) {
    toState = "OUT";
  } else if (clockInUTC && !clockOutUTC) {
    toState = "IN";
  } else {
    if (fromState === "NONE") {
      toState = "OUT";
    } else if (fromState === "CLOSED") {
      toState = "CLOSED";
    } else {
      toState = "CLOSED";
    }
  }

  if (toState !== fromState && !isValidTransition(fromState, toState)) {
    throw new Error(
      `Invalid attendance state transition ${fromState} -> ${toState}`,
    );
  }

  const now = new Date();
  const beforeSnapshot = {
    day: existingDay
      ? {
          status: existingDay.status,
          clockIn: existingDay.clockIn ?? null,
          clockOut: existingDay.clockOut ?? null,
          workMinutes: existingDay.workMinutes ?? 0,
          source: existingDay.source,
          deviceId: existingDay.deviceId ?? null,
          isLocked: existingDay.isLocked === true,
          overriddenBy: null,
          overriddenAt: null,
          overrideReason: null,
        }
      : null,
    state: existingEngine
      ? {
          state: existingEngine.state,
          status: existingEngine.status,
          clockIn: existingEngine.clockIn ?? null,
          clockOut: existingEngine.clockOut ?? null,
          workMinutes: existingEngine.workMinutes ?? 0,
          source: existingEngine.source,
          deviceId: existingEngine.deviceId ?? null,
          isLocked: existingEngine.isLocked === true,
        }
      : null,
  };

  const engineUpdate = {
    companyId,
    employeeId,
    workDate: window.workDate,
    state: toState,
    clockIn: status === "absent" || status === "paid_leave" ? null : clockInUTC,
    clockOut:
      status === "absent" || status === "paid_leave" ? null : clockOutUTC,
    workMinutes:
      status === "absent" || status === "paid_leave" ? 0 : workMinutes,
    status,
    source: "manual",
    deviceId: null,
    flags: existingEngine?.flags ?? {},
    lastPunchAt:
      clockOutUTC ?? clockInUTC ?? existingEngine?.lastPunchAt ?? null,
    isLocked: true,
    updatedAt: now,
    createdAt: existingEngine?.createdAt ?? now,
  };

  await withTransaction(async (session) => {
    const { upsertAttendanceDay } =
      await import("./services/attendance-writer");
    const writeResult = await upsertAttendanceDay(engineUpdate as any, session, {
      bypassLock: true,
    });
    if ((writeResult as { locked?: boolean })?.locked) {
      throw new Error("Attendance record is locked and could not be updated.");
    }
  });

  const statusUpper = statusToUpper(status);
  const dayUpdate: any = {
    companyId,
    employeeId,
    workDate: workDateStr,
    clockInUTC:
      statusUpper === "ABSENT" || statusUpper === "PAID_LEAVE"
        ? null
        : clockInUTC,
    clockOutUTC:
      statusUpper === "ABSENT" || statusUpper === "PAID_LEAVE"
        ? null
        : clockOutUTC,
    workMinutes:
      statusUpper === "ABSENT" || statusUpper === "PAID_LEAVE"
        ? 0
        : workMinutes,
    source: "MANUAL",
    deviceId: null,
    status: statusUpper,
    isOverridden: true,
    overriddenBy: adminId,
    overriddenAt: now,
    overrideReason: reason,
  };

  const getNumericId = (value: unknown): number | null => {
    if (!value) return null;
    if (Array.isArray(value)) {
      for (const entry of value) {
        const id = getNumericId(entry);
        if (id !== null) return id;
      }
      return null;
    }
    if (typeof value !== "object") return null;
    const record = value as Record<string, unknown>;
    const idValue = record["id"];
    return typeof idValue === "number" && Number.isFinite(idValue)
      ? idValue
      : null;
  };

  const dayDoc = (await getAttendanceView({
    op: "findOne",
    filters: { companyId, employeeId, workDate: window.workDate },
  })) as any;

  const afterSnapshot = {
    day: dayDoc
      ? {
          status: dayDoc.status,
          clockInUTC: dayDoc.clockInUTC ?? null,
          clockOutUTC: dayDoc.clockOutUTC ?? null,
          workMinutes: dayDoc.workMinutes ?? 0,
          source: dayDoc.source,
          deviceId: dayDoc.deviceId ?? null,
          isOverridden: dayDoc.isOverridden === true,
          overriddenBy: dayDoc.overriddenBy ?? null,
          overriddenAt: dayDoc.overriddenAt ?? null,
          overrideReason: dayDoc.overrideReason ?? null,
        }
      : null,
    state: {
      state: engineUpdate.state,
      status: engineUpdate.status,
      clockIn: engineUpdate.clockIn ?? null,
      clockOut: engineUpdate.clockOut ?? null,
      workMinutes: engineUpdate.workMinutes ?? 0,
      source: engineUpdate.source,
      deviceId: engineUpdate.deviceId ?? null,
      isLocked: engineUpdate.isLocked === true,
    },
  };

  const { appendAttendanceManualAudit } =
    await import("./services/attendance-manual-audit-writer");
  const auditId = await appendAttendanceManualAudit({
    companyId,
    employeeId,
    workDate: workDateStr,
    before: beforeSnapshot,
    after: afterSnapshot,
    adminId,
    reason,
    timestamp: now,
    requestId: input.requestId || null,
  });

  const { unifiedEventsService } =
    await import("./services/unified-events-service");
  unifiedEventsService.emitManual("attendance.updated", {
    type: "attendance.updated",
    companyId,
    employeeId,
    workDate: workDateStr,
    reason,
    adminId,
  });

  const { attendanceEventsService } =
    await import("./services/attendance-events-service");
  const dayDocId = getNumericId(dayDoc);
  if (dayDocId !== null) {
    attendanceEventsService.emitUpdated(dayDocId, companyId);
  }

  (async () => {
    try {
      const { notificationService } =
        await import("./services/notifications/notification.service");
      const { formatManualEditMessage } =
        await import("./services/integrations/whatsapp.service");
      const employeeRecord = await storage
        .getEmployee(employeeId, companyId)
        .catch(() => null);
      const displayName = getEmployeeDisplayName(employeeRecord, employeeId);
      const message = formatManualEditMessage({
        name: displayName,
        date: workDateStr,
        reason,
      });
      await notificationService.sendWhatsApp({
        companyId,
        eventType: "manual_edit",
        text: message,
        payload: { employeeId, workDate: workDateStr, reason },
      });
    } catch (err) {
      console.error("[WhatsApp] manual edit send failed", err);
    }
  })();

  const apiRecord = {
    id: (() => {
      const numericId = getNumericId(dayDoc);
      if (numericId !== null) return numericId;
      const mongoId = dayDoc?._id;
      return mongoId != null ? String(mongoId) : undefined;
    })(),
    employeeId,
    companyId,
    workDate: new Date(`${workDateStr}T00:00:00.000Z`),
    clockIn: engineUpdate.clockIn ?? dayDoc?.clockIn ?? null,
    clockOut: engineUpdate.clockOut ?? dayDoc?.clockOut ?? null,
    attendanceStatus: statusToLower(engineUpdate.status ?? dayDoc?.status),
    source: "manual",
    deviceId: dayDoc?.deviceId ?? engineUpdate.deviceId ?? null,
    isOverridden: dayDoc?.isOverridden === true,
    overriddenBy: dayDoc?.overriddenBy ?? null,
    overriddenAt: dayDoc?.overriddenAt ?? null,
    overrideReason: dayDoc?.overrideReason ?? reason,
    employee,
  };

  return {
    apiRecord,
    dayRecord: dayDoc,
    engineRecord: engineUpdate,
    auditId,
  };
}

export async function registerRoutes(app: Express): Promise<Server> {
  // Setup authentication
  await setupAuth(app);

  // Import device access control middleware
  const { requireDeviceAccess } =
    await import("./middleware/device-access-control");

  // Add security headers middleware (must be early in the middleware chain)
  const { securityHeaders } = await import("./middleware/security-headers");
  app.use(securityHeaders);

  // Add input sanitization middleware (apply to all routes except file uploads)
  const { sanitizeAll } = await import("./middleware/sanitize-input");
  // Skip sanitization for file upload routes
  app.use((req, res, next) => {
    if (
      req.path.startsWith("/api/objects/upload") ||
      req.path.startsWith("/api/photos/upload")
    ) {
      return next();
    }
    sanitizeAll(req, res, next);
  });

  // Register multi-tenant module routes
  const { registerCompanyRoutes } = await import("./modules/companies/routes");
  const { registerSubscriptionPlanRoutes } =
    await import("./modules/subscription-plans/routes");
  const { registerSubscriptionRoutes } =
    await import("./modules/subscriptions/routes");
  const { registerInvitationRoutes } =
    await import("./modules/invitations/routes");

  registerCompanyRoutes(app);
  registerSubscriptionPlanRoutes(app);
  registerSubscriptionRoutes(app);
  registerInvitationRoutes(app);

  // Load company settings and initialize ZKTeco service
  try {
    const settings = await storage.getCompanySettings();
    if (settings) {
      if (
        settings.zktecoDeviceIp ||
        settings.zktecoDevicePort ||
        settings.zktecoDeviceType
      ) {
        zktecoService.updateDeviceConfig(
          settings.zktecoDeviceIp || undefined,
          settings.zktecoDevicePort || undefined,
          settings.zktecoDeviceType || undefined,
        );
      }
    }
  } catch (error) {
    console.error("Error loading company settings:", error);
  }

  // Compatibility middleware - converts new user format to old claims format
  // Also ensures role is propagated from user object
  app.use((req: any, res, next) => {
    if (req.user && req.user.id && !req.user.claims) {
      req.user.claims = {
        sub: req.user.id,
        email: req.user.email,
        first_name: req.user.firstName,
        last_name: req.user.lastName,
      };
    }

    // Ensure role is available on req.user if not already set
    if (req.user && !req.user.role) {
      // Try to get role from various possible locations
      const rawRole =
        req.user?.role ||
        req.user?.userRole ||
        req.user?.type ||
        req.auth?.role ||
        req.auth?.user?.role ||
        req.jwt?.role ||
        req.jwt?.user?.role;

      if (typeof rawRole === "string") {
        req.user.role = rawRole.toLowerCase().replace(/[\s-]/g, "_");
      }
    }

    next();
  });

  app.get("/api/ai", async (req, res) => {
  //   const prompt = "fix /api/attendance endpoint and use rawattendance logs instead attendance_days, problem is checkin and checkout time is not getting correctly so fix that and also make sure to update attendance status based on work minutes, also make sure to create attendance day record if not exists and update it if already exists, also make sure to update attendance engine record with correct state and status, also make sure to create audit log for manual override with correct before and after snapshot, also make sure to emit unified event and attendance event after successful update, also according to shift it should work if sat sunday is off so dont include in api response"
  //   try{
  //      const response = await fetch('https://jules.googleapis.com/v1alpha/sessions', {
  //     method: 'POST',
  //     headers: {
  //       'Content-Type': 'application/json',
  //       'X-Goog-Api-Key': 'AQ.Ab8RN6JS5iRLHWGRhswG9CnmzkF7Zj6lGo5NoW0A0282G4884Q'
  //     },
  //     body: JSON.stringify({
  //       title: "Feature: Update staff dashboard", 
  //       prompt,
  //       sourceContext: {
  //         source: "sources/github/crosswaydevteam/staffsynth", // Use the name from Step 1
  //         githubRepoContext: { 
  //           startingBranch: "jules" 
  //         }
  //       },
  //       automationMode: "AUTO_CREATE_PR", 
  //       requirePlanApproval: true // Safest: you must approve the plan first
  //     })
  //   });
  //   res.status(200).json(response)
  // } catch(err:any) {
  //   console.log({err})
  //   res.status(500).json({...err})
  // }
  })

  app.get("/api/ai/status", async (req, res) => {
    try {
    // async function checkStatus(sessionId:any) {
  // const poll = setInterval(async () => {
   const sessionId = req.query.sessionId;

    if (!sessionId) {
      return res.status(400).json({ error: "Missing sessionId query parameter" });
    }
    const apiRes = await fetch(`https://jules.googleapis.com/v1alpha/sessions/${sessionId}`, {
      headers: { 'X-Goog-Api-Key': 'AQ.Ab8RN6JS5iRLHWGRhswG9CnmzkF7Zj6lGo5NoW0A0282G4884Q' }
    });
    if (!apiRes.ok) {
     const errorText = await apiRes.text();
     return res.status(apiRes.status).json({ error: "Google API Error", details: errorText });
   }
      const data = await apiRes.json();
    // Status can be: QUEUED, PLANNING, AWAITING_PLAN_APPROVAL, IN_PROGRESS, or COMPLETED
    console.log(`Current Status: ${data.state}`);
    res.status(200).json({ 
          success: true, 
          result: data 
        });
    }
    catch (err: any) {
    console.error({ err });
    res.status(500).json({ error: "Fetch failed", details: err.message });
  }
  })

  // ========== PRODUCTION STATUS/DIAGNOSTIC ENDPOINTS ==========
  // These endpoints help diagnose production issues

  // Global health check - public, no auth required
  app.get("/api/status/health", async (req, res) => {
    try {
      const { mongoose } = await import("./db");
      const dbConnected = mongoose.connection.readyState === 1;

      res.json({
        status: dbConnected ? "healthy" : "degraded",
        timestamp: new Date().toISOString(),
        environment: process.env.NODE_ENV || "development",
        services: {
          database: dbConnected ? "connected" : "disconnected",
          server: "running",
        },
      });
    } catch (error: any) {
      res.status(500).json({
        status: "unhealthy",
        timestamp: new Date().toISOString(),
        error: error.message,
      });
    }
  });

  // Auth status check - validates session/cookie handling
  app.get("/api/status/auth", async (req: any, res) => {
    const sessionExists = !!req.session;
    const isAuth = req.isAuthenticated?.() || false;
    const hasUser = !!req.user;

    res.json({
      status: "ok",
      timestamp: new Date().toISOString(),
      auth: {
        sessionActive: sessionExists,
        authenticated: isAuth,
        hasUser: hasUser,
        userId: hasUser ? req.user.id || req.user.claims?.sub || null : null,
        companyId: hasUser ? req.user.companyId || null : null,
        role: hasUser ? req.user.role || null : null,
      },
      cookies: {
        present: Object.keys(req.cookies || {}).length > 0,
        sessionCookie: !!req.cookies?.["connect.sid"],
      },
      headers: {
        origin: req.headers.origin || null,
        referer: req.headers.referer || null,
        host: req.headers.host || null,
      },
    });
  });

  // Device/biometric system status - requires auth
  app.get("/api/status/devices", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      if (!companyId) {
        return res
          .status(400)
          .json({ error: "No company associated with user" });
      }

      const devices = await storage.getBiometricDevices(companyId);
      const activeDevices = devices.filter((d) => d.isActive);
      const onlineDevices = devices.filter((d) => d.isOnline);

      // Lookup latest log per device for staleness checks
      let lastLogByDevice = new Map<string, Date>();
      try {
        const deviceIds = devices
          .map((d) => String(d.deviceId || d.id))
          .filter(Boolean);
        if (deviceIds.length > 0) {
          const aggregates = await RawAttendanceLogModel.aggregate<{
            _id: string;
            lastLogAt: Date;
          }>([
            { $match: { companyId, deviceId: { $in: deviceIds } } },
            {
              $group: {
                _id: "$deviceId",
                lastLogAt: { $max: "$punchTimeUTC" },
              },
            },
          ]);
          lastLogByDevice = new Map(
            aggregates.map((row) => [String(row._id), row.lastLogAt]),
          );
        }
      } catch (logError: unknown) {
        const message =
          logError instanceof Error ? logError.message : String(logError);
        console.warn("[STATUS] Failed to load last log timestamps:", message);
      }

      // Calculate device health scores
      const now = Date.now();
      const deviceSummaries = devices.map((d: any) => {
        let healthScore = 100;
        const issues: string[] = [];
        const deviceKey = String(d.deviceId || d.id);
        const lastLogAt = lastLogByDevice.get(deviceKey) || null;

        // Check if device is active
        if (!d.isActive) {
          healthScore -= 50;
          issues.push("Device is inactive");
        }

        // Check online status
        if (!d.isOnline) {
          healthScore -= 30;
          issues.push("Device is offline");
        }

        // Check last sync time
        const lastSyncAt = d.lastSyncAt ? new Date(d.lastSyncAt).getTime() : 0;
        const timeSinceLastSync = now - lastSyncAt;

        if (timeSinceLastSync > 24 * 60 * 60 * 1000) {
          // More than 24 hours
          healthScore -= 20;
          issues.push("No sync in 24+ hours");
        } else if (timeSinceLastSync > 6 * 60 * 60 * 1000) {
          // More than 6 hours
          healthScore -= 10;
          issues.push("No sync in 6+ hours");
        }

        // Check last sync status
        if (d.lastSyncStatus === "failed") {
          healthScore -= 15;
          issues.push(
            `Last sync failed: ${d.lastSyncError || "unknown error"}`,
          );
        }

        // Check connection status
        if (d.connectionStatus === "error") {
          healthScore -= 20;
          issues.push("Connection error state");
        }

        // Check last ingested log time (device logging health)
        if (!lastLogAt) {
          healthScore -= 10;
          issues.push("No logs ingested yet");
        } else {
          const timeSinceLastLog = now - new Date(lastLogAt).getTime();
          if (timeSinceLastLog > 24 * 60 * 60 * 1000) {
            healthScore -= 20;
            issues.push("No logs in 24+ hours");
          } else if (timeSinceLastLog > 6 * 60 * 60 * 1000) {
            healthScore -= 10;
            issues.push("No logs in 6+ hours");
          }
        }

        // Ensure health score is 0-100
        healthScore = Math.max(0, Math.min(100, healthScore));

        return {
          id: d.id,
          name: d.deviceName || d.name,
          ipAddress: d.ipAddress,
          port: d.port,
          isActive: d.isActive,
          isOnline: d.isOnline,
          lastSyncAt: d.lastSyncAt || null,
          lastSyncStatus: d.lastSyncStatus || null,
          lastSyncError: d.lastSyncStatus === "failed" ? d.lastSyncError : null,
          connectionStatus: d.connectionStatus || null,
          lastSeenAt: d.lastSeenAt || null,
          lastLogAt: lastLogAt || null,
          healthScore,
          healthStatus:
            healthScore >= 80
              ? "healthy"
              : healthScore >= 50
                ? "degraded"
                : "critical",
          issues: issues.length > 0 ? issues : undefined,
        };
      });

      // Overall system health
      const avgHealthScore =
        deviceSummaries.length > 0
          ? Math.round(
              deviceSummaries.reduce(
                (sum: number, d: any) => sum + d.healthScore,
                0,
              ) / deviceSummaries.length,
            )
          : 100;

      res.json({
        status:
          avgHealthScore >= 80
            ? "healthy"
            : avgHealthScore >= 50
              ? "degraded"
              : "critical",
        timestamp: new Date().toISOString(),
        devices: {
          total: devices.length,
          active: activeDevices.length,
          online: onlineDevices.length,
          avgHealthScore,
          summary: deviceSummaries,
        },
      });
    } catch (error: any) {
      res.status(500).json({
        status: "error",
        error: error.message,
      });
    }
  });

  // Email/SMTP status check
  app.get("/api/status/email", isAuthenticated, async (req: any, res) => {
    try {
      const smtpConfigured = !!(
        process.env.SMTP_USER && process.env.SMTP_PASSWORD
      );

      res.json({
        status: "ok",
        timestamp: new Date().toISOString(),
        email: {
          configured: smtpConfigured,
          host: process.env.SMTP_HOST || "smtp.gmail.com",
          port: process.env.SMTP_PORT || "587",
          from:
            process.env.SMTP_FROM || process.env.SMTP_USER || "not configured",
        },
      });
    } catch (error: any) {
      res.status(500).json({
        status: "error",
        error: error.message,
      });
    }
  });

  // OAuth status check
  app.get("/api/status/oauth", async (req: any, res) => {
    const googleConfigured = !!(
      process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
    );

    // Construct callback URL the same way auth.ts does
    const callbackUrl =
      process.env.GOOGLE_CALLBACK_URL ||
      (process.env.FRONTEND_URL
        ? `${process.env.FRONTEND_URL.replace(/\/$/, "")}/api/auth/google/callback`
        : process.env.API_BASE_URL
          ? `${process.env.API_BASE_URL.replace(/\/$/, "")}/api/auth/google/callback`
          : process.env.VERCEL_URL
            ? `https://${process.env.VERCEL_URL}/api/auth/google/callback`
            : "/api/auth/google/callback");

    res.json({
      status: "ok",
      timestamp: new Date().toISOString(),
      oauth: {
        google: {
          configured: googleConfigured,
          callbackUrl: callbackUrl,
          clientIdSet: !!process.env.GOOGLE_CLIENT_ID,
          clientSecretSet: !!process.env.GOOGLE_CLIENT_SECRET,
        },
      },
    });
  });

  // Environment check (safe - doesn't expose secrets)
  app.get("/api/status/config", async (req, res) => {
    res.json({
      status: "ok",
      timestamp: new Date().toISOString(),
      environment: process.env.NODE_ENV || "development",
      config: {
        frontendUrl: process.env.FRONTEND_URL ? "set" : "not set",
        apiBaseUrl: process.env.API_BASE_URL ? "set" : "not set",
        databaseUrl:
          process.env.DATABASE_URL || process.env.MONGODB_URI
            ? "set"
            : "not set",
        sessionSecret: process.env.SESSION_SECRET ? "set" : "not set",
        smtpConfigured: !!(process.env.SMTP_USER && process.env.SMTP_PASSWORD),
        googleOAuthConfigured: !!(
          process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
        ),
        vercelUrl: process.env.VERCEL_URL || null,
      },
    });
  });

  // Device connectivity diagnostics
  app.post(
    "/api/status/devices/:id/diagnose",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(400)
            .json({ error: "No company associated with user" });
        }

        const deviceId = parseInt(req.params.id, 10);
        if (isNaN(deviceId)) {
          return res.status(400).json({ error: "Invalid device ID" });
        }

        const device = await storage.getBiometricDevice(deviceId, companyId);
        if (!device) {
          return res.status(404).json({ error: "Device not found" });
        }

        const { testBiometricConnection } =
          await import("./services/biometric-device-service");
        const result = await testBiometricConnection(device);

        res.json({
          status: result.success ? "ok" : "error",
          timestamp: new Date().toISOString(),
          device: {
            id: device.id,
            name: device.name || device.deviceName,
            ip: device.ipAddress,
            port: device.port,
          },
          connection: result,
          recommendations: result.success
            ? []
            : [
                result.details?.errorType === "TIMEOUT"
                  ? "Check network connectivity and firewall rules"
                  : result.details?.errorType === "CONNECTION_REFUSED"
                    ? "Device may be offline or port is blocked"
                    : result.details?.errorType === "HOST_UNREACHABLE"
                      ? "Check if device IP is correct and device is on the network"
                      : result.details?.errorType === "INVALID_IP_FORMAT"
                        ? "Update the device IP address to a valid format"
                        : "Verify device configuration and network connectivity",
              ],
        });
      } catch (error: any) {
        res.status(500).json({
          status: "error",
          error: error.message,
        });
      }
    },
  );

  // Test email sending (admin only)
  app.post(
    "/api/debug/send-test-email",
    isAuthenticated,
    async (req: any, res) => {
      try {
        // Only super_admin can send test emails
        if (req.user?.role !== "super_admin") {
          return res.status(403).json({ error: "Super Admin access required" });
        }

        const { to } = req.body;
        if (!to) {
          return res
            .status(400)
            .json({ error: "Email 'to' address is required" });
        }

        const { emailService } = await import("./services/email-service");

        await emailService.sendEmail({
          to,
          subject: "StaffSynth Test Email",
          html: `
          <h1>Test Email from StaffSynth</h1>
          <p>This is a test email to verify email delivery is working.</p>
          <p>Sent at: ${new Date().toISOString()}</p>
          <p>Environment: ${process.env.NODE_ENV || "development"}</p>
        `,
          text: `Test Email from StaffSynth\n\nThis is a test email to verify email delivery is working.\n\nSent at: ${new Date().toISOString()}\nEnvironment: ${process.env.NODE_ENV || "development"}`,
        });

        res.json({
          success: true,
          message: `Test email sent to ${to}`,
          timestamp: new Date().toISOString(),
        });
      } catch (error: any) {
        res.status(500).json({
          success: false,
          error: error.message,
          hint: "Check SMTP configuration in environment variables",
        });
      }
    },
  );

  // Auth routes
  app.get("/api/auth/user", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const user = await storage.getUser(userId);
      res.json(user);
    } catch (error) {
      console.error("Error fetching user:", error);
      res.status(500).json({ message: "Failed to fetch user" });
    }
  });

  // Notifications API
  app.get("/api/notifications", isAuthenticated, async (req: any, res) => {
    try {
      const page = Number(req.query.page || 1);
      const limit = Number(req.query.limit || 50);
      const unreadOnly =
        req.query.unread === "true" || req.query.unread === true;
      const type = req.query.type as string | undefined;
      const { notificationService } =
        await import("./services/notifications/notification.service");
      const companyId = req.user?.companyId || req.user?.claims?.companyId;
      const userId = req.user?.id || req.user?.claims?.sub;
      const result = await notificationService.list({
        companyId,
        userId,
        page,
        limit,
        unreadOnly,
        type,
      });
      res.json(result);
    } catch (error: any) {
      console.error("[API][Notifications] list failed", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post(
    "/api/notifications/read",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const ids = Array.isArray(req.body.ids)
          ? req.body.ids
          : req.body.id
            ? [req.body.id]
            : [];
        if (!ids.length) return res.status(400).json({ error: "ids required" });
        const { notificationService } =
          await import("./services/notifications/notification.service");
        const companyId = req.user?.companyId || req.user?.claims?.companyId;
        const userId = req.user?.id || req.user?.claims?.sub;
        const r = await notificationService.markRead(companyId, userId, ids);
        res.json(r);
      } catch (error: any) {
        console.error("[API][Notifications] markRead failed", error);
        res.status(500).json({ error: error.message });
      }
    },
  );

  app.post(
    "/api/notifications/read-all",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const { notificationService } =
          await import("./services/notifications/notification.service");
        const companyId = req.user?.companyId || req.user?.claims?.companyId;
        const userId = req.user?.id || req.user?.claims?.sub;
        const r = await notificationService.markAllRead(companyId, userId);
        res.json(r);
      } catch (error: any) {
        console.error("[API][Notifications] markAllRead failed", error);
        res.status(500).json({ error: error.message });
      }
    },
  );

  app.delete("/api/notifications", isAuthenticated, async (req: any, res) => {
    try {
      const ids = Array.isArray(req.body.ids)
        ? req.body.ids
        : req.body.id
          ? [req.body.id]
          : [];
      if (!ids.length) return res.status(400).json({ error: "ids required" });
      const { notificationService } =
        await import("./services/notifications/notification.service");
      const companyId = req.user?.companyId || req.user?.claims?.companyId;
      const userId = req.user?.id || req.user?.claims?.sub;
      const r = await notificationService.clearByIds(companyId, userId, ids);
      res.json({ deletedCount: r.deleted });
    } catch (error: any) {
      console.error("[API][Notifications] clear failed", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.delete(
    "/api/notifications/all",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const { notificationService } =
          await import("./services/notifications/notification.service");
        const companyId = req.user?.companyId || req.user?.claims?.companyId;
        const userId = req.user?.id || req.user?.claims?.sub;
        const r = await notificationService.clearAll(companyId, userId);
        res.json({ deletedCount: r.deleted });
      } catch (error: any) {
        console.error("[API][Notifications] clearAll failed", error);
        res.status(500).json({ error: error.message });
      }
    },
  );

  app.get(
    "/api/notifications/unread-count",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const { notificationService } =
          await import("./services/notifications/notification.service");
        const companyId = req.user?.companyId || req.user?.claims?.companyId;
        const userId = req.user?.id || req.user?.claims?.sub;
        const count = await notificationService.unreadCount(companyId, userId);
        res.json({ count });
      } catch (error: any) {
        console.error("[API][Notifications] unreadCount failed", error);
        res.status(500).json({ error: error.message });
      }
    },
  );

  // SSE endpoint for real-time notifications
  app.get(
    "/api/notifications/stream",
    isAuthenticated,
    async (req: any, res) => {
      // Set SSE headers
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      res.flushHeaders && res.flushHeaders();

      const companyId = req.user?.companyId || req.user?.claims?.companyId;
      const userId = req.user?.id || req.user?.claims?.sub;

      const { unifiedEventsService } =
        await import("./services/unified-events-service");

      const listener = (event: any) => {
        try {
          // Filter by company and user targeting (broadcast or specific user)
          if (String(event.companyId) !== String(companyId)) return;
          const targetUser =
            event.userId ??
            (event.notification && event.notification.userId) ??
            null;
          if (targetUser && String(targetUser) !== String(userId)) return;

          const payload =
            typeof event === "string" ? { message: event } : event;
          res.write(`data: ${JSON.stringify(payload)}\n\n`);
        } catch (err) {
          console.error("[SSE] notifications stream write failed", err);
        }
      };

      unifiedEventsService.on("notification.created", listener as any);

      // Ping every 30s to keep connection alive
      const ping = setInterval(() => res.write(": ping\n\n"), 30 * 1000);

      req.on("close", () => {
        clearInterval(ping);
        unifiedEventsService.removeListener(
          "notification.created",
          listener as any,
        );
      });
    },
  );

  // Quick endpoint to promote current user to super_admin (for testing)
  app.post(
    "/api/auth/promote-to-super-admin",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const userId = req.user.claims.sub;
        const user = await storage.updateUser(userId, { role: "super_admin" });
        res.json({
          message: "Successfully promoted to Super Admin",
          user,
        });
      } catch (error: any) {
        console.error("Error promoting user:", error);
        res
          .status(500)
          .json({ error: error.message || "Failed to promote user" });
      }
    },
  );

  // Helper to decorate user objects with invitation metadata for API responses
  function decorateUserWithInvitation(user: any) {
    const baseUrl = process.env.BASE_URL || "http://localhost:3000";
    let invitationStatus: "requested" | "accepted" | "declined" | null = null;
    let invitationLink: string | null = null;

    if (user.invitationAccepted) {
      invitationStatus = "accepted";
    } else if (user.invitationToken) {
      if (
        user.invitationExpires &&
        new Date(user.invitationExpires) < new Date()
      ) {
        invitationStatus = "declined";
      } else {
        invitationStatus = "requested";
        invitationLink = `${baseUrl}/accept-invitation?token=${user.invitationToken}`;
      }
    }

    return {
      ...user,
      invitationStatus,
      invitationLink,
      invitationExpiresAt: user.invitationExpires || null,
    };
  }

  // User Management Routes (Admin only)
  app.get("/api/users", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const hasAccess = await hasAdminAccess(userId);
      if (!hasAccess) {
        return res
          .status(403)
          .json({ error: "Forbidden: Admin access required" });
      }

      // Get companyId from session first, then fallback to database
      let companyId = req.user.companyId;

      if (!companyId) {
        // Fallback: Get current user from database to get their companyId
        const currentUser = await storage.getUser(userId);
        if (!currentUser) {
          return res.status(403).json({ error: "Forbidden: User not found" });
        }
        companyId = currentUser.companyId;
      }

      if (!companyId) {
        console.error(
          `[MULTI-TENANCY] User ${userId} has no companyId. Session:`,
          req.user,
        );
        return res
          .status(403)
          .json({ error: "Forbidden: User not associated with a company" });
      }

      console.log(
        `[MULTI-TENANCY] Filtering users by companyId: ${companyId} for user: ${userId}`,
      );

      // Filter users by companyId for multi-tenancy
      const users = await storage.getUsersByCompanyId(companyId);
      console.log(
        `[MULTI-TENANCY] Found ${users.length} users for company ${companyId}`,
      );
      const decorated = users.map((u: any) => decorateUserWithInvitation(u));
      res.json(decorated);
    } catch (error: any) {
      console.error("[MULTI-TENANCY] Error in GET /api/users:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/users/:id", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const hasAccess = await hasAdminAccess(userId);
      if (!hasAccess) {
        return res
          .status(403)
          .json({ error: "Forbidden: Admin access required" });
      }

      const user = await storage.getUser(req.params.id);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }
      res.json(decorateUserWithInvitation(user));
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/users", isAuthenticated, async (req: any, res) => {
    try {
      console.log("=== POST /api/users called ===");
      console.log("Request body:", JSON.stringify(req.body, null, 2));

      const currentUser = await storage.getUser(req.user.claims.sub);
      if (!currentUser) {
        console.error(
          "Current user not found for userId:",
          req.user.claims.sub,
        );
        return res.status(403).json({ error: "Forbidden: User not found" });
      }

      const currentRole = currentUser.role
        ?.toLowerCase()
        .replace(/[\s-]/g, "_");
      console.log(
        "Current user role:",
        currentUser.role,
        "Normalized:",
        currentRole,
      );

      // Allow Admin, Super Admin, and Manager to create users
      if (
        currentRole !== "admin" &&
        currentRole !== "super_admin" &&
        currentRole !== "manager"
      ) {
        console.error("Access denied. Current role:", currentRole);
        return res.status(403).json({
          error:
            "Forbidden: Admin or Manager access required. Your role: " +
            (currentUser.role || "unknown"),
        });
      }

      const { email, firstName, lastName, role, employeeId } = req.body;

      // IMPORTANT: Password is NOT required - users are created via invitation links
      // Validate only email, firstName, and lastName
      if (!email || typeof email !== "string" || email.trim() === "") {
        console.log("Validation failed: Email missing or invalid");
        return res.status(400).json({ error: "Email is required" });
      }
      if (
        !firstName ||
        typeof firstName !== "string" ||
        firstName.trim() === ""
      ) {
        console.log("Validation failed: First name missing or invalid");
        return res.status(400).json({ error: "First name is required" });
      }
      if (!lastName || typeof lastName !== "string" || lastName.trim() === "") {
        console.log("Validation failed: Last name missing or invalid");
        return res.status(400).json({ error: "Last name is required" });
      }

      console.log("Validation passed - proceeding with user creation");

      // Check if user already exists
      const existingUser = await storage.getUserByEmail(email);
      if (existingUser) {
        return res
          .status(400)
          .json({ error: "User with this email already exists" });
      }

      // Role assignment restrictions:
      // - Only Super Admin can assign admin or super_admin roles
      // - Manager can only assign manager or user roles
      const requestedRole = role || "user";
      if (
        (requestedRole === "admin" || requestedRole === "super_admin") &&
        currentRole !== "super_admin"
      ) {
        return res.status(403).json({
          error:
            "Forbidden: Only Super Admin can assign admin or super_admin roles",
        });
      }

      // Manager can only assign manager or user roles
      if (
        currentRole === "manager" &&
        requestedRole !== "manager" &&
        requestedRole !== "user"
      ) {
        return res.status(403).json({
          error: "Forbidden: Manager can only assign Manager or User roles",
        });
      }

      // Enforce single Super Admin per account/company
      if (requestedRole === "super_admin" && currentUser.companyId) {
        const companyUsers = await storage.getUsersByCompanyId(
          currentUser.companyId,
        );
        const existingSuperAdmin = companyUsers.find(
          (u: any) => u.role === "super_admin",
        );
        if (existingSuperAdmin) {
          return res.status(400).json({
            error:
              "Each account can have only one Super Admin. Please assign an Admin or User role instead.",
          });
        }
      }

      // Generate invitation token (expires in 30 minutes)
      const invitationToken = EmailService.generateInvitationToken();
      const invitationExpires = new Date();
      invitationExpires.setMinutes(invitationExpires.getMinutes() + 30); // Expires in 30 minutes

      // Create user without password (password field will be null/undefined)
      // IMPORTANT: Assign companyId from current user for multi-tenancy
      const id = crypto.randomUUID();
      const user = await storage.createUser({
        id,
        email,
        firstName,
        lastName,
        role: requestedRole,
        companyId: currentUser.companyId || undefined, // Assign companyId for multi-tenancy
        invitationToken,
        invitationExpires,
      });

      // Link to employee if employeeId provided
      if (employeeId) {
        await storage.updateUser(user.id, { employeeId });
      }

      // Send invitation email
      try {
        const inviterName = `${currentUser.firstName} ${currentUser.lastName}`;
        await emailService.sendInvitationEmail(
          email,
          firstName,
          lastName,
          invitationToken,
          inviterName,
        );
      } catch (emailError: any) {
        console.error("Error sending invitation email:", emailError);
        // Don't fail user creation if email fails, but log it
      }

      res.json({
        ...decorateUserWithInvitation(user),
        invitationSent: true,
        invitationUrl: `${process.env.BASE_URL || "http://localhost:3000"}/accept-invitation?token=${invitationToken}`,
      });
    } catch (error: any) {
      console.error("Error creating user:", error);
      res.status(400).json({ error: error.message || "Failed to create user" });
    }
  });

  // Generate or regenerate an invitation link for an existing user
  app.post("/api/users/:id/invite", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const hasAccess = await hasAdminAccess(userId);
      if (!hasAccess) {
        return res
          .status(403)
          .json({ error: "Forbidden: Admin or Manager access required" });
      }

      const currentUser = await storage.getUser(userId);
      const targetUser = await storage.getUser(req.params.id);
      if (!targetUser) {
        return res.status(404).json({ error: "User not found" });
      }

      // Don't allow generating invitation links for users who have already accepted
      if (targetUser.invitationAccepted) {
        return res.status(400).json({
          error:
            "Invitation has already been accepted. Cannot generate a new link for this user.",
        });
      }

      // Admin cannot generate invitation links for Super Admin
      const targetRole = targetUser.role?.toLowerCase().replace(/[\s-]/g, "_");
      const isTargetSuperAdmin = targetRole === "super_admin";
      const isCurrentAdmin =
        currentUser?.role?.toLowerCase().replace(/[\s-]/g, "_") === "admin";
      const isCurrentSuperAdmin =
        currentUser?.role?.toLowerCase().replace(/[\s-]/g, "_") ===
        "super_admin";

      if (isCurrentAdmin && isTargetSuperAdmin && !isCurrentSuperAdmin) {
        return res.status(403).json({
          error:
            "Forbidden: Admin cannot generate invitation links for Super Admin",
        });
      }

      // Check if a link was generated within the last 30 minutes
      const INVITATION_COOLDOWN_MINUTES = 30;
      if (targetUser.invitationToken && targetUser.invitationExpires) {
        const expirationDate = new Date(targetUser.invitationExpires);
        const now = new Date();
        const timeDiff = expirationDate.getTime() - now.getTime();

        // If the link hasn't expired yet (still valid), prevent generating a new one
        if (timeDiff > 0) {
          const remainingMinutes = Math.ceil(timeDiff / (1000 * 60));
          const remainingSeconds = Math.ceil(timeDiff / 1000);
          return res.status(429).json({
            error: "Cannot generate new link yet",
            message: `You cannot create a new link until the current one expires. Please wait ${remainingMinutes} minute${remainingMinutes !== 1 ? "s" : ""}.`,
            remainingMinutes,
            remainingSeconds,
            expiresAt: targetUser.invitationExpires,
          });
        }
      }

      // Invalidate any existing invitation token by setting expiry to past
      // This ensures old links stop working immediately when a new one is generated
      if (targetUser.invitationToken) {
        await storage.updateUser(targetUser.id, {
          invitationExpires: new Date(0), // Set to epoch (1970) to expire immediately
        } as any);
      }

      // Generate a new invitation token and expiry (30 minutes from now)
      const invitationToken = EmailService.generateInvitationToken();
      const invitationExpires = new Date();
      invitationExpires.setMinutes(
        invitationExpires.getMinutes() + INVITATION_COOLDOWN_MINUTES,
      );

      const updatedUser = await storage.updateUser(targetUser.id, {
        invitationToken,
        invitationExpires,
        invitationAccepted: false,
      } as any);

      // Send invitation email
      try {
        const inviter = await storage.getUser(userId);
        const inviterName = inviter
          ? `${inviter.firstName} ${inviter.lastName}`
          : undefined;
        await emailService.sendInvitationEmail(
          updatedUser.email,
          updatedUser.firstName || "",
          updatedUser.lastName || "",
          invitationToken,
          inviterName,
        );
      } catch (emailError: any) {
        console.error("Error sending invitation email:", emailError);
        // Don't fail the request if email fails
      }

      res.json({
        ...decorateUserWithInvitation(updatedUser),
        invitationSent: true,
        invitationUrl: `${process.env.BASE_URL || "http://localhost:3000"}/accept-invitation?token=${invitationToken}`,
      });
    } catch (error: any) {
      console.error("Error generating invitation:", error);
      res
        .status(400)
        .json({ error: error.message || "Failed to generate invitation" });
    }
  });

  // Endpoint for users to update their own profile (including profileImageUrl)
  app.patch("/api/users/me", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const updateData: any = {};

      // Users can update their own profile fields
      if (req.body.firstName !== undefined)
        updateData.firstName = req.body.firstName;
      if (req.body.lastName !== undefined)
        updateData.lastName = req.body.lastName;
      if (req.body.profileImageUrl !== undefined)
        updateData.profileImageUrl = req.body.profileImageUrl;

      const user = await storage.updateUser(userId, updateData);
      res.json(user);
    } catch (error: any) {
      console.error("Error updating user profile:", error);
      res
        .status(400)
        .json({ error: error.message || "Failed to update profile" });
    }
  });

  app.patch("/api/users/:id", isAuthenticated, async (req: any, res) => {
    try {
      const currentUser = await storage.getUser(req.user.claims.sub);
      const currentRole = currentUser?.role
        ?.toLowerCase()
        .replace(/[\s-]/g, "_");

      // Allow Admin, Super Admin, and Manager to update users
      if (
        !currentUser ||
        (currentRole !== "admin" &&
          currentRole !== "super_admin" &&
          currentRole !== "manager")
      ) {
        return res
          .status(403)
          .json({ error: "Forbidden: Admin or Manager access required" });
      }

      const { id } = req.params;
      const targetUser = await storage.getUser(id);
      if (!targetUser) {
        return res.status(404).json({ error: "User not found" });
      }

      // Manager cannot edit Admin or Super Admin users
      if (currentRole === "manager") {
        const targetRole = targetUser.role
          ?.toLowerCase()
          .replace(/[\s-]/g, "_");
        if (targetRole === "admin" || targetRole === "super_admin") {
          return res.status(403).json({
            error: "Forbidden: Manager cannot edit Admin or Super Admin users",
          });
        }
      }

      const updateData: any = {};

      // Only allow updating specific fields
      if (req.body.firstName !== undefined)
        updateData.firstName = req.body.firstName;
      if (req.body.lastName !== undefined)
        updateData.lastName = req.body.lastName;
      if (req.body.profileImageUrl !== undefined)
        updateData.profileImageUrl = req.body.profileImageUrl;
      if (req.body.email !== undefined) {
        // Check if email is already taken by another user
        const existingUser = await storage.getUserByEmail(req.body.email);
        if (existingUser && existingUser.id !== id) {
          return res.status(400).json({ error: "Email already in use" });
        }
        updateData.email = req.body.email;
      }
      if (req.body.role !== undefined) {
        const requestedRole = req.body.role;
        // Only Super Admin can assign admin or super_admin roles
        if (
          (requestedRole === "admin" || requestedRole === "super_admin") &&
          currentRole !== "super_admin"
        ) {
          return res.status(403).json({
            error:
              "Forbidden: Only Super Admin can assign admin or super_admin roles",
          });
        }

        // Manager can only assign manager or user roles
        if (
          currentRole === "manager" &&
          requestedRole !== "manager" &&
          requestedRole !== "user"
        ) {
          return res.status(403).json({
            error: "Forbidden: Manager can only assign Manager or User roles",
          });
        }

        // Enforce single Super Admin per account/company on update
        if (requestedRole === "super_admin" && currentUser.companyId) {
          const companyUsers = await storage.getUsersByCompanyId(
            currentUser.companyId,
          );
          const existingSuperAdmin = companyUsers.find(
            (u: any) => u.role === "super_admin" && u.id !== id,
          );
          if (existingSuperAdmin) {
            return res.status(400).json({
              error:
                "Each account can have only one Super Admin. Please assign an Admin or User role instead.",
            });
          }
        }

        updateData.role = requestedRole;
      }
      if (req.body.employeeId !== undefined)
        updateData.employeeId = req.body.employeeId;
      if (req.body.isActive !== undefined) {
        // Only Super Admin and Admin can enable/disable users
        // But Admin cannot disable the Super Admin (account owner)
        if (typeof req.body.isActive !== "boolean") {
          return res.status(400).json({ error: "Invalid isActive value" });
        }

        const targetUser = await storage.getUser(id);
        if (!targetUser) {
          return res.status(404).json({ error: "User not found" });
        }

        if (
          targetUser.role === "super_admin" &&
          currentUser.role === "admin" &&
          req.body.isActive === false
        ) {
          return res.status(403).json({
            error: "Admin cannot disable the account owner (Super Admin)",
          });
        }

        updateData.isActive = req.body.isActive;
      }

      const user = await storage.updateUser(id, updateData);
      res.json(user);
    } catch (error: any) {
      console.error("Error updating user:", error);
      res.status(400).json({ error: error.message || "Failed to update user" });
    }
  });

  app.delete("/api/users/:id", isAuthenticated, async (req: any, res) => {
    try {
      const currentUser = await storage.getUser(req.user.claims.sub);
      if (
        !currentUser ||
        (currentUser.role !== "admin" && currentUser.role !== "super_admin")
      ) {
        return res
          .status(403)
          .json({ error: "Forbidden: Admin access required" });
      }

      const { id } = req.params;

      // Prevent deleting yourself
      if (id === currentUser.id) {
        return res
          .status(400)
          .json({ error: "Cannot delete your own account" });
      }

      // Prevent deleting the Super Admin (account owner)
      const targetUser = await storage.getUser(id);
      if (targetUser && targetUser.role === "super_admin") {
        return res
          .status(400)
          .json({ error: "Cannot delete the account owner (Super Admin)" });
      }

      await storage.deleteUser(id);
      res.json({ success: true });
    } catch (error: any) {
      console.error("Error deleting user:", error);
      res.status(400).json({ error: error.message || "Failed to delete user" });
    }
  });

  // Roles Management Routes (Super Admin only)
  app.get("/api/roles", isAuthenticated, async (req: any, res) => {
    try {
      const currentUser = await storage.getUser(req.user.claims.sub);
      if (!currentUser || currentUser.role !== "super_admin") {
        return res
          .status(403)
          .json({ error: "Forbidden: Super Admin access required" });
      }

      const roles = await storage.getRoles();
      res.json(roles);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/roles", isAuthenticated, async (req: any, res) => {
    try {
      const currentUser = await storage.getUser(req.user.claims.sub);
      if (!currentUser || currentUser.role !== "super_admin") {
        return res
          .status(403)
          .json({ error: "Forbidden: Super Admin access required" });
      }

      const { name, description } = req.body;
      if (!name) {
        return res.status(400).json({ error: "Role name is required" });
      }

      const role = await storage.createRole({ name, description });
      res.json(role);
    } catch (error: any) {
      console.error("Error creating role:", error);
      res.status(400).json({ error: error.message || "Failed to create role" });
    }
  });

  app.patch("/api/roles/:id", isAuthenticated, async (req: any, res) => {
    try {
      const currentUser = await storage.getUser(req.user.claims.sub);
      if (!currentUser || currentUser.role !== "super_admin") {
        return res
          .status(403)
          .json({ error: "Forbidden: Super Admin access required" });
      }

      const id = parseInt(req.params.id, 10);
      const { name, description } = req.body;

      const role = await storage.updateRole(id, { name, description });
      res.json(role);
    } catch (error: any) {
      console.error("Error updating role:", error);
      res.status(400).json({ error: error.message || "Failed to update role" });
    }
  });

  app.delete("/api/roles/:id", isAuthenticated, async (req: any, res) => {
    try {
      const currentUser = await storage.getUser(req.user.claims.sub);
      if (!currentUser || currentUser.role !== "super_admin") {
        return res
          .status(403)
          .json({ error: "Forbidden: Super Admin access required" });
      }

      const id = parseInt(req.params.id, 10);
      await storage.deleteRole(id);
      res.json({ success: true });
    } catch (error: any) {
      console.error("Error deleting role:", error);
      res.status(400).json({ error: error.message || "Failed to delete role" });
    }
  });

  // Permissions Management Routes
  app.get("/api/permissions", isAuthenticated, async (req: any, res) => {
    try {
      const currentUser = await storage.getUser(req.user.claims.sub);
      if (!currentUser || currentUser.role !== "super_admin") {
        return res
          .status(403)
          .json({ error: "Forbidden: Super Admin access required" });
      }

      const permissions = await storage.getPermissions();
      res.json(permissions);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Role Permissions Routes
  app.get(
    "/api/roles/:id/permissions",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const currentUser = await storage.getUser(req.user.claims.sub);
        if (!currentUser || currentUser.role !== "super_admin") {
          return res
            .status(403)
            .json({ error: "Forbidden: Super Admin access required" });
        }

        const roleId = parseInt(req.params.id, 10);
        const permissions = await storage.getRolePermissions(roleId);
        res.json(permissions);
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  app.put(
    "/api/roles/:id/permissions",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const currentUser = await storage.getUser(req.user.claims.sub);
        if (!currentUser || currentUser.role !== "super_admin") {
          return res
            .status(403)
            .json({ error: "Forbidden: Super Admin access required" });
        }

        const roleId = parseInt(req.params.id, 10);
        const { permissionIds } = req.body;

        if (!Array.isArray(permissionIds)) {
          return res
            .status(400)
            .json({ error: "permissionIds must be an array" });
        }

        await storage.setRolePermissions(roleId, permissionIds);
        res.json({ success: true });
      } catch (error: any) {
        console.error("Error setting role permissions:", error);
        res
          .status(400)
          .json({ error: error.message || "Failed to set role permissions" });
      }
    },
  );

  // User Roles Routes
  app.get("/api/users/:id/roles", isAuthenticated, async (req: any, res) => {
    try {
      const currentUser = await storage.getUser(req.user.claims.sub);
      if (
        !currentUser ||
        (currentUser.role !== "admin" && currentUser.role !== "super_admin")
      ) {
        return res
          .status(403)
          .json({ error: "Forbidden: Admin access required" });
      }

      const userId = req.params.id;
      const userRoles = await storage.getUserRoles(userId);
      res.json(userRoles);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.put("/api/users/:id/roles", isAuthenticated, async (req: any, res) => {
    try {
      const currentUser = await storage.getUser(req.user.claims.sub);
      if (
        !currentUser ||
        (currentUser.role !== "admin" && currentUser.role !== "super_admin")
      ) {
        return res
          .status(403)
          .json({ error: "Forbidden: Admin access required" });
      }

      const userId = req.params.id;
      const { roleIds } = req.body;

      if (!Array.isArray(roleIds)) {
        return res.status(400).json({ error: "roleIds must be an array" });
      }

      await storage.setUserRoles(userId, roleIds);
      res.json({ success: true });
    } catch (error: any) {
      console.error("Error setting user roles:", error);
      res
        .status(400)
        .json({ error: error.message || "Failed to set user roles" });
    }
  });

  // Initialize permissions (run once)
  app.post(
    "/api/permissions/initialize",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const currentUser = await storage.getUser(req.user.claims.sub);
        if (!currentUser || currentUser.role !== "super_admin") {
          return res
            .status(403)
            .json({ error: "Forbidden: Super Admin access required" });
        }

        await storage.initializePermissions();
        res.json({
          success: true,
          message: "Permissions initialized successfully",
        });
      } catch (error: any) {
        console.error("Error initializing permissions:", error);
        res
          .status(500)
          .json({ error: error.message || "Failed to initialize permissions" });
      }
    },
  );

  // Get user permissions
  app.get("/api/user/permissions", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { getUserPermissions } = await import("./permissions");
      const permissions = await getUserPermissions(userId, storage);
      res.json(permissions);
    } catch (error: any) {
      console.error("Error fetching user permissions:", error);
      res
        .status(500)
        .json({ error: error.message || "Failed to fetch permissions" });
    }
  });

  app.post(
    "/api/auth/change-password",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const { currentPassword, newPassword } = req.body;

        if (!currentPassword || !newPassword) {
          return res.status(400).json({
            message: "Current password and new password are required",
          });
        }

        if (newPassword.length < 8) {
          return res.status(400).json({
            message: "New password must be at least 8 characters long",
          });
        }

        // Validate password strength
        const hasUppercase = /[A-Z]/.test(newPassword);
        const hasLowercase = /[a-z]/.test(newPassword);
        const hasNumber = /[0-9]/.test(newPassword);
        const hasSpecial = /[^A-Za-z0-9]/.test(newPassword);

        if (!hasUppercase || !hasLowercase || !hasNumber || !hasSpecial) {
          return res.status(400).json({
            message:
              "Password must contain uppercase, lowercase, number, and special character",
          });
        }

        const userId = req.user.claims.sub;

        // Check if user has a password set
        const user = await storage.getUser(userId);
        if (!user) {
          return res.status(404).json({ message: "User not found" });
        }

        if (!user.password) {
          return res.status(400).json({
            message:
              "No password is currently set for this account. Please contact your administrator to set up password authentication.",
          });
        }

        // Change the password through storage
        const success = await storage.changeUserPassword(
          userId,
          currentPassword,
          newPassword,
        );

        if (!success) {
          return res
            .status(401)
            .json({ message: "Current password is incorrect" });
        }

        res.json({ message: "Password changed successfully" });
      } catch (error: any) {
        console.error("Error changing password:", error);
        res
          .status(500)
          .json({ message: error.message || "Failed to change password" });
      }
    },
  );

  // Email/Password Sign Up
  app.post("/api/auth/signup", async (req: any, res) => {
    try {
      const { email, password, firstName, lastName, invitationToken } =
        req.body;

      if (!email || !password || !firstName || !lastName) {
        return res.status(400).json({ message: "All fields are required" });
      }

      if (password.length < 8) {
        return res
          .status(400)
          .json({ message: "Password must be at least 8 characters long" });
      }

      // Handle invitation-based signup
      if (invitationToken) {
        // Validate invitation token
        const invitedUser =
          await storage.getUserByInvitationToken(invitationToken);
        if (!invitedUser) {
          return res.status(400).json({ message: "Invalid invitation token" });
        }

        if (invitedUser.invitationAccepted) {
          return res
            .status(400)
            .json({ message: "This invitation has already been accepted" });
        }

        if (
          invitedUser.invitationExpires &&
          new Date(invitedUser.invitationExpires) < new Date()
        ) {
          return res
            .status(400)
            .json({ message: "This invitation has expired" });
        }

        // Verify email matches invitation
        if (invitedUser.email.toLowerCase() !== email.toLowerCase()) {
          return res
            .status(400)
            .json({ message: "Email does not match the invitation" });
        }

        // Accept invitation and set password
        const user = await storage.acceptInvitation(invitationToken, password);

        // Create employee record for the user
        try {
          // Generate unique employee ID
          const employees = await storage.getEmployees();
          const existingIds = employees.map(
            (emp) => parseInt(emp.employeeId.replace(/\D/g, "")) || 0,
          );
          const nextId =
            existingIds.length > 0 ? Math.max(...existingIds) + 1 : 1;
          const employeeId = `EMP${String(nextId).padStart(4, "0")}`;

          // Get company settings for default currency
          const companySettings = await storage.getCompanySettings();
          const defaultCurrency = companySettings?.defaultCurrency || "PKR";

          // Create employee
          if (!user.companyId) {
            throw new Error("User must be associated with a company");
          }
          const employee = await storage.createEmployee({
            employeeId,
            firstName: user.firstName,
            lastName: user.lastName,
            email: user.email,
            status: "active",
            companyId: user.companyId, // Multi-tenant: company association
            // currency: defaultCurrency, // Removed to fix type error
          } as any);

          // Link user to employee
          if (employee) {
            await storage.updateUser(user.id, { employeeId: employee.id });
          }
        } catch (employeeError: any) {
          console.error(
            "Error creating employee for invited user:",
            employeeError,
          );
          // Don't fail signup if employee creation fails, but log it
        }

        // Create session for the new user (include companyId for multi-tenancy)
        const userSession = {
          id: user.id,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          companyId: user.companyId, // Include companyId in session for multi-tenancy
          expires_at: Date.now() + 7 * 24 * 60 * 60 * 1000, // 7 days from now
        };

        req.login(userSession, (err: any) => {
          if (err) {
            console.error("Login error:", err);
            return res
              .status(500)
              .json({ message: "Failed to create session" });
          }
          const { password: _, ...userWithoutPassword } = user;
          res.json({
            message: "Account created successfully. Welcome to the team!",
            user: userWithoutPassword,
          });
        });
        return;
      }

      // Regular signup (no invitation) - Multi-tenant signup
      const { companyName } = req.body;

      if (!companyName) {
        return res.status(400).json({ message: "Company name is required" });
      }

      // Use signup service to create company, user, and subscription
      const { signupService } =
        await import("./modules/auth/signup-service.js");
      const result = await signupService.signup({
        email,
        password,
        firstName,
        lastName,
        companyName,
      });

      // Ensure we have the updated user with correct companyId
      // Fetch fresh from database to ensure we have the latest companyId
      const freshUser = await storage.getUser(result.user.id);
      if (!freshUser || !freshUser.companyId) {
        console.error(
          "[SIGNUP] User created but companyId not set properly:",
          result.user.id,
        );
        return res
          .status(500)
          .json({ message: "Failed to associate user with company" });
      }

      // Create session for the new user (compatible with existing OIDC session structure)
      const userSession = {
        id: freshUser.id,
        email: freshUser.email,
        firstName: freshUser.firstName,
        lastName: freshUser.lastName,
        companyId: freshUser.companyId, // Use fresh user's companyId
        expires_at: Date.now() + 7 * 24 * 60 * 60 * 1000, // 7 days from now
      };

      console.log(
        `[SIGNUP] Created session for user ${freshUser.id} with companyId: ${freshUser.companyId}`,
      );

      req.login(userSession, (err: any) => {
        if (err) {
          console.error("Login error:", err);
          return res.status(500).json({ message: "Failed to create session" });
        }
        // Remove password from response
        const { password: _, ...userWithoutPassword } = result.user;
        res.json({
          message: "Account created successfully with 3-day free trial",
          user: userWithoutPassword,
          company: result.company,
        });
      });
    } catch (error: any) {
      console.error("Error during signup:", error);
      res
        .status(500)
        .json({ message: error.message || "Failed to create account" });
    }
  });

  // Email/Password Sign In
  app.post("/api/auth/signin", async (req: any, res) => {
    try {
      // Ensure JSON response
      res.setHeader("Content-Type", "application/json");

      const { email, password } = req.body;

      if (!email || !password) {
        return res
          .status(400)
          .json({ message: "Email and password are required" });
      }

      // Authenticate user
      const user = await storage.authenticateUser(email, password);
      if (!user) {
        return res.status(401).json({ message: "Invalid email or password" });
      }

      // Check subscription status using the new multi-tenant system (by companyId)
      // Only check in production, skip in development for easier testing
      if (process.env.NODE_ENV === "production") {
        try {
          // Ensure user has a companyId
          if (!user.companyId) {
            console.error(`[SIGNIN] User ${user.id} has no companyId`);
            return res.status(500).json({
              message: "Account configuration error. Please contact support.",
            });
          }

          // Use the new subscription service that checks by companyId
          const { subscriptionService } =
            await import("./modules/subscriptions/service");
          const subscriptionStatus =
            await subscriptionService.checkSubscriptionStatus(user.companyId);

          if (!subscriptionStatus.isActive) {
            return res.status(403).json({
              message:
                "Your trial has expired. Please subscribe to a paid plan to continue using StaffSynth.",
              subscriptionExpired: true,
              subscription: subscriptionStatus.subscription,
            });
          }
        } catch (subError: any) {
          console.error("[SIGNIN] Subscription check error:", subError);
          // Continue with login even if subscription check fails to avoid blocking users
        }
      }

      // Create session (compatible with existing OIDC session structure)
      const userSession = {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        companyId: user.companyId,
        expires_at: Date.now() + 7 * 24 * 60 * 60 * 1000, // 7 days from now
      };

      req.login(userSession, (err: any) => {
        if (err) {
          console.error("Login error:", err);
          if (!res.headersSent) {
            return res
              .status(500)
              .json({ message: "Failed to create session" });
          }
          return;
        }
        // Remove password from response
        const { password: _, ...userWithoutPassword } = user;
        if (!res.headersSent) {
          res.json({
            message: "Signed in successfully",
            user: userWithoutPassword,
          });
        }
      });
    } catch (error: any) {
      console.error("Error during signin:", error);
      if (!res.headersSent) {
        res.status(500).json({
          message: error.message || "Failed to sign in",
          error: "Internal server error",
        });
      }
    }
  });

  // Forgot Password (Password Reset Request)
  app.post("/api/auth/forgot-password", async (req: any, res) => {
    try {
      const { email } = req.body;

      if (!email) {
        return res.status(400).json({ message: "Email is required" });
      }

      // Check if user exists
      const user = await storage.getUserByEmail(email);
      if (!user) {
        // For security, don't reveal if email exists or not
        return res.json({
          message:
            "If an account with that email exists, a password reset link has been sent",
        });
      }

      // TODO: generate token, store, send email

      console.log(`Password reset requested for: ${email}`);
      res.json({
        message:
          "If an account with that email exists, a password reset link has been sent",
      });
    } catch (error: any) {
      console.error("Error during forgot password:", error);
      res.status(500).json({
        message: error.message || "Failed to process password reset request",
      });
    }
  });

  // Subscription routes
  app.get(
    "/api/subscription/status",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const userId = req.user.claims.sub || req.user.id;
        const user = await storage.getUser(userId);

        if (!user) {
          return res.status(404).json({ message: "User not found" });
        }

        if (!user.companyId) {
          return res.status(404).json({ message: "No company found for user" });
        }

        // Use the new subscription service that checks by companyId
        const { subscriptionService } =
          await import("./modules/subscriptions/service");
        const subscriptionStatus =
          await subscriptionService.checkSubscriptionStatus(user.companyId);

        if (!subscriptionStatus.subscription) {
          return res.status(404).json({ message: "No subscription found" });
        }

        // Calculate days remaining
        const now = new Date();
        const expiryDate = new Date(subscriptionStatus.subscription.expiryDate);
        const daysRemaining = Math.ceil(
          (expiryDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24),
        );

        res.json({
          ...subscriptionStatus.subscription,
          isActive: subscriptionStatus.isActive,
          daysRemaining: daysRemaining > 0 ? daysRemaining : 0,
          plan: subscriptionStatus.plan,
          userLimit: subscriptionStatus.userLimit,
        });
      } catch (error: any) {
        console.error("Error fetching subscription status:", error);
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Change subscription plan (upgrade/downgrade)
  app.post(
    "/api/subscription/change-plan",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const userId = req.user.claims.sub || req.user.id;
        const user = await storage.getUser(userId);

        if (!user) {
          return res.status(404).json({ error: "User not found" });
        }

        if (!user.companyId) {
          return res.status(400).json({ error: "No company found for user" });
        }

        // Check if user is super admin
        const normalizedRole = user.role?.toLowerCase().replace(/[\s-]/g, "_");
        const isSuperAdmin =
          normalizedRole === "super_admin" ||
          /super.*admin/i.test(user.role || "");

        if (!isSuperAdmin) {
          return res
            .status(403)
            .json({ error: "Forbidden: Super Admin access required" });
        }

        const { planSlug } = req.body;
        if (!planSlug) {
          return res.status(400).json({ error: "Plan slug is required" });
        }

        const { subscriptionService } =
          await import("./modules/subscriptions/service");
        const { subscriptionPlanService } =
          await import("./modules/subscription-plans/service");

        // Get the plan by slug
        const plan = await subscriptionPlanService.findBySlug(planSlug);
        if (!plan) {
          return res.status(404).json({ error: "Subscription plan not found" });
        }

        // Get current subscription
        const currentSubscription = await subscriptionService.findByCompanyId(
          user.companyId,
        );

        if (currentSubscription) {
          // Update existing subscription
          const updated = await subscriptionService.update(
            currentSubscription.id,
            {
              planId: plan.id,
            },
          );

          if (!updated) {
            return res
              .status(500)
              .json({ error: "Failed to update subscription" });
          }

          res.json({
            message: `Successfully changed plan to ${plan.name}`,
            subscription: updated,
            plan,
          });
        } else {
          // Create new subscription
          const now = new Date();
          const expiryDate = new Date(now);
          expiryDate.setDate(
            expiryDate.getDate() + (plan.monthlyPrice > 0 ? 30 : 3),
          ); // 30 days for paid, 3 days for trial

          const newSubscription = await subscriptionService.create({
            companyId: user.companyId,
            planId: plan.id,
            status: "active",
            startDate: now,
            expiryDate,
          });

          res.json({
            message: `Successfully subscribed to ${plan.name}`,
            subscription: newSubscription,
            plan,
          });
        }
      } catch (error: any) {
        console.error("Error changing subscription plan:", error);
        res.status(500).json({
          error: error.message || "Failed to change subscription plan",
        });
      }
    },
  );

  app.post(
    "/api/subscription/upgrade",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const userId = req.user.claims.sub;
        const subscription = await storage.getUserSubscription(userId);

        if (!subscription) {
          return res.status(404).json({ message: "No subscription found" });
        }

        // Get Tier 1 plan from database
        const { subscriptionPlanService } =
          await import("./modules/subscription-plans/service");
        const tier1Plan = await subscriptionPlanService.findBySlug("tier-1");

        if (!tier1Plan) {
          return res
            .status(404)
            .json({ message: "Tier 1 subscription plan not found" });
        }

        // Calculate new expiry date (30 days from now for monthly plan)
        const now = new Date();
        const newExpiryDate = new Date(now);
        newExpiryDate.setDate(newExpiryDate.getDate() + 30);

        // Update subscription to tier-1 plan
        const updatedSubscription = await storage.updateSubscription(
          subscription.id,
          {
            planType: "paid",
            status: "active",
            monthlyPrice: tier1Plan.monthlyPrice.toString(),
            expiryDate: newExpiryDate,
          },
        );

        res.json({
          message: "Successfully upgraded to paid plan!",
          subscription: updatedSubscription,
        });
      } catch (error: any) {
        console.error("Error upgrading subscription:", error);
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Employee routes

  // Get all employees
  app.get("/api/employees", isAuthenticated, async (req: any, res) => {
    try {
      // Get companyId from session first, then fallback to database
      let companyId = req.user.companyId;

      if (!companyId) {
        const userId = req.user.claims.sub;
        const currentUser = await storage.getUser(userId);
        companyId = currentUser?.companyId || undefined;
      }

      const employees = await storage.getEmployees(companyId);
      res.json(employees);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Get a single employee
  app.get("/api/employees/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      const employee = await storage.getEmployee(id);
      if (!employee)
        return res.status(404).json({ error: "Employee not found" });
      res.json(employee);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Create a new employee
  app.post("/api/employees", isAuthenticated, async (req: any, res) => {
    try {
      // Get companyId from authenticated user
      const companyId = req.user?.companyId;
      if (!companyId) {
        return res
          .status(400)
          .json({ error: "User must be associated with a company" });
      }

      // Validate incoming data with Zod
      const validatedRaw = insertEmployeeSchema.parse(req.body);

      if (validatedRaw.departmentId) {
        const department = await storage.getDepartment(
          validatedRaw.departmentId,
          companyId,
        );
        if (!department) {
          return res.status(400).json({ error: "Department not found" });
        }
        if ((department as any).isActive === false) {
          return res
            .status(400)
            .json({ error: "Cannot assign employee to a disabled department." });
        }
      }

      // Get default currency from company settings
      const companySettings = await storage.getCompanySettings(companyId);
      const defaultCurrency = companySettings?.defaultCurrency || "PKR";

      // Build a complete InsertEmployee object with all required fields
      // Ensure status is always a string
      const employeeStatus: string = validatedRaw.status
        ? String(validatedRaw.status)
        : "active";

      if (!companyId) {
        return res
          .status(400)
          .json({ error: "User must be associated with a company" });
      }

      const validated = {
        employeeId: validatedRaw.employeeId,
        firstName: validatedRaw.firstName,
        lastName: validatedRaw.lastName,
        email: validatedRaw.email,
        phone: validatedRaw.phone ?? null,
        departmentId: validatedRaw.departmentId ?? null,
        shiftId: validatedRaw.shiftId ?? null,
        position: validatedRaw.position ?? "",
        photoUrl: validatedRaw.photoUrl ?? "",
        // Only store biometricId if non-empty (empty string conflicts with sparse unique index)
        biometricId: (validatedRaw as any).biometricId?.trim() || null,
        basicSalary: validatedRaw.basicSalary ?? 0,
        medicalAllowance: validatedRaw.medicalAllowance ?? 0,
        transportationAllowance: validatedRaw.transportationAllowance ?? 0,
        hourlyRate: validatedRaw.hourlyRate ?? undefined,
        overtimeHourlyRate:
          (validatedRaw as any).overtimeHourlyRate ?? undefined,
        monthlySalary: validatedRaw.monthlySalary ?? undefined,
        salaryType: validatedRaw.salaryType ?? "monthly",
        overtimeRate: validatedRaw.overtimeRate ?? 1.5,
        overtimeEligible: (validatedRaw as any).overtimeEligible ?? false,
        isExemptEmployee: (validatedRaw as any).isExemptEmployee ?? false,
        monthlyTaxDeduction: validatedRaw.monthlyTaxDeduction ?? undefined,
        currency: validatedRaw.currency ?? defaultCurrency,
        status: employeeStatus as string,
        companyId, // Add companyId from session (MongoDB field, not in PostgreSQL schema)
      } as InsertEmployee & { companyId: string };

      // Create employee
      const employee = await storage.createEmployee(validated as any);

      res.json(employee);
    } catch (error: any) {
      console.error("Error creating employee:", error);
      res.status(400).json({ error: error.message });
    }
  });

  // Update an existing employee
  app.patch("/api/employees/:id", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      const id = parseInt(req.params.id, 10);

      // Verify employee belongs to company
      const existingEmployee = await storage.getEmployee(id, companyId);
      if (!existingEmployee) {
        return res.status(404).json({ error: "Employee not found" });
      }
      if (companyId && existingEmployee.companyId !== companyId) {
        return res.status(403).json({ error: "Access denied" });
      }

      console.log(
        `Updating employee ${id} with data:`,
        JSON.stringify(req.body, null, 2),
      );

      // Validate update data (all fields optional)
      // The schema will handle type coercion (strings to numbers) automatically
      const validated = insertEmployeeSchema.partial().parse(req.body);
      console.log("Validated update data:", JSON.stringify(validated, null, 2));

      if (validated.departmentId) {
        const department = await storage.getDepartment(
          validated.departmentId,
          companyId,
        );
        if (!department) {
          return res.status(400).json({ error: "Department not found" });
        }
        if ((department as any).isActive === false) {
          return res
            .status(400)
            .json({ error: "Cannot assign employee to a disabled department." });
        }
      }

      // Ensure salary fields are properly handled - use validated values or keep existing defaults
      const finalData: any = { ...validated };

      // Only include salary fields if they were provided in the request
      // The schema validation already converted them to numbers if needed
      if ("basicSalary" in req.body) {
        finalData.basicSalary = validated.basicSalary ?? 0;
      }
      if ("medicalAllowance" in req.body) {
        finalData.medicalAllowance = validated.medicalAllowance ?? 0;
      }
      if ("transportationAllowance" in req.body) {
        finalData.transportationAllowance =
          validated.transportationAllowance ?? 0;
      }
      if ("hourlyRate" in req.body) {
        finalData.hourlyRate = validated.hourlyRate ?? null;
      }
      if ("monthlySalary" in req.body) {
        finalData.monthlySalary = validated.monthlySalary ?? null;
      }
      if ("overtimeRate" in req.body) {
        finalData.overtimeRate = validated.overtimeRate ?? 1.5;
      }
      if ("overtimeEligible" in req.body) {
        finalData.overtimeEligible = (validated as any).overtimeEligible ?? false;
      }
      if ("monthlyTaxDeduction" in req.body) {
        finalData.monthlyTaxDeduction = validated.monthlyTaxDeduction ?? null;
      }
      if ("currency" in req.body) {
        finalData.currency = validated.currency ?? "PKR";
      }
      if ("salaryType" in req.body) {
        finalData.salaryType = validated.salaryType ?? "monthly";
      }

      // Normalize biometricId: empty string → null (sparse unique index allows multiple nulls but not multiple "")
      if ("biometricId" in finalData) {
        const bid = String(finalData.biometricId ?? "").trim();
        finalData.biometricId = bid || null;
      }

      console.log(
        "Final data being sent to storage:",
        JSON.stringify(finalData, null, 2),
      );

      const employee = await storage.updateEmployee(id, finalData);
      console.log(
        "Updated employee returned:",
        JSON.stringify(employee, null, 2),
      );

      res.json(employee);
    } catch (error: any) {
      console.error(`Error updating employee ${req.params.id}:`, error);
      res.status(400).json({ error: error.message });
    }
  });

  // Delete employee
  app.delete("/api/employees/:id", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      const id = parseInt(req.params.id, 10);

      // Verify employee belongs to company
      const employee = await storage.getEmployee(id, companyId);
      if (!employee) {
        return res.status(404).json({ error: "Employee not found" });
      }
      if (companyId && employee.companyId !== companyId) {
        return res.status(403).json({ error: "Access denied" });
      }

      await storage.deleteEmployee(id);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Department routes
  app.get("/api/departments", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      if (!companyId) {
        return res
          .status(400)
          .json({ error: "User must be associated with a company" });
      }
      const departments = await storage.getDepartments(companyId);
      res.json(departments);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/departments", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      if (!companyId) {
        return res
          .status(400)
          .json({ error: "User must be associated with a company" });
      }
      const validated = insertDepartmentSchema.parse(req.body);
      const department = await storage.createDepartment({
        ...validated,
        companyId,
      });
      res.json(department);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.patch("/api/departments/:id", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      if (!companyId) {
        return res
          .status(400)
          .json({ error: "User must be associated with a company" });
      }
      const id = parseInt(req.params.id, 10);
      if (Number.isNaN(id)) {
        return res.status(400).json({ error: "Invalid department ID" });
      }
      const validated = insertDepartmentSchema.partial().parse(req.body);
      const department = await storage.updateDepartment(id, validated, companyId);
      res.json(department);
    } catch (error: any) {
      const status = error.message === "Department not found" ? 404 : 400;
      res.status(status).json({ error: error.message });
    }
  });

  app.delete("/api/departments/:id", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      if (!companyId) {
        return res
          .status(400)
          .json({ error: "User must be associated with a company" });
      }
      const id = parseInt(req.params.id, 10);
      if (Number.isNaN(id)) {
        return res.status(400).json({ error: "Invalid department ID" });
      }
      await storage.deleteDepartment(id, companyId);
      res.json({ success: true });
    } catch (error: any) {
      const status =
        error.message === "Department not found"
          ? 404
          : error.message.includes("assigned employees")
            ? 409
            : 500;
      res.status(status).json({ error: error.message });
    }
  });

  // Shift routes
  app.get("/api/shifts", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      const shifts = await storage.getShifts(companyId);
      res.json(shifts);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/shifts/:id", isAuthenticated, async (req: any, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      const shift = await storage.getShift(id);
      if (!shift) {
        return res.status(404).json({ error: "Shift not found" });
      }
      // Verify shift belongs to user's company
      const companyId = req.user?.companyId;
      if (companyId && shift.companyId !== companyId) {
        return res.status(403).json({ error: "Access denied" });
      }
      res.json(shift);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/shifts", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      if (!companyId) {
        return res
          .status(400)
          .json({ error: "User must be associated with a company" });
      }
      const validated = insertShiftSchema.parse(req.body);
      // Convert null to undefined for optional number fields
      const shiftData = {
        ...validated,
        companyId,
        clockInLateMargin: validated.clockInLateMargin ?? undefined,
        clockOutEarlyMargin: validated.clockOutEarlyMargin ?? undefined,
      };
      const shift = await storage.createShift(shiftData);
      res.json(shift);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.patch("/api/shifts/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      const validated = insertShiftSchema.partial().parse(req.body);
      // Convert null to undefined for optional number fields
      const shiftData = {
        ...validated,
        clockInLateMargin: validated.clockInLateMargin ?? undefined,
        clockOutEarlyMargin: validated.clockOutEarlyMargin ?? undefined,
      };
      const shift = await storage.updateShift(id, shiftData);
      res.json(shift);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.delete("/api/shifts/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      await storage.deleteShift(id);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Attendance events endpoint (Server-Sent Events for real-time updates)
  app.get("/api/attendance/events", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      if (!companyId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      // Set headers for SSE
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      res.setHeader("X-Accel-Buffering", "no"); // Disable nginx buffering

      // Import unified events service
      const { unifiedEventsService } =
        await import("./services/unified-events-service");

      // Send initial connection message
      res.write(
        `data: ${JSON.stringify({
          type: "connected",
          companyId,
          changeStreamsAvailable:
            unifiedEventsService.isChangeStreamsAvailable(),
        })}\n\n`,
      );

      // Event handler that filters by companyId
      const eventHandler = (eventData: any) => {
        // Normalise both sides before comparing — guards against any whitespace
        // or representation differences that would silently drop every SSE event.
        const eventCid = String(eventData.companyId ?? "").trim();
        const userCid = String(companyId ?? "").trim();
        // console.log('[SSE] Event fired', {
        //   eventCompanyId: eventCid,
        //   userCompanyId: userCid,
        //   type: eventData.type,
        //   action: eventData.action,
        //   match: eventCid === userCid,
        // });
        if (eventCid === userCid) {
          res.write(`data: ${JSON.stringify(eventData)}\n\n`);
        }
      };

      // Listen to all relevant events from unified events service
      unifiedEventsService.on("attendance.created", eventHandler);
      unifiedEventsService.on("attendance.updated", eventHandler);
      unifiedEventsService.on("attendance.deleted", eventHandler);
      unifiedEventsService.on("device.status.changed", eventHandler);
      unifiedEventsService.on("device.sync.completed", eventHandler);
      unifiedEventsService.on("device.sync.status.changed", eventHandler);
      unifiedEventsService.on("EMPLOYEE_SYNC_UPDATED", eventHandler);

      // Clean up on client disconnect
      req.on("close", () => {
        unifiedEventsService.off("attendance.created", eventHandler);
        unifiedEventsService.off("attendance.updated", eventHandler);
        unifiedEventsService.off("attendance.deleted", eventHandler);
        unifiedEventsService.off("device.status.changed", eventHandler);
        unifiedEventsService.off("device.sync.completed", eventHandler);
        unifiedEventsService.off("device.sync.status.changed", eventHandler);
        res.end();
      });
    } catch (error: any) {
      console.error("Error in attendance events endpoint:", error);
      if (!res.headersSent) {
        res.status(500).json({ error: error.message });
      } else {
        res.end();
      }
    }
  });

  // Canonical daily attendance list
  app.get("/api/attendance/list", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      if (!companyId) {
        return res
          .status(403)
          .json({ error: "User not associated with a company" });
      }

      const companySettings = await storage.getCompanySettings(companyId);
      const timezone = companySettings?.timezone || "UTC";
      const { fromZonedTime } = await import("date-fns-tz");

      const dateParam = req.query?.date;
      let targetDate = new Date();

      if (dateParam) {
        const dateStr = String(dateParam);
        const parts = dateStr.split("-").map((v) => parseInt(v, 10));
        if (parts.length === 3 && parts.every((v) => Number.isFinite(v))) {
          const [year, month, day] = parts;
          const local = new Date(year, month - 1, day, 0, 0, 0, 0);
          targetDate = fromZonedTime(local, timezone);
        } else {
          const parsed = new Date(dateStr);
          if (isNaN(parsed.getTime())) {
            return res
              .status(400)
              .json({ error: "Invalid date format (expected YYYY-MM-DD)" });
          }
          targetDate = parsed;
        }
      }

      const { getDailyAttendance } =
        await import("./services/attendance-daily-canonical");
      const data = await getDailyAttendance(companyId, targetDate);

      res.json(data);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Attendance range (canonical)
  app.get("/api/attendance/range", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      if (!companyId) {
        return res
          .status(403)
          .json({ error: "User not associated with a company" });
      }

      const startParam = req.query?.start;
      const endParam = req.query?.end;
      if (!startParam || !endParam) {
        return res
          .status(400)
          .json({ error: "start and end are required (YYYY-MM-DD)" });
      }

      const companySettings = await storage.getCompanySettings(companyId);
      const timezone = companySettings?.timezone || "UTC";

      const parseDateParam = (value: string): Date | null => {
        const parts = value.split("-").map((v) => parseInt(v, 10));
        if (parts.length === 3 && parts.every((v) => Number.isFinite(v))) {
          const [year, month, day] = parts;
          const local = new Date(year, month - 1, day, 0, 0, 0, 0);
          return fromZonedTime(local, timezone);
        }
        const parsed = new Date(value);
        if (isNaN(parsed.getTime())) return null;
        return parsed;
      };

      const startDate = parseDateParam(String(startParam));
      const endDate = parseDateParam(String(endParam));
      if (!startDate || !endDate) {
        return res.status(400).json({ error: "Invalid start/end date format" });
      }

      const { getDailyAttendanceRange } =
        await import("./services/attendance-range-evaluator");
      const data = await getDailyAttendanceRange(companyId, startDate, endDate);

      res.json(data);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Attendance PDF report (canonical range)
  app.get(
    "/api/attendance/report/pdf",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(403)
            .json({ error: "User not associated with a company" });
        }

        const startParam = req.query?.start;
        const endParam = req.query?.end;
        if (!startParam || !endParam) {
          return res
            .status(400)
            .json({ error: "start and end are required (YYYY-MM-DD)" });
        }

        const companySettings = await storage.getCompanySettings(companyId);
        const timezone = companySettings?.timezone || "UTC";

        const parseDateParam = (value: string): Date | null => {
          const parts = value.split("-").map((v) => parseInt(v, 10));
          if (parts.length === 3 && parts.every((v) => Number.isFinite(v))) {
            const [year, month, day] = parts;
            const local = new Date(year, month - 1, day, 0, 0, 0, 0);
            return fromZonedTime(local, timezone);
          }
          const parsed = new Date(value);
          if (isNaN(parsed.getTime())) return null;
          return parsed;
        };

        const startDate = parseDateParam(String(startParam));
        const endDate = parseDateParam(String(endParam));
        if (!startDate || !endDate) {
          return res
            .status(400)
            .json({ error: "Invalid start/end date format" });
        }

        const { getDailyAttendanceRange } =
          await import("./services/attendance-range-evaluator");
        const data = await getDailyAttendanceRange(
          companyId,
          startDate,
          endDate,
        );

        const templatePath = path.join(
          process.cwd(),
          "server",
          "templates",
          "attendance-report.html",
        );
        const template = fs.readFileSync(templatePath, "utf8");

        const escapeHtml = (value: string) =>
          value
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/\"/g, "&quot;")
            .replace(/'/g, "&#039;");

        const formatDate = (value: Date | null) => {
          if (!value) return "-";
          const zoned = toZonedTime(value, timezone);
          return `${zoned.getFullYear()}-${String(zoned.getMonth() + 1).padStart(2, "0")}-${String(zoned.getDate()).padStart(2, "0")}`;
        };

        const formatTime = (value: Date | null) => {
          if (!value) return "-";
          const zoned = toZonedTime(value, timezone);
          return `${String(zoned.getHours()).padStart(2, "0")}:${String(zoned.getMinutes()).padStart(2, "0")}`;
        };

        const formatDuration = (minutes: number) => {
          if (!Number.isFinite(minutes) || minutes <= 0) return "-";
          const hours = Math.floor(minutes / 60);
          const mins = Math.floor(minutes % 60);
          return `${hours}h ${mins}m`;
        };

        const rows = data
          .map(
            (r) => `
        <tr>
          <td>${escapeHtml(r.employee || "")}</td>
          <td>${escapeHtml(formatDate(r.date))}</td>
          <td>${escapeHtml(formatTime(r.clockIn))}</td>
          <td>${escapeHtml(formatTime(r.clockOut))}</td>
          <td>${escapeHtml(formatDuration(r.duration))}</td>
          <td>${escapeHtml(r.status || "")}</td>
          <td>${escapeHtml(r.device || "-")}</td>
        </tr>
      `,
          )
          .join("");

        const html = template
          .replace(
            "{{company}}",
            escapeHtml(companySettings?.companyName || "StaffSynth"),
          )
          .replace("{{from}}", escapeHtml(formatDate(startDate)))
          .replace("{{to}}", escapeHtml(formatDate(endDate)))
          .replace("{{rows}}", rows)
          .replace("{{generated}}", escapeHtml(new Date().toISOString()));

        const browser = await puppeteer.launch({
          headless: true,
          args: [
            "--no-sandbox",
            "--disable-setuid-sandbox",
            "--disable-dev-shm-usage",
            "--disable-gpu",
          ],
        });
        try {
          const page = await browser.newPage();
          await page.setContent(html, { waitUntil: "networkidle0" });
          const pdfBuffer = await page.pdf({
            printBackground: true,
            format: "A4",
            margin: {
              top: "40px",
              bottom: "40px",
              left: "40px",
              right: "40px",
            },
          });

          const filename = `attendance-report-${formatDate(startDate)}-to-${formatDate(endDate)}.pdf`;
          res.setHeader("Content-Type", "application/pdf");
          res.setHeader(
            "Content-Disposition",
            `attachment; filename=\"${filename}\"`,
          );
          res.send(pdfBuffer);
        } finally {
          await browser.close();
        }
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Attendance routes
  app.get("/api/attendance/active", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      if (!companyId) {
        return res
          .status(403)
          .json({ error: "User not associated with a company" });
      }

      const employeeIdRaw = req.query.employeeId;
      const employeeId = employeeIdRaw
        ? parseInt(String(employeeIdRaw), 10)
        : undefined;
      if (employeeIdRaw && Number.isNaN(employeeId)) {
        return res.status(400).json({ error: "employeeId must be a number" });
      }

      const limitRaw = req.query.limit
        ? parseInt(String(req.query.limit), 10)
        : 500;
      const limitNum = Number.isFinite(limitRaw)
        ? Math.max(1, Math.min(limitRaw, 10000))
        : 500;

      const { getDerivedOpenSessions } =
        await import("./services/attendance-derived-sessions");

      const toLowerSource = (source: string | undefined) => {
        const s = String(source || "").toUpperCase();
        if (s === "BIOMETRIC") return "biometric";
        if (s === "MANUAL") return "manual";
        if (s === "SYSTEM") return "system";
        return "system";
      };

      const sessions = await getDerivedOpenSessions(companyId, {
        employeeId,
        limit: limitNum,
      });

      const employees = await storage.getEmployees(companyId);
      const employeeMap = new Map(employees.map((emp: any) => [emp.id, emp]));

      const records = sessions.map((s: any) => ({
        id: typeof s.id === "number" ? s.id : undefined,
        recordType: "session",
        employeeId: s.employeeId,
        companyId: s.companyId,
        workDate: new Date(`${s.workDate}T00:00:00.000Z`),
        clockIn: s.clockInUTC,
        clockOut: null,
        attendanceStatus: "active",
        source: toLowerSource(s.source),
        deviceId: s.deviceId || null,
        employee: employeeMap.get(s.employeeId) || null,
      }));

      res.json({ records });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/attendance", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      if (!companyId) {
        return res
          .status(403)
          .json({ error: "User not associated with a company" });
      }

      const {
        employeeId,
        page,
        limit,
        activeOnly,
        startDate,
        endDate,
        month,
        year,
      } = req.query;
      const pageNum = page ? parseInt(page as string, 10) : 1;
      const limitRaw = limit ? parseInt(limit as string, 10) : 50;
      const limitNum = Number.isFinite(limitRaw)
        ? Math.max(1, Math.min(limitRaw, 500))
        : 50;

      if (activeOnly === "true") {
        return res
          .status(400)
          .json({ error: "Use /api/attendance/active for open sessions" });
      }

      let startWorkDateStr: string | undefined = undefined;
      let endWorkDateStr: string | undefined = undefined;
      let employeeIdNum: number | undefined = undefined;

      if (employeeId) {
        employeeIdNum = parseInt(String(employeeId), 10);
        if (Number.isNaN(employeeIdNum)) {
          return res.status(400).json({ error: "employeeId must be a number" });
        }
      }

      if (startDate && endDate) {
        startWorkDateStr = String(startDate);
        endWorkDateStr = String(endDate);
      } else if (month !== undefined && year !== undefined) {
        const m = parseInt(String(month), 10);
        const y = parseInt(String(year), 10);
        if (!isNaN(m) && !isNaN(y)) {
          const start = new Date(y, m, 1);
          const end = new Date(y, m + 1, 0);
          startWorkDateStr = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}-${String(start.getDate()).padStart(2, "0")}`;
          endWorkDateStr = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, "0")}-${String(end.getDate()).padStart(2, "0")}`;
        }
      }

      const { getAttendanceListResponse } =
        await import("./services/attendance-list-service");
      const normalized = await getAttendanceListResponse({
        companyId,
        employeeId: employeeIdNum,
        startDate: startWorkDateStr,
        endDate: endWorkDateStr,
        page: pageNum,
        limit: limitNum,
      });

      // Add sync status for real-time UI indicators
      let syncStatus:
        | {
            lastSyncAt: Date;
            pendingPunches: number;
            syncHealth: "healthy" | "delayed" | "error";
            connectedClients?: number;
          }
        | undefined;

      try {
        const { attendanceWebSocketService } =
          await import("./services/attendance-websocket");
        syncStatus = attendanceWebSocketService.getSyncStatus(companyId);
      } catch {
        // WebSocket service not initialized
        syncStatus = {
          lastSyncAt: new Date(),
          pendingPunches: 0,
          syncHealth: "healthy",
        };
      }

      const response: any = {
        records: normalized.records,
        hasMore: normalized.hasMore,
        syncStatus,
        total: normalized.total,
        page: normalized.page,
        limit: normalized.limit,
        totalPages: normalized.totalPages,
        allRecords: normalized.allRecords,
      };

      res.json(response);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/attendance/repair", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      if (!companyId) {
        return res
          .status(400)
          .json({ error: "User must be associated with a company" });
      }

      const normalizedRole = req.user?.role
        ?.toLowerCase()
        .replace(/[\s-]/g, "_");
      const isSuperAdmin = normalizedRole === "super_admin";
      if (!isSuperAdmin) {
        return res
          .status(403)
          .json({ error: "Only super admins can run attendance repair" });
      }

      const daysBackRaw = req.body?.daysBack ?? 30;
      const daysBack = Number.isFinite(Number(daysBackRaw))
        ? Math.max(1, Number(daysBackRaw))
        : 30;
      const dryRun = req.body?.dryRun === true;

      const { repairCompany } =
        await import("./scripts/attendance/repair-attendance");
      const summary = await repairCompany(companyId, daysBack, dryRun);

      res.json({ success: true, summary });
    } catch (error: any) {
      res
        .status(500)
        .json({ error: error.message || "Failed to run attendance repair" });
    }
  });

  app.get("/api/attendance/recent", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      const limit = parseInt(req.query.limit as string, 10) || 10;

      const { getAttendanceView } =
        await import("./repositories/attendance-view");
      const fetchLimit = Math.max(limit * 10, 50);

      const [employees, daysRaw] = await Promise.all([
        storage.getEmployees(companyId),
        getAttendanceView({
          op: "find",
          filters: { companyId },
          sort: { workDate: -1, _id: -1 },
          limit: fetchLimit,
        }),
      ]);

      const days = (daysRaw || []) as any[];

      const employeeMap = new Map(employees.map((emp: any) => [emp.id, emp]));

      const toLowerStatus = (status: string | undefined) => {
        const s = String(status || "").toUpperCase();
        if (s === "PRESENT") return "present";
        if (s === "HALF_DAY") return "half_day";
        if (s === "URGENCY") return "urgency";
        if (s === "PAID_LEAVE") return "paid_leave";
        if (s === "ABSENT") return "absent";
        return "present";
      };

      const toLowerSource = (source: string | undefined) => {
        const s = String(source || "").toUpperCase();
        if (s === "BIOMETRIC") return "biometric";
        if (s === "MANUAL") return "manual";
        if (s === "SYSTEM") return "system";
        return "system";
      };

      const dayRecords = days
        .filter((d: any) => d.clockInUTC || d.clockOutUTC)
        .map((d: any) => ({
          id: typeof d.id === "number" ? d.id : undefined,
          employeeId: d.employeeId,
          companyId: d.companyId,
          workDate: new Date(`${d.workDate}T00:00:00.000Z`),
          clockIn: d.clockInUTC ?? null,
          clockOut: d.clockOutUTC ?? null,
          attendanceStatus:
            d.clockInUTC && !d.clockOutUTC ? "active" : toLowerStatus(d.status),
          source: toLowerSource(d.source),
          deviceId: d.deviceId ?? null,
          isOverridden: d.isOverridden === true,
          overriddenBy: d.overriddenBy ?? null,
          overriddenAt: d.overriddenAt ?? null,
          overrideReason: d.overrideReason ?? null,
          employee: employeeMap.get(d.employeeId) || null,
        }));

      const recency = (rec: any) => {
        const clockOut = rec.clockOut ? new Date(rec.clockOut).getTime() : 0;
        const clockIn = rec.clockIn ? new Date(rec.clockIn).getTime() : 0;
        const workDate = rec.workDate ? new Date(rec.workDate).getTime() : 0;
        return Math.max(clockOut, clockIn, workDate);
      };

      const byEmployee = new Map<number, any>();
      for (const rec of dayRecords) {
        const existing = byEmployee.get(rec.employeeId);
        if (!existing || recency(rec) > recency(existing)) {
          byEmployee.set(rec.employeeId, rec);
        }
      }

      const recentRecords = Array.from(byEmployee.values())
        .sort((a, b) => recency(b) - recency(a))
        .slice(0, limit);

      res.json(recentRecords);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/attendance/activity-logs", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      if (!companyId) {
        return res
          .status(400)
          .json({ error: "User must be associated with a company" });
      }

      const limit = parseInt(String(req.query.limit ?? "50"), 10) || 50;
      const cursor = req.query.cursor
        ? parseInt(String(req.query.cursor), 10)
        : undefined;

      const { listAttendanceActivityLogs } = await import(
        "./services/attendance-activity-log.service"
      );

      res.json(
        await listAttendanceActivityLogs(companyId, {
          limit,
          cursor: Number.isFinite(cursor) ? cursor : undefined,
        }),
      );
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Lightweight attendance summary for dashboard
  app.get("/api/attendance/summary", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      if (!companyId)
        return res
          .status(400)
          .json({ error: "User must be associated with a company" });

      const { normalizeWorkDateRange } = await import("./utils/work-date");
      const targetDateRaw = req.query.date
        ? new Date(String(req.query.date))
        : new Date();
      const companySettings = await storage.getCompanySettings(companyId);
      const timezone = companySettings?.timezone || "UTC";
      const todayDateKey = getDateKey(targetDateRaw, timezone);
      const { start: workDateStart, end: workDateEnd } = normalizeWorkDateRange(
        targetDateRaw,
        timezone,
      );

      const targetDate = targetDateRaw;
      const activeEmployees = await storage.listActiveEmployees(companyId);
      const totalEmployees = activeEmployees.length;
      const dayRecords = await storage.getDailyAttendance(
        companyId,
        targetDate,
      );

      const statusByEmployee = new Map<number, string>();
      for (const record of dayRecords as any[]) {
        if (typeof record?.employeeId !== "number") continue;
        const status = String(record?.status || "").toLowerCase();
        if (!status) continue;
        if (!statusByEmployee.has(record.employeeId)) {
          statusByEmployee.set(record.employeeId, status);
        }
      }

      const presentStatuses = new Set([
        "present",
        "halfday",
        "half_day",
        "urgency",
      ]);
      const leaveStatuses = new Set(["paid_leave", "leave"]);
      const absentStatuses = new Set(["absent"]);

      let presentToday = 0;
      let onLeave = 0;
      let flaggedAbsent = 0;

      for (const emp of activeEmployees) {
        const status = statusByEmployee.get(emp.id) || "";
        if (presentStatuses.has(status)) {
          presentToday++;
          continue;
        }
        if (leaveStatuses.has(status)) {
          onLeave++;
          continue;
        }
        if (absentStatuses.has(status)) {
          // Explicitly flagged as absent in DB — don't count in "Absent" stat box
          flaggedAbsent++;
          continue;
        }

        // No flag at all — check leave service as fallback
        const leave = await storage.isEmployeeOnLeave(
          emp.id,
          companyId,
          targetDate,
        );
        if (leave) onLeave++;
      }

      // Absent = only employees with NO attendance flag and NOT on leave
      const absentToday = Math.max(
        0,
        totalEmployees - presentToday - onLeave - flaggedAbsent,
      );

      const summaryFilter = {
        companyId,
        workDate: { $gte: workDateStart, $lte: workDateEnd },
        workDateKey: todayDateKey,
      };
      console.log("[ATTENDANCE_SUMMARY_DEBUG]", {
        companyId,
        timezone,
        todayDateKey,
        targetDateISO: targetDate.toISOString(),
        attendanceDayCountForDate: dayRecords.length,
        queryFilter: summaryFilter,
        totalEmployees,
        presentToday,
        onLeave,
        absentToday,
      });

      // Compute active sessions (employees currently clocked in today)
      const allActiveSessions = await storage.getActiveAttendances(companyId);
      const activeSessions = allActiveSessions.filter((s: any) => {
        const clockIn = s.clockIn || s.clockInUTC;
        if (!clockIn) return false;
        const clockInZoned = toZonedTime(new Date(clockIn), timezone);
        const clockInDate = `${clockInZoned.getFullYear()}-${String(clockInZoned.getMonth() + 1).padStart(2, "0")}-${String(clockInZoned.getDate()).padStart(2, "0")}`;
        return clockInDate === todayDateKey;
      }).length;

      res.json({
        totalEmployees,
        presentToday,
        absentToday,
        activeSessions,
        onLeave,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/attendance/heatmap", isAuthenticated, async (req: any, res) => {
    try {
      // #region agent log
      fetch(
        "http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            location: "server/routes.ts:2092",
            message: "heatmap entry",
            data: { query: req.query || {} },
            timestamp: Date.now(),
            sessionId: "debug-session",
            runId: "pre-fix",
            hypothesisId: "H1",
          }),
        },
      ).catch(() => {});
      // #endregion
      const companyId = req.user?.companyId;
      if (!companyId) {
        return res
          .status(400)
          .json({ error: "User must be associated with a company" });
      }

      const normalizeEmployeeId = (value: any): number | null => {
        const num = typeof value === "number" ? value : Number(value);
        return Number.isFinite(num) ? num : null;
      };
      const employeeIdRaw = req.query.employeeId
        ? String(req.query.employeeId)
        : undefined;
      const employeeId = employeeIdRaw
        ? (normalizeEmployeeId(employeeIdRaw) ?? undefined)
        : undefined;
      const employeeIdFilter = employeeIdRaw
        ? {
            $in: [
              employeeIdRaw,
              ...(employeeId !== undefined ? [employeeId] : []),
            ],
          }
        : undefined;
      const days = parseInt(req.query.days as string, 10) || 30;
      const variant = req.query.variant || "dashboard";
      const startDateParam = req.query.startDate
        ? String(req.query.startDate)
        : undefined;
      const endDateParam = req.query.endDate
        ? String(req.query.endDate)
        : undefined;
      // #region agent log
      fetch(
        "http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            location: "server/routes.ts:2104",
            message: "heatmap params",
            data: {
              companyId,
              employeeId,
              days,
              variant,
              startDateParam,
              endDateParam,
            },
            timestamp: Date.now(),
            sessionId: "debug-session",
            runId: "pre-fix",
            hypothesisId: "H2",
          }),
        },
      ).catch(() => {});
      // #endregion

      // Get company timezone for date range
      const companySettings = await storage.getCompanySettings(companyId);
      const timezone = companySettings?.timezone || "UTC";
      const { toZonedTime } = await import("date-fns-tz");

      let startWorkDateStr: string;
      let endWorkDateStr: string;

      if (startDateParam && endDateParam) {
        startWorkDateStr = startDateParam;
        endWorkDateStr = endDateParam;
      } else {
        const now = new Date();
        endWorkDateStr = getDateKey(toZonedTime(now, timezone));
        const startDate = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
        startWorkDateStr = getDateKey(toZonedTime(startDate, timezone));
      }
      // #region agent log
      fetch(
        "http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            location: "server/routes.ts:2126",
            message: "heatmap range",
            data: { startWorkDateStr, endWorkDateStr, timezone },
            timestamp: Date.now(),
            sessionId: "debug-session",
            runId: "pre-fix",
            hypothesisId: "H3",
          }),
        },
      ).catch(() => {});
      // #endregion

      const mongoose = await import("mongoose");

      const stringRange = {
        workDate: { $gte: startWorkDateStr, $lte: endWorkDateStr },
      };
      const dateRange = {
        workDate: {
          $gte: new Date(`${startWorkDateStr}T00:00:00.000Z`),
          $lte: new Date(`${endWorkDateStr}T23:59:59.999Z`),
        },
      };

      const daysQuery: any = {
        companyId,
        $or: [stringRange, dateRange],
      };
      if (employeeId) {
        daysQuery.employeeId = employeeIdFilter;
      }

      const { getAttendanceView } =
        await import("./repositories/attendance-view");
      const rawDays = (await getAttendanceView({
        op: "find",
        filters: daysQuery,
      })) as any[];
      let attendanceDays = rawDays.map((day: any) => ({
        employeeId: normalizeEmployeeId(day.employeeId) ?? day.employeeId,
        workDate:
          day.workDate instanceof Date
            ? getDateKey(toZonedTime(day.workDate, timezone))
            : String(day.workDate || ""),
        clockInUTC: day.clockInUTC ?? day.clockIn ?? null,
        clockOutUTC: day.clockOutUTC ?? day.clockOut ?? null,
        workMinutes: day.workMinutes ?? 0,
        status: day.status ?? null,
      }));
      // #region agent log
      fetch(
        "http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            location: "server/routes.ts:2163",
            message: "attendanceDays fetched",
            data: { count: attendanceDays.length },
            timestamp: Date.now(),
            sessionId: "debug-session",
            runId: "pre-fix",
            hypothesisId: "H3",
          }),
        },
      ).catch(() => {});
      // #endregion

      // Derive heatmap data from raw attendance records and merge with AttendanceDay data
      const AttendanceRecordModel = mongoose.model("AttendanceRecord");
      const startUtc = new Date(`${startWorkDateStr}T00:00:00.000Z`);
      const endUtc = new Date(`${endWorkDateStr}T23:59:59.999Z`);
      const recordQuery: any = {
        companyId,
        $or: [
          { workDate: { $gte: startUtc, $lte: endUtc } },
          { clockIn: { $gte: startUtc, $lte: endUtc } },
          { clockOut: { $gte: startUtc, $lte: endUtc } },
        ],
      };
      if (employeeId) {
        recordQuery.employeeId = employeeIdFilter;
      }
      const allRecords = (await AttendanceRecordModel.find(
        recordQuery,
      ).lean()) as any[];
      // #region agent log
      fetch(
        "http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            location: "server/routes.ts:2194",
            message: "attendanceRecords fetched",
            data: { count: allRecords.length },
            timestamp: Date.now(),
            sessionId: "debug-session",
            runId: "pre-fix",
            hypothesisId: "H4",
          }),
        },
      ).catch(() => {});
      // #endregion

      // #region agent log
      const latestRecord = (await AttendanceRecordModel.findOne({
        companyId,
        ...(employeeId ? { employeeId } : {}),
      })
        .sort({ clockIn: -1 })
        .lean()) as any;
      const earliestRecord = (await AttendanceRecordModel.findOne({
        companyId,
        ...(employeeId ? { employeeId } : {}),
      })
        .sort({ clockIn: 1 })
        .lean()) as any;
      fetch(
        "http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            location: "server/routes.ts:2199",
            message: "attendanceRecords range",
            data: {
              latestClockIn: latestRecord?.clockIn || null,
              latestWorkDate: latestRecord?.workDate || null,
              earliestClockIn: earliestRecord?.clockIn || null,
              earliestWorkDate: earliestRecord?.workDate || null,
            },
            timestamp: Date.now(),
            sessionId: "debug-session",
            runId: "pre-fix",
            hypothesisId: "H6",
          }),
        },
      ).catch(() => {});
      // #endregion
      const derivedMap = new Map<string, any>();

      for (const record of allRecords as any[]) {
        if (employeeId && String(record.employeeId) !== String(employeeId))
          continue;
        const recordDateRaw =
          record.workDate || record.clockIn || record.clockOut || 0;
        const recordDate = new Date(recordDateRaw);
        if (isNaN(recordDate.getTime())) continue;

        const dateKey = getDateKey(toZonedTime(recordDate, timezone));
        if (dateKey < startWorkDateStr || dateKey > endWorkDateStr) continue;

        const recordEmployeeId =
          normalizeEmployeeId(record.employeeId) ?? record.employeeId;
        const key = `${recordEmployeeId}-${dateKey}`;

        const existing = derivedMap.get(key) || {
          employeeId: recordEmployeeId,
          workDate: dateKey,
          clockInUTC: null,
          clockOutUTC: null,
          workMinutes: 0,
          status: null,
        };

        const clockIn = record.clockIn ? new Date(record.clockIn) : null;
        const clockOut = record.clockOut ? new Date(record.clockOut) : null;
        if (
          clockIn &&
          (!existing.clockInUTC || clockIn < existing.clockInUTC)
        ) {
          existing.clockInUTC = clockIn;
        }
        if (
          clockOut &&
          (!existing.clockOutUTC || clockOut > existing.clockOutUTC)
        ) {
          existing.clockOutUTC = clockOut;
        }
        if (clockIn && clockOut) {
          const minutes = Math.max(
            0,
            Math.round((clockOut.getTime() - clockIn.getTime()) / (1000 * 60)),
          );
          existing.workMinutes += minutes;
        }

        const statusRaw = String(record.attendanceStatus || "").toLowerCase();
        if (
          [
            "absent",
            "paid_leave",
            "leave",
            "holiday",
            "half_day",
            "present",
            "halfday",
          ].includes(statusRaw)
        ) {
          existing.status = statusRaw;
        }

        derivedMap.set(key, existing);
      }

      if (attendanceDays && attendanceDays.length > 0) {
        const mergedMap = new Map<string, any>();
        for (const day of attendanceDays) {
          const dayEmployeeId =
            normalizeEmployeeId(day.employeeId) ?? day.employeeId;
          const dayKey = `${dayEmployeeId}-${typeof day.workDate === "string" ? day.workDate : getDateKey(toZonedTime(new Date(day.workDate), timezone))}`;
          mergedMap.set(dayKey, {
            employeeId: dayEmployeeId,
            workDate:
              typeof day.workDate === "string"
                ? day.workDate
                : getDateKey(toZonedTime(new Date(day.workDate), timezone)),
            clockInUTC: day.clockInUTC ?? null,
            clockOutUTC: day.clockOutUTC ?? null,
            workMinutes: Number(day.workMinutes || 0),
            status: day.status ?? null,
          });
        }

        for (const [key, derived] of derivedMap.entries()) {
          if (!mergedMap.has(key)) {
            mergedMap.set(key, derived);
            continue;
          }
          const existing = mergedMap.get(key);
          if (!existing.clockInUTC && derived.clockInUTC)
            existing.clockInUTC = derived.clockInUTC;
          if (!existing.clockOutUTC && derived.clockOutUTC)
            existing.clockOutUTC = derived.clockOutUTC;
          if (!existing.workMinutes && derived.workMinutes)
            existing.workMinutes = derived.workMinutes;
          if (!existing.status && derived.status)
            existing.status = derived.status;
          mergedMap.set(key, existing);
        }

        attendanceDays = Array.from(mergedMap.values());
      } else {
        attendanceDays = Array.from(derivedMap.values());
      }
      // #region agent log
      fetch(
        "http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            location: "server/routes.ts:2246",
            message: "attendanceDays merged",
            data: { count: attendanceDays.length },
            timestamp: Date.now(),
            sessionId: "debug-session",
            runId: "pre-fix",
            hypothesisId: "H4",
          }),
        },
      ).catch(() => {});
      // #endregion

      const employees = await storage.getEmployees(companyId);
      const employeeMap = new Map();
      employees.forEach((emp: any) => {
        employeeMap.set(emp.id, emp);
      });

      const heatmapData: any[] = [];

      for (const day of attendanceDays) {
        const employeeLookupId = normalizeEmployeeId(day.employeeId);
        const employee =
          employeeLookupId !== null
            ? employeeMap.get(employeeLookupId)
            : undefined;
        if (!employee) continue;

        // Format date as YYYY-MM-DD from workDate
        const dateKey =
          typeof day.workDate === "string"
            ? day.workDate
            : getDateKey(toZonedTime(new Date(day.workDate), timezone));

        const shift = employee.shift || null;
        const expectedStartHour = shift
          ? parseInt(shift.startTime.split(":")[0])
          : 9;
        const expectedStartMinute = shift
          ? parseInt(shift.startTime.split(":")[1])
          : 0;
        const expectedEndHour = shift
          ? parseInt(shift.endTime.split(":")[0])
          : 17;
        const expectedEndMinute = shift
          ? parseInt(shift.endTime.split(":")[1])
          : 0;

        const expectedDailyHours = shift
          ? (() => {
              const startTime = new Date(`2000-01-01T${shift.startTime}`);
              const endTime = new Date(`2000-01-01T${shift.endTime}`);
              if (endTime < startTime) {
                endTime.setDate(endTime.getDate() + 1);
              }
              return (
                (endTime.getTime() - startTime.getTime()) / (1000 * 60 * 60)
              );
            })()
          : 8;

        const clockIn = day.clockInUTC ? new Date(day.clockInUTC) : null;
        const clockOut = day.clockOutUTC ? new Date(day.clockOutUTC) : null;
        const status = (day.status || "absent").toString().toLowerCase();

        // Map status to heatmap format
        let score = 100;
        let late = false;
        let earlyLeave = false;
        let overtime = false;
        let workedHours = 0;

        if (status === "absent" || status === "leave") {
          score = 0;
        } else if (status === "halfday") {
          score = 50;
          if (clockIn && clockOut) {
            workedHours =
              (clockOut.getTime() - clockIn.getTime()) / (1000 * 60 * 60);
            workedHours = Math.round(workedHours * 100) / 100;
          }
        } else if (status === "present" && clockIn && clockOut) {
          workedHours =
            (clockOut.getTime() - clockIn.getTime()) / (1000 * 60 * 60);
          workedHours = Math.round(workedHours * 100) / 100;

          const clockInHour = clockIn.getHours();
          const clockInMinute = clockIn.getMinutes();
          const clockOutHour = clockOut.getHours();
          const clockOutMinute = clockOut.getMinutes();

          if (
            clockInHour > expectedStartHour ||
            (clockInHour === expectedStartHour &&
              clockInMinute > expectedStartMinute)
          ) {
            late = true;
            score -= 10;
          }

          if (
            clockOutHour < expectedEndHour ||
            (clockOutHour === expectedEndHour &&
              clockOutMinute < expectedEndMinute)
          ) {
            earlyLeave = true;
            score -= 10;
          }

          if (workedHours < expectedDailyHours * 0.8) {
            score -= 20;
          }

          if (workedHours > expectedDailyHours) {
            overtime = true;
            score = Math.min(100, score + 5);
          }
        } else if (status === "present" && clockIn && !clockOut) {
          // Active session - partial score
          score = 50;
        }

        score = Math.max(0, Math.min(100, score));

        heatmapData.push({
          employeeId: day.employeeId,
          date: dateKey,
          score,
          late,
          earlyLeave,
          overtime,
          workedHours: workedHours || 0,
          clockIn: clockIn ? clockIn.toISOString() : undefined,
          clockOut: clockOut ? clockOut.toISOString() : undefined,
        });
      }

      // CRITICAL: Always return array (frontend guard)
      if (!Array.isArray(heatmapData)) {
        return res.json([]);
      }
      // #region agent log
      fetch(
        "http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            location: "server/routes.ts:2282",
            message: "heatmap response",
            data: { count: heatmapData.length },
            timestamp: Date.now(),
            sessionId: "debug-session",
            runId: "pre-fix",
            hypothesisId: "H1",
          }),
        },
      ).catch(() => {});
      // #endregion

      res.json(heatmapData);
    } catch (error: any) {
      // #region agent log
      fetch(
        "http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            location: "server/routes.ts:2288",
            message: "heatmap error",
            data: { error: error?.message || "error" },
            timestamp: Date.now(),
            sessionId: "debug-session",
            runId: "pre-fix",
            hypothesisId: "H1",
          }),
        },
      ).catch(() => {});
      // #endregion
      console.error("Error fetching heatmap data:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/attendance", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      if (!companyId) {
        return res
          .status(400)
          .json({ error: "User must be associated with a company" });
      }

      const employeeId = parseInt(String(req.body?.employeeId), 10);
      if (!employeeId || isNaN(employeeId)) {
        return res.status(400).json({ error: "employeeId is required" });
      }

      const reason = (req.body?.overrideReason ?? req.body?.reason ?? "")
        .toString()
        .trim();
      if (!reason || reason.length < 5) {
        return res.status(400).json({
          error:
            "overrideReason (or reason) is required (min 5 chars) for audit compliance",
        });
      }

      const adminId = req.user?.claims?.sub || req.user?.id || "system";
      const result = await applyManualAttendanceOverride({
        companyId,
        employeeId,
        adminId,
        reason,
        clockIn: req.body?.clockIn,
        clockOut: req.body?.clockOut,
        attendanceStatus: req.body?.attendanceStatus,
        workDate: req.body?.workDate,
        requestId: (req.headers["x-request-id"] as string | undefined) || null,
      });

      res.json(result.apiRecord);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // IMPORTANT: More specific routes must come before parameterized routes
  // /api/attendance/clear-all must come before /api/attendance/:id
  app.delete(
    "/api/attendance/clear-all",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(400)
            .json({ error: "User must be associated with a company" });
        }
        const deletedCount = await storage.clearAllAttendanceRecords(companyId);
        res.json({
          success: true,
          message: `Successfully cleared ${deletedCount} attendance record${deletedCount !== 1 ? "s" : ""}`,
          deletedCount,
        });
      } catch (error: any) {
        console.error("Error clearing attendance records:", error);
        res.status(500).json({
          error: error.message || "Failed to clear attendance records",
          details:
            process.env.NODE_ENV === "development" ? error.stack : undefined,
        });
      }
    },
  );

  app.put("/api/attendance/:id", isAuthenticated, async (req: any, res) => {
    try {
      const rawId = String(req.params.id);

      const companyId = req.user?.companyId;
      if (!companyId) {
        return res
          .status(400)
          .json({ error: "User must be associated with a company" });
      }

      const reason = (req.body?.overrideReason ?? req.body?.reason ?? "")
        .toString()
        .trim();
      if (!reason || reason.length < 5) {
        return res.status(400).json({
          error:
            "overrideReason (or reason) is required (min 5 chars) for audit compliance",
        });
      }

      const { getAttendanceView } =
        await import("./repositories/attendance-view");

      // attendance-list-service exposes attendance_days _id as the client id (see DELETE handler)
      const isMongoId = /^[a-f0-9]{24}$/i.test(rawId);
      let day: any;
      if (isMongoId) {
        const mongoose = await import("mongoose");
        if (!mongoose.Types.ObjectId.isValid(rawId)) {
          return res
            .status(400)
            .json({ error: "Invalid attendance record ID" });
        }
        day = (await getAttendanceView({
          op: "findOne",
          filters: { companyId, _id: rawId },
        })) as any;
      } else {
        const id = parseInt(rawId, 10);
        if (isNaN(id)) {
          return res.status(400).json({ error: "Invalid attendance record ID" });
        }
        day = (await getAttendanceView({
          op: "findOne",
          filters: { companyId, id },
        })) as any;
      }

      const bodyEmployeeId = req.body?.employeeId
        ? parseInt(String(req.body.employeeId), 10)
        : undefined;
      const bodyWorkDate = req.body?.workDate
        ? String(req.body.workDate)
        : undefined;
      const employeeId = bodyEmployeeId ?? day?.employeeId;
      let workDate = bodyWorkDate ?? day?.workDate;
      if (workDate != null && typeof workDate !== "string") {
        const companySettings = await storage.getCompanySettings(companyId);
        const tz = companySettings?.timezone || "UTC";
        workDate = getDateKey(toZonedTime(new Date(workDate), tz));
      }

      if (!employeeId || !workDate) {
        return res.status(404).json({ error: "Attendance record not found" });
      }

      const adminId = req.user?.claims?.sub || req.user?.id || "system";
      const result = await applyManualAttendanceOverride({
        companyId,
        employeeId,
        adminId,
        reason,
        clockIn: req.body?.clockIn,
        clockOut: req.body?.clockOut,
        attendanceStatus: req.body?.attendanceStatus,
        workDate,
        requestId: (req.headers["x-request-id"] as string | undefined) || null,
      });

      res.json(result.apiRecord);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.delete("/api/attendance/:id", isAuthenticated, async (req: any, res) => {
    try {
      const rawId = req.params.id;
      const companyId = req.user?.companyId;
      if (!companyId) {
        return res
          .status(400)
          .json({ error: "User must be associated with a company" });
      }

      // If the id looks like a MongoDB ObjectId (24 hex chars), delete the attendance_day
      // record directly by _id. This handles records from the attendance_days collection
      // which use String(_id) as their client-side id (see attendance-list-service.ts).
      const isMongoId = /^[a-f0-9]{24}$/i.test(rawId);
      if (isMongoId) {
        const mongoose = await import("mongoose");
        if (!mongoose.Types.ObjectId.isValid(rawId)) {
          return res
            .status(400)
            .json({ error: "Invalid attendance record ID" });
        }
        const { AttendanceDayModel } =
          await import("./models/attendance-engine");
        const { withTransaction } = await import("./lib/with-transaction");
        const { attendanceEventsService } =
          await import("./services/attendance-events-service");
        // Check the record exists and belongs to this company before deleting
        const existing = await AttendanceDayModel.findOne({
          _id: rawId,
          companyId,
        }).lean();
        if (!existing) {
          return res.status(404).json({ error: "Attendance record not found" });
        }
        if ((existing as any).isLocked) {
          return res.status(403).json({
            error: "Attendance record is locked and cannot be deleted",
          });
        }
        await withTransaction(async (session) => {
          await AttendanceDayModel.findOneAndDelete(
            { _id: rawId, companyId },
            { session },
          ).lean();
        });
        attendanceEventsService.emitDeleted(0, companyId);
        return res.json({
          success: true,
          message: "Attendance day deleted successfully",
        });
      }

      const id = parseInt(rawId, 10);
      if (isNaN(id)) {
        return res.status(400).json({ error: "Invalid attendance record ID" });
      }

      const recordType = String(req.query?.recordType || "");
      if (recordType === "session") {
        return res.status(410).json({
          error:
            "attendance sessions are derived from attendance_days and are not persisted",
        });
      }

      if (recordType === "day") {
        const { withTransaction } = await import("./lib/with-transaction");
        const { deleteAttendanceDay } =
          await import("./services/attendance-writer");
        const employeeId = req.body?.employeeId
          ? parseInt(String(req.body.employeeId), 10)
          : undefined;
        const workDate = req.body?.workDate
          ? String(req.body.workDate)
          : undefined;
        const query: any = { companyId };
        if (employeeId && workDate) {
          query.employeeId = employeeId;
          query.workDate = workDate;
        } else {
          query.id = id;
        }
        let deleted: any = null;
        await withTransaction(async (session) => {
          deleted = await deleteAttendanceDay(query, session);
        });
        if (!deleted) {
          return res.status(404).json({ error: "Attendance day not found" });
        }
        const { attendanceEventsService } =
          await import("./services/attendance-events-service");
        attendanceEventsService.emitDeleted(id, companyId);
        return res.json({
          success: true,
          message: "Attendance day deleted successfully",
        });
      }

      // Get existing legacy record to verify it belongs to the company
      const allRecords = await storage.getAllAttendanceRecords(companyId);
      const existing = allRecords.find((r: any) => r.id === id);
      if (!existing) {
        return res.status(404).json({ error: "Attendance record not found" });
      }

      // Verify the record belongs to the user's company
      if (existing.companyId !== companyId) {
        return res
          .status(403)
          .json({ error: "You don't have permission to delete this record" });
      }

      // PART 2: Delete = soft-delete via override (status=voided) for super admin
      // Never hard-delete attendance records
      const userRole = req.user?.role?.toLowerCase();
      const isSuperAdmin = userRole === "super_admin";

      const { getRecordSource, AttendanceSource } =
        await import("./constants/attendance-constants");
      const existingSource = getRecordSource(existing as any);
      const isExistingBiometric = existingSource === AttendanceSource.BIOMETRIC;
      const isExistingManual = existingSource === AttendanceSource.MANUAL;

      if (isSuperAdmin && (isExistingBiometric || isExistingManual)) {
        // Soft-delete via override: create override with status=voided
        const { overrideReason } = req.body;
        if (!overrideReason || overrideReason.trim() === "") {
          return res.status(400).json({
            error:
              "overrideReason is required for soft-delete. This is required for audit and legal compliance.",
          });
        }

        const overrideData: any = {
          attendanceStatus: "voided",
          clockOut: existing.clockOut || existing.clockIn, // Ensure clockOut is set
        };

        const changedBy = {
          id: req.user?.claims?.sub || req.user?.id || "system",
          role: req.user?.role || "user",
        };

        try {
          const overrideRecord = await storage.createOverrideRecord(
            id,
            overrideData,
            overrideReason || "Soft-deleted by super admin",
            changedBy,
            companyId,
          );

          // Emit event for real-time sync
          const { attendanceEventsService } =
            await import("./services/attendance-events-service");
          attendanceEventsService.emitCreated(overrideRecord.id, companyId);

          res.json({
            success: true,
            message: "Attendance record soft-deleted (voided) successfully",
            overrideRecord,
          });
          return;
        } catch (error: any) {
          return res.status(400).json({ error: error.message });
        }
      }

      // For non-super-admin or non-biometric/non-manual records, block deletion
      if (isExistingBiometric || isExistingManual) {
        return res.status(403).json({
          error:
            "Cannot delete biometric or manual attendance record. Records are immutable and cannot be deleted. " +
            "Super admin can soft-delete via override (status=voided).",
        });
      }

      // Only allow deletion of system-generated records (should be rare)
      await storage.deleteAttendanceRecord(id, companyId);

      // Emit event for real-time sync
      const { attendanceEventsService } =
        await import("./services/attendance-events-service");
      attendanceEventsService.emitDeleted(id, companyId);

      res.json({
        success: true,
        message: "Attendance record deleted successfully",
      });
    } catch (error: any) {
      // Return 404 if record not found, otherwise 500
      const statusCode = error.message?.includes("not found") ? 404 : 500;
      res.status(statusCode).json({ error: error.message });
    }
  });

  // Override-only endpoints for Super Admin
  app.post(
    "/api/attendance/override",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const userRole = req.user?.role?.toLowerCase();
        if (userRole !== "super_admin") {
          return res.status(403).json({
            error: "Only Super Admin can create attendance overrides",
          });
        }

        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(400)
            .json({ error: "User must be associated with a company" });
        }

        const originalRecordId = parseInt(
          String(req.body?.originalRecordId),
          10,
        );
        if (!originalRecordId || isNaN(originalRecordId)) {
          return res
            .status(400)
            .json({ error: "originalRecordId is required" });
        }

        const reason = (req.body?.overrideReason ?? req.body?.reason ?? "")
          .toString()
          .trim();
        if (!reason || reason.length < 5) {
          return res.status(400).json({
            error:
              "overrideReason (or reason) is required (min 5 chars) for audit compliance",
          });
        }

        const { getAttendanceView } =
          await import("./repositories/attendance-view");
        const day = (await getAttendanceView({
          op: "findOne",
          filters: { companyId, id: originalRecordId },
        })) as any;
        if (!day) {
          return res.status(404).json({ error: "Attendance record not found" });
        }

        const adminId = req.user?.claims?.sub || req.user?.id || "system";
        const result = await applyManualAttendanceOverride({
          companyId,
          employeeId: day.employeeId,
          adminId,
          reason,
          clockIn: req.body?.clockIn,
          clockOut: req.body?.clockOut,
          attendanceStatus: req.body?.attendanceStatus,
          workDate: day.workDate,
          requestId:
            (req.headers["x-request-id"] as string | undefined) || null,
        });

        res.json(result.apiRecord);
      } catch (error: any) {
        res.status(400).json({ error: error.message });
      }
    },
  );

  app.put(
    "/api/attendance/override/:id",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const userRole = req.user?.role?.toLowerCase();
        if (userRole !== "super_admin") {
          return res.status(403).json({
            error: "Only Super Admin can update attendance overrides",
          });
        }

        const id = parseInt(req.params.id, 10);
        if (isNaN(id)) {
          return res.status(400).json({ error: "Invalid override record ID" });
        }

        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(400)
            .json({ error: "User must be associated with a company" });
        }

        const reason = (req.body?.overrideReason ?? req.body?.reason ?? "")
          .toString()
          .trim();
        if (!reason || reason.length < 5) {
          return res.status(400).json({
            error:
              "overrideReason (or reason) is required (min 5 chars) for audit compliance",
          });
        }

        const { getAttendanceView } =
          await import("./repositories/attendance-view");
        const day = (await getAttendanceView({
          op: "findOne",
          filters: { companyId, id },
        })) as any;
        if (!day) {
          return res.status(404).json({ error: "Attendance record not found" });
        }

        const adminId = req.user?.claims?.sub || req.user?.id || "system";
        const result = await applyManualAttendanceOverride({
          companyId,
          employeeId: day.employeeId,
          adminId,
          reason,
          clockIn: req.body?.clockIn,
          clockOut: req.body?.clockOut,
          attendanceStatus: req.body?.attendanceStatus,
          workDate: day.workDate,
          requestId:
            (req.headers["x-request-id"] as string | undefined) || null,
        });

        res.json(result.apiRecord);
      } catch (error: any) {
        res.status(400).json({ error: error.message });
      }
    },
  );

  app.delete(
    "/api/attendance/override/:id",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const userRole = req.user?.role?.toLowerCase();
        if (userRole !== "super_admin") {
          return res.status(403).json({
            error: "Only Super Admin can revoke attendance overrides",
          });
        }

        const id = parseInt(req.params.id, 10);
        if (isNaN(id)) {
          return res.status(400).json({ error: "Invalid override record ID" });
        }

        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(400)
            .json({ error: "User must be associated with a company" });
        }

        // Get override record
        const allRecords = await storage.getAllAttendanceRecords(companyId);
        const override = allRecords.find(
          (r: any) => r.id === id && (r as any).isOverride === true,
        );
        if (!override) {
          return res.status(404).json({ error: "Override record not found" });
        }

        await storage.deleteAttendanceRecord(id, companyId);

        // Emit event
        const { attendanceEventsService } =
          await import("./services/attendance-events-service");
        attendanceEventsService.emitDeleted(id, companyId);

        res.json({ success: true, message: "Override revoked successfully" });
      } catch (error: any) {
        res.status(400).json({ error: error.message });
      }
    },
  );

  app.post("/api/attendance/bulk", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      if (!companyId) {
        return res
          .status(400)
          .json({ error: "User must be associated with a company" });
      }

      const { records } = req.body || {};
      if (!Array.isArray(records) || records.length === 0) {
        return res.status(400).json({ error: "Records array is required" });
      }

      const adminId = req.user?.claims?.sub || req.user?.id || "system";
      const defaultReason = (req.body?.overrideReason ?? req.body?.reason ?? "")
        .toString()
        .trim();

      const sortedRecords = [...records].sort((a: any, b: any) => {
        const dateA = new Date(
          a.clockIn || a.workDate || a.date || 0,
        ).getTime();
        const dateB = new Date(
          b.clockIn || b.workDate || b.date || 0,
        ).getTime();
        return dateA - dateB;
      });

      const results: any[] = [];
      const errors: any[] = [];

      for (const record of sortedRecords) {
        try {
          const employeeId = parseInt(String(record.employeeId), 10);
          if (!employeeId || isNaN(employeeId)) {
            errors.push({ record, error: "employeeId is required" });
            continue;
          }

          const reason = (
            record.overrideReason ??
            record.reason ??
            defaultReason
          )
            .toString()
            .trim();
          if (!reason || reason.length < 5) {
            errors.push({
              record,
              error:
                "overrideReason (or reason) is required (min 5 chars) for audit compliance",
            });
            continue;
          }

          const result = await applyManualAttendanceOverride({
            companyId,
            employeeId,
            adminId,
            reason,
            clockIn: record.clockIn,
            clockOut: record.clockOut,
            attendanceStatus: record.attendanceStatus,
            workDate: record.workDate || record.date,
            requestId:
              (req.headers["x-request-id"] as string | undefined) || null,
          });

          results.push(result.apiRecord);
        } catch (error: any) {
          errors.push({ record, error: error.message });
        }
      }

      res.json({
        success: results.length,
        failed: errors.length,
        records: results,
        errors,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post(
    "/api/attendance/:id/clock-out",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(400)
            .json({ error: "User must be associated with a company" });
        }

        const id = parseInt(req.params.id, 10);
        if (isNaN(id)) {
          return res
            .status(400)
            .json({ error: "Invalid attendance record ID" });
        }

        // TENANT-SAFE: companyId is required for tenant isolation
        const record = await storage.clockOut(id, companyId);
        res.json(record);
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  /**
   * ZKTeco / biometric device PUSH endpoint
   *
   * This endpoint is designed for devices that support ADMS / PUSH mode.
   * Devices send attendance logs to this public URL over HTTP/HTTPS.
   *
   * URL format (recommended for device configuration):
   *   POST https://your-domain.com/api/attendance/push/zkteco?deviceId=DEVICE_KEY&token=SECRET
   *
   * Body format (first version - JSON):
   *   {
   *     "logs": [
   *       { "UserID": "EMP001", "LogTime": "2025-11-26 09:00:00", "Type": "CheckIn" },
   *       ...
   *     ]
   *   }
   *
   * Many firmwares can be configured to send JSON; if your model only supports
   * form-encoded or XML, we can extend this handler later to parse that format too.
   *
   * IMPORTANT: This route is intentionally NOT authenticated with user sessions.
   * Authentication is done via per-device pushSecret token.
   *
   * UNIFIED PIPELINE: This endpoint now uses the unified punch ingestion pipeline
   * which writes to raw_attendance_logs first, then processes through the new engine.
   */
  app.post("/api/attendance/push/zkteco", async (req: any, res) => {
    const { ingestPunchBatch } =
      await import("./services/unified-punch-ingestion");
    const { logger } = await import("./lib/logger");
    type IngestPunchInput = Parameters<typeof ingestPunchBatch>[0][number];

    try {
      const deviceId =
        (req.query.deviceId as string) || (req.query.device_id as string);
      const token = (req.query.token as string) || (req.query.secret as string);

      if (!deviceId || !token) {
        return res
          .status(400)
          .json({ error: "Missing deviceId or token in query string" });
      }

      const device = await storage.getBiometricDeviceByPushId(deviceId);
      if (!device) {
        return res.status(404).json({ error: "Device not found" });
      }

      if (!device.pushSecret || token !== device.pushSecret) {
        return res.status(401).json({ error: "Invalid token" });
      }

      // ========== STRICT COMPANY STATIC IP ENFORCEMENT ==========
      // Extract client IP from request (handles proxies/Cloudflare)
      const clientIP = extractClientIP(req);

      // Validate static IP for incoming connection (device-level validation)
      const normalizeIP = (ip: string): string => {
        const ipOnly = ip.split(":")[0]; // Remove port if present
        return ipOnly.replace(/^::ffff:/, ""); // Handle IPv6 mapped IPv4
      };

      // Validate IP if device has ipAddress configured
      if (
        device.ipAddress &&
        typeof device.ipAddress === "string" &&
        device.ipAddress.trim() !== ""
      ) {
        const deviceIP = normalizeIP(device.ipAddress.trim());
        const incomingIP = clientIP ? normalizeIP(clientIP.trim()) : undefined;

        if (!incomingIP || deviceIP !== incomingIP) {
          const errorMsg = `STATIC_IP_MISMATCH: Incoming connection IP (${incomingIP || "unknown"}) does not match device configured IP (${deviceIP})`;

          logger.attendanceRejection("INGESTION", "INVALID_DEVICE", {
            companyId: device.companyId,
            deviceId: device.deviceId,
            data: {
              error: errorMsg,
              clientIP: incomingIP,
              configuredIP: deviceIP,
            },
          });

          try {
            await storage.createDeviceSyncLog({
              deviceId: device.id,
              syncType: "attendance",
              success: false,
              recordsProcessed: 0,
              recordsCreated: 0,
              recordsUpdated: 0,
              recordsFailed: 0,
              errorMessage: errorMsg,
              companyId: device.companyId,
              completedAt: new Date(),
              duration: 0,
            });
          } catch (logError) {
            // Don't crash if logging fails
          }

          return res.status(403).json({
            success: false,
            error: "Static IP mismatch: Connection rejected",
            message: errorMsg,
          });
        }
      }

      // Accept either an array directly, or an object with .logs array
      const body = req.body;
      const logs = Array.isArray(body)
        ? body
        : Array.isArray(body?.logs)
          ? body.logs
          : [];

      if (!Array.isArray(logs) || logs.length === 0) {
        return res.status(400).json({ error: "No logs provided" });
      }

      // Get company timezone for converting device time to UTC
      const companySettings = await storage.getCompanySettings(
        device.companyId,
      );
      const companyTimezone =
        companySettings?.timezone || device.timezone || "UTC";

      // Convert logs to unified ingestion format
      const punchInputs: IngestPunchInput[] = [];
      const parseErrors: string[] = [];

      for (let i = 0; i < logs.length; i++) {
        const raw = logs[i];
        try {
          const biometricUserIdRaw =
            raw.UserID ??
            raw.userId ??
            raw.user_id ??
            raw.pin ??
            raw.biometricUserId ??
            raw.biometric_id;

          const deviceUserId =
            biometricUserIdRaw != null ? String(biometricUserIdRaw) : "";
          const logTimeRaw =
            raw.LogTime ?? raw.logTime ?? raw.timestamp ?? raw.time;

          if (!deviceUserId || !logTimeRaw) {
            parseErrors.push(`Log ${i + 1}: missing UserID or LogTime`);
            continue;
          }

          // Parse device time (in company timezone)
          const deviceTime = new Date(logTimeRaw);
          if (isNaN(deviceTime.getTime())) {
            parseErrors.push(`Log ${i + 1}: invalid LogTime '${logTimeRaw}'`);
            continue;
          }

          // Convert from company timezone to UTC
          const punchTimeUTC = fromZonedTime(deviceTime, companyTimezone);

          punchInputs.push({
            companyId: device.companyId,
            deviceId: device.deviceId,
            deviceUserId,
            punchTimeUTC,
            source: "push" as const,
            rawPayload: raw,
          });
        } catch (e: any) {
          parseErrors.push(`Log ${i + 1}: ${e.message}`);
        }
      }

      // Process through unified ingestion pipeline
      const result = await ingestPunchBatch(punchInputs);

      const nowMs = Date.now();
      const cursorEligibleReasons = new Set([
        "DUPLICATE",
        "NO_EMPLOYEE_MAPPING",
        "COMPANY_MISMATCH",
        "SESSION_CONFLICT",
        "MANUAL_REJECTION",
        "INVALID_DEVICE",
      ]);
      const MAX_FUTURE_DRIFT_MS = 24 * 60 * 60 * 1000;
      const eligibleTimes: number[] = [];
      for (let i = 0; i < punchInputs.length; i++) {
        const input = punchInputs[i];
        const res = result.results[i];
        if (!input || !res) continue;
        if (
          res.success ||
          (res.rejectionReason &&
            cursorEligibleReasons.has(res.rejectionReason))
        ) {
          const ts = input.punchTimeUTC.getTime();
          if (ts <= nowMs + MAX_FUTURE_DRIFT_MS) {
            eligibleTimes.push(ts);
          }
        }
      }
      const latestPunchTime =
        eligibleTimes.length > 0 ? new Date(Math.max(...eligibleTimes)) : null;

      // Collect processing errors
      const processingErrors = result.results
        .filter((r) => !r.success && r.rejectionReason !== "DUPLICATE")
        .map(
          (r, idx) =>
            `Log: ${r.rejectionReason || "UNKNOWN"} - ${r.error || "Processing failed"}`,
        );

      const allErrors = [...parseErrors, ...processingErrors];

      // Update device heartbeat / last seen
      try {
        await storage.updateBiometricDevice(device.id, {
          pushLastSeenAt: new Date(),
          pushLastError:
            allErrors.length > 0
              ? allErrors.slice(0, 10).join("; ")
              : undefined,
          isOnline: true,
          connectionStatus: "push_online",
          ...(latestPunchTime
            ? { lastSuccessfulLogTime: latestPunchTime }
            : {}),
        });
      } catch (updateError) {
        // Don't fail the request if status update fails
      }

      logger.attendanceSuccess("SYNC", "PUSH_BATCH_COMPLETE", {
        companyId: device.companyId,
        deviceId: device.deviceId,
        data: {
          total: result.total,
          successful: result.successful,
          failed: result.failed,
          duplicates: result.duplicates,
        },
      });

      return res.json({
        success: true,
        received: logs.length,
        processed: result.total,
        created: result.successful,
        duplicates: result.duplicates,
        failed: result.failed,
        errors: allErrors.length > 0 ? allErrors : undefined,
      });
    } catch (error: any) {
      const { logger } = await import("./lib/logger");
      logger.attendanceRejection("INGESTION", "PROCESSING_ERROR", {
        data: { error: error.message },
      });

      return res.status(500).json({
        error: "Failed to process pushed attendance logs",
        details:
          process.env.NODE_ENV === "development" ? error.message : undefined,
      });
    }
  });

  // Manual attendance finalization endpoint (admin only)
  // Attendance Override Requests - ABSENT → LEAVE conversion
  app.post(
    "/api/attendance/:id/override-request",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(400)
            .json({ error: "User must be associated with a company" });
        }

        // Only admin can request override
        if (req.user?.role !== "admin") {
          return res
            .status(403)
            .json({ error: "Only admin can request attendance override" });
        }

        const attendanceRecordId = parseInt(req.params.id, 10);
        const { requestReason } = req.body;

        if (
          !requestReason ||
          typeof requestReason !== "string" ||
          requestReason.trim().length === 0
        ) {
          return res.status(400).json({ error: "requestReason is required" });
        }

        // Get attendance record - find it from all records
        const allRecords = await storage.getAllAttendanceRecords(companyId);
        const attendanceRecord = allRecords.find(
          (r: any) => r.id === attendanceRecordId,
        );
        if (!attendanceRecord) {
          return res.status(404).json({ error: "Attendance record not found" });
        }

        // Verify record is absent
        if ((attendanceRecord as any).attendanceStatus !== "absent") {
          return res.status(400).json({
            error: "Only absent attendance records can be converted to leave",
          });
        }

        // Check if there's already a pending request
        const existingRequests = await storage.getAttendanceOverrideRequests(
          companyId,
          "pending",
        );
        const existingRequest = existingRequests.find(
          (r: any) => r.attendanceRecordId === attendanceRecordId,
        );
        if (existingRequest) {
          return res.status(400).json({
            error:
              "A pending override request already exists for this attendance record",
          });
        }

        // Create override request
        const overrideRequest = await storage.createAttendanceOverrideRequest({
          attendanceRecordId,
          companyId,
          employeeId: attendanceRecord.employeeId,
          requestReason: requestReason.trim(),
          requestedBy: req.user?.claims?.sub || "",
          requestedByRole: "admin",
        });

        res.json(overrideRequest);
      } catch (error: any) {
        res.status(400).json({ error: error.message });
      }
    },
  );

  app.get(
    "/api/attendance/override-requests",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(400)
            .json({ error: "User must be associated with a company" });
        }

        const status = req.query.status as string | undefined;
        const requests = await storage.getAttendanceOverrideRequests(
          companyId,
          status,
        );
        res.json(requests);
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  app.get(
    "/api/attendance/override-requests/:id",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(400)
            .json({ error: "User must be associated with a company" });
        }

        const id = parseInt(req.params.id, 10);
        const request = await storage.getAttendanceOverrideRequest(
          id,
          companyId,
        );
        if (!request) {
          return res.status(404).json({ error: "Override request not found" });
        }
        res.json(request);
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  app.post(
    "/api/attendance/override-requests/:id/approve",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(400)
            .json({ error: "User must be associated with a company" });
        }

        // Only super_admin can approve
        if (req.user?.role !== "super_admin") {
          return res.status(403).json({
            error: "Only super_admin can approve attendance override requests",
          });
        }

        const id = parseInt(req.params.id, 10);
        const { approvalReason } = req.body;

        if (
          !approvalReason ||
          typeof approvalReason !== "string" ||
          approvalReason.trim().length === 0
        ) {
          return res.status(400).json({ error: "approvalReason is required" });
        }

        const approvedRequest = await storage.approveAttendanceOverrideRequest(
          id,
          companyId,
          req.user?.claims?.sub || "",
          approvalReason.trim(),
        );

        res.json(approvedRequest);
      } catch (error: any) {
        res.status(400).json({ error: error.message });
      }
    },
  );

  app.post(
    "/api/attendance/override-requests/:id/reject",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(400)
            .json({ error: "User must be associated with a company" });
        }

        // Only super_admin can reject
        if (req.user?.role !== "super_admin") {
          return res.status(403).json({
            error: "Only super_admin can reject attendance override requests",
          });
        }

        const id = parseInt(req.params.id, 10);
        const { approvalReason } = req.body;

        if (
          !approvalReason ||
          typeof approvalReason !== "string" ||
          approvalReason.trim().length === 0
        ) {
          return res.status(400).json({ error: "approvalReason is required" });
        }

        const rejectedRequest = await storage.rejectAttendanceOverrideRequest(
          id,
          companyId,
          req.user?.claims?.sub || "",
          approvalReason.trim(),
        );

        res.json(rejectedRequest);
      } catch (error: any) {
        res.status(400).json({ error: error.message });
      }
    },
  );

  app.post(
    "/api/attendance/finalize",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(403)
            .json({ error: "User not associated with a company" });
        }

        // Check if user is admin (super_admin or admin role)
        const normalizedRole = req.user?.role
          ?.toLowerCase()
          .replace(/[\s-]/g, "_");
        const isAdmin =
          normalizedRole === "super_admin" ||
          normalizedRole === "super admin" ||
          normalizedRole === "admin";
        if (!isAdmin) {
          return res
            .status(403)
            .json({ error: "Only admins can trigger attendance finalization" });
        }

        const { targetDate, companyId: targetCompanyId } = req.body;

        // Use targetCompanyId if provided (for super_admin), otherwise use user's companyId
        const finalCompanyId = targetCompanyId || companyId;

        // Parse targetDate or use today
        let dateToFinalize: Date;
        if (targetDate) {
          dateToFinalize = new Date(targetDate);
        } else {
          // Get today's date as company-timezone midnight in UTC
          const companySettings =
            await storage.getCompanySettings(finalCompanyId);
          const timezone = companySettings?.timezone || "UTC";
          const { normalizeWorkDate } = await import("./utils/work-date");
          dateToFinalize = normalizeWorkDate(new Date(), timezone);
        }

        // Finalize attendance for the specified date
        const { finalizeAttendanceForCompany } =
          await import("./services/daily-attendance-job");
        await finalizeAttendanceForCompany(finalCompanyId, dateToFinalize);

        res.json({
          success: true,
          message: `Attendance finalized for company ${finalCompanyId} on ${getDateKey(dateToFinalize)}`,
          companyId: finalCompanyId,
          date: getDateKey(dateToFinalize),
        });
      } catch (error: any) {
        console.error("Error in manual attendance finalization:", error);
        res
          .status(500)
          .json({ error: error.message || "Failed to finalize attendance" });
      }
    },
  );

  // Stats route
  app.get("/api/stats", isAuthenticated, async (req: any, res) => {
    try {
      // Get companyId from session first, then fallback to database
      let companyId = req.user.companyId;

      if (!companyId) {
        const userId = req.user.claims.sub;
        const currentUser = await storage.getUser(userId);
        companyId = currentUser?.companyId || undefined;
      }

      if (!companyId) {
        return res
          .status(403)
          .json({ error: "User not associated with a company" });
      }

      const companySettings = await storage.getCompanySettings(companyId);
      const timezone = companySettings?.timezone || "UTC";

      const now = new Date();
      const zonedNow = toZonedTime(now, timezone);
      const yesterdayZoned = new Date(zonedNow);
      yesterdayZoned.setDate(yesterdayZoned.getDate() - 1);
      const yesterday = fromZonedTime(yesterdayZoned, timezone);

      const { getDailyAttendanceRange, getTodayStats } =
        await import("./services/attendance-range-evaluator");
      // const todayStats = await getDailyAttendanceRange(companyId, now, now);
      // const yesterdayStats = await getDailyAttendanceRange(
      //   companyId,
      //   yesterday,
      //   yesterday,
      // );

      const todayStats = await getTodayStats(companyId)
      const yesterdayStats = await getTodayStats(companyId)

      // const totalEmployees = todayStats.length;
      // const presentCount = todayStats.filter(
      //   (s) => s.status === "PRESENT",
      // ).length;
      // const halfCount = todayStats.filter(
      //   (s) => s.status === "HALF_DAY",
      // ).length;
      // const presentToday = presentCount + halfCount;

      // // Only count employees with NO attendance record at all (no flag) as absent
      // // Employees explicitly flagged as "absent" in the DB are excluded
      // const noFlagAbsent = todayStats.filter(
      //   (s) => s.status === "ABSENT" && s.absenceReason === "no_record",
      // );
      // let onLeaveToday = 0;
      // const targetDate = fromZonedTime(zonedNow, timezone);
      // for (const emp of noFlagAbsent) {
      //   const isOnLeave = await storage.isEmployeeOnLeave(
      //     emp.employeeId,
      //     companyId,
      //     targetDate,
      //   );
      //   if (isOnLeave) onLeaveToday++;
      // }
      // const absentToday = Math.max(0, noFlagAbsent.length - onLeaveToday);

      // // Compute active sessions (employees currently clocked in with no clock out)
      // const allActiveSessions = await storage.getActiveAttendances(companyId);
      // // Filter to only today's sessions
      // const todayDateStr = `${zonedNow.getFullYear()}-${String(zonedNow.getMonth() + 1).padStart(2, "0")}-${String(zonedNow.getDate()).padStart(2, "0")}`;
      // const activeSessions = allActiveSessions.filter((s: any) => {
      //   const clockIn = s.clockIn || s.clockInUTC;
      //   if (!clockIn) return false;
      //   const clockInZoned = toZonedTime(new Date(clockIn), timezone);
      //   const clockInDate = `${clockInZoned.getFullYear()}-${String(clockInZoned.getMonth() + 1).padStart(2, "0")}-${String(clockInZoned.getDate()).padStart(2, "0")}`;
      //   return clockInDate === todayDateStr;
      // }).length;

      // const presentYesterdayCount = yesterdayStats.filter(
      //   (s) => s.status === "PRESENT",
      // ).length;
      // const halfYesterdayCount = yesterdayStats.filter(
      //   (s) => s.status === "HALF_DAY",
      // ).length;
      // const presentYesterday = presentYesterdayCount + halfYesterdayCount;
      // const absentYesterday = yesterdayStats.filter(
      //   (s) => s.status === "ABSENT",
      // ).length;

      const stats = {
        totalEmployees: todayStats?.totalEmployees,
        presentToday: todayStats?.present,
        absentToday: todayStats?.absent,
        activeSessions: 0,
        onLeaveToday: 0,
        todayStats,
        comparison: {
          period: "yesterday",
          label: "yesterday",
          presentToday: 0,
          absentToday: 0,
          totalEmployees: 0,
          activeSessions: 0,
        },
      };

      res.json(stats);
    } catch (error: any) {
      console.error(`[/api/stats] Error:`, error);
      res.status(500).json({ error: error.message });
    }
  });

  // ZKTeco device routes
  app.get("/api/device/status", async (req, res) => {
    try {
      // Get the first active device from biometric_devices table
      const devices = await storage.getBiometricDevices();
      const activeDevice = devices.find((d) => d.isActive) || devices[0];

      if (activeDevice && activeDevice.ipAddress) {
        // Use the configured device IP/port
        zktecoService.updateDeviceConfig(
          activeDevice.ipAddress,
          activeDevice.port,
          activeDevice.deviceModel || activeDevice.deviceType,
        );
      }

      const deviceInfo = zktecoService.getDeviceInfo();
      let deviceStatus = await storage.getDeviceStatus(deviceInfo.deviceId);

      if (!deviceStatus) {
        // Create initial device status
        const status = await zktecoService.checkDeviceStatus();
        deviceStatus = await storage.upsertDeviceStatus({
          ...deviceInfo,
          isOnline: status.isOnline,
          firmwareVersion: status.firmwareVersion || null,
          lastSync: status.lastSync || null,
        });
      } else {
        // Update device online status
        const status = await zktecoService.checkDeviceStatus();
        deviceStatus = await storage.upsertDeviceStatus({
          ...deviceInfo,
          isOnline: status.isOnline,
          firmwareVersion:
            status.firmwareVersion || deviceStatus.firmwareVersion,
          lastSync: status.lastSync || deviceStatus.lastSync,
        });
      }

      res.json(deviceStatus);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/device/diagnostics", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      if (!companyId) {
        return res
          .status(400)
          .json({ error: "User must be associated with a company" });
      }

      // Get company-scoped devices
      const devices = await storage.getBiometricDevices(companyId);
      const activeDevice = devices.find((d) => d.isActive) || devices[0];

      if (!activeDevice) {
        return res.json({
          configured: false,
          configDetails: null,
          connectivity: {
            canConnect: false,
            error: "No active biometric device found for this company",
          },
          deviceInfo: null,
          staticIpValidation: {
            enabled: false,
            status: "NOT_CONFIGURED",
            message: "No device configured",
          },
          lastRejectedSync: null,
          lastSuccessfulTcpHandshake: null,
          employeeMapping: {
            completeness: 0,
            totalEmployees: 0,
            employeesWithBiometricId: 0,
            unmappedLogsCount: 0,
          },
          schedulerHealth: {
            isRunning: false,
            lastRealtimeSync: null,
            lastScheduledSync: null,
            devicesInRealtimeMode: 0,
            devicesInScheduledMode: 0,
            devicesInManualMode: 0,
          },
          recommendations: [
            "No active biometric device configured for this company",
          ],
        });
      }

      // Run basic connectivity diagnostics (read-only, no status updates)
      let basicDiagnostics: any = null;
      if (activeDevice && activeDevice.ipAddress) {
        // Use the configured device IP/port for diagnostics only
        zktecoService.updateDeviceConfig(
          activeDevice.ipAddress,
          activeDevice.port,
          activeDevice.deviceModel || activeDevice.deviceType,
        );
        basicDiagnostics = await zktecoService.runDiagnostics();
      }

      // ========== STATIC IP VALIDATION STATUS ==========
      const companySettings = await storage.getCompanySettings(companyId);
      const allowedStaticIps = companySettings?.allowedStaticIps || [];
      const staticIpValidation = {
        enabled: allowedStaticIps.length > 0,
        configuredIps: allowedStaticIps,
        deviceIp: activeDevice.ipAddress || null,
        status: "NOT_CONFIGURED" as
          | "NOT_CONFIGURED"
          | "VALID"
          | "INVALID"
          | "NO_DEVICE_IP",
        message: "",
      };

      if (!activeDevice.ipAddress) {
        staticIpValidation.status = "NO_DEVICE_IP";
        staticIpValidation.message = "Device IP address not configured";
      } else if (allowedStaticIps.length === 0) {
        staticIpValidation.status = "NOT_CONFIGURED";
        staticIpValidation.message =
          "Static IP validation not configured (no restrictions)";
      } else {
        // Normalize IPs for comparison
        const normalizeIP = (ip: string): string => {
          const ipOnly = ip.split(":")[0];
          return ipOnly.replace(/^::ffff:/, "");
        };

        const deviceIpNormalized = normalizeIP(activeDevice.ipAddress);
        const isAllowed = allowedStaticIps.some((allowedIp: string) => {
          if (!allowedIp || typeof allowedIp !== "string") return false;
          return normalizeIP(allowedIp.trim()) === deviceIpNormalized;
        });

        staticIpValidation.status = isAllowed ? "VALID" : "INVALID";
        staticIpValidation.message = isAllowed
          ? `Device IP (${deviceIpNormalized}) is in allowed list`
          : `Device IP (${deviceIpNormalized}) is NOT in allowed list. Allowed IPs: ${allowedStaticIps.join(", ")}`;
      }

      // ========== LAST REJECTED SYNC REASON ==========
      const syncLogs = await storage.getDeviceSyncLogs(
        activeDevice.id,
        10,
        companyId,
      );
      const lastRejectedSync =
        syncLogs
          .filter(
            (log) => log.status === "failed" || (log as any).success === false,
          )
          .sort((a, b) => {
            const timeA =
              (a as any).startedAt || (a as any).completedAt || new Date(0);
            const timeB =
              (b as any).startedAt || (b as any).completedAt || new Date(0);
            return new Date(timeB).getTime() - new Date(timeA).getTime();
          })[0] || null;

      const lastRejectedSyncInfo = lastRejectedSync
        ? {
            timestamp:
              (lastRejectedSync as any).startedAt ||
              (lastRejectedSync as any).completedAt ||
              null,
            reason: (lastRejectedSync as any).errorMessage || "Unknown error",
            syncType: (lastRejectedSync as any).syncType || "unknown",
            recordsProcessed: (lastRejectedSync as any).recordsProcessed || 0,
            recordsFailed: (lastRejectedSync as any).recordsFailed || 0,
          }
        : null;

      // ========== LAST SUCCESSFUL TCP HANDSHAKE ==========
      const lastSuccessfulTcpHandshake = activeDevice.lastSeenAt
        ? {
            timestamp: activeDevice.lastSeenAt,
            connectionStatus: activeDevice.connectionStatus || "unknown",
            isOnline: activeDevice.isOnline || false,
          }
        : null;

      // ========== EMPLOYEE MAPPING COMPLETENESS ==========
      const employees = await storage.getEmployees(companyId);
      const activeEmployees = employees.filter(
        (emp) => emp.status === "active",
      );
      const employeesWithBiometricId = activeEmployees.filter(
        (emp) => emp.biometricId && emp.biometricId.trim() !== "",
      );
      const last7dDate = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      const recentUnmappedCount = await RawAttendanceLogModel.countDocuments({
        companyId,
        deviceId: String(activeDevice.deviceId || activeDevice.id),
        rejectedReason: "NO_EMPLOYEE_MAPPING",
        punchTimeUTC: { $gte: last7dDate },
      });

      const employeeMapping = {
        completeness:
          activeEmployees.length > 0
            ? Math.round(
                (employeesWithBiometricId.length / activeEmployees.length) *
                  100,
              )
            : 0,
        totalEmployees: activeEmployees.length,
        employeesWithBiometricId: employeesWithBiometricId.length,
        unmappedLogsCount: recentUnmappedCount,
      };

      // ========== SCHEDULER HEALTH ==========
      const allCompanyDevices = await storage.getBiometricDevices(companyId);
      const realtimeDevices = allCompanyDevices.filter(
        (d) => d.isActive && d.syncMode === "realtime",
      );
      const scheduledDevices = allCompanyDevices.filter(
        (d) => d.isActive && d.syncMode === "scheduled",
      );
      const manualDevices = allCompanyDevices.filter(
        (d) => d.isActive && d.syncMode === "manual",
      );

      // Get most recent sync times
      const allSyncLogs = await storage.getDeviceSyncLogs(
        undefined,
        50,
        companyId,
      );
      const successfulSyncs = allSyncLogs
        .filter(
          (log) =>
            (log as any).status === "success" || (log as any).success === true,
        )
        .sort((a, b) => {
          const timeA =
            (a as any).startedAt || (a as any).completedAt || new Date(0);
          const timeB =
            (b as any).startedAt || (b as any).completedAt || new Date(0);
          return new Date(timeB).getTime() - new Date(timeA).getTime();
        });

      const lastRealtimeSync =
        successfulSyncs.filter((log) => {
          const device = allCompanyDevices.find(
            (d) => d.id === (log as any).deviceId,
          );
          return device?.syncMode === "realtime";
        })[0] || null;

      const lastScheduledSync =
        successfulSyncs.filter((log) => {
          const device = allCompanyDevices.find(
            (d) => d.id === (log as any).deviceId,
          );
          return device?.syncMode === "scheduled";
        })[0] || null;

      const schedulerHealth = {
        isRunning: true, // Scheduler is always running if server is up
        lastRealtimeSync: lastRealtimeSync
          ? {
              timestamp:
                (lastRealtimeSync as any).startedAt ||
                (lastRealtimeSync as any).completedAt,
              deviceId: (lastRealtimeSync as any).deviceId,
              recordsProcessed: (lastRealtimeSync as any).recordsProcessed || 0,
            }
          : null,
        lastScheduledSync: lastScheduledSync
          ? {
              timestamp:
                (lastScheduledSync as any).startedAt ||
                (lastScheduledSync as any).completedAt,
              deviceId: (lastScheduledSync as any).deviceId,
              recordsProcessed:
                (lastScheduledSync as any).recordsProcessed || 0,
            }
          : null,
        devicesInRealtimeMode: realtimeDevices.length,
        devicesInScheduledMode: scheduledDevices.length,
        devicesInManualMode: manualDevices.length,
        realtimeIntervalSeconds: 30,
        scheduledCheckIntervalSeconds: 60,
      };

      // ========== DEVICE LOG HEALTH ==========
      const deviceIdKey = String(activeDevice.deviceId || activeDevice.id);
      let lastLogAt: Date | null = null;
      let lastLogReceivedAt: Date | null = null;
      let logsLast24h = 0;
      let logsLast7d = 0;
      let logStalenessHours: number | null = null;
      try {
        type RawAttendanceLogTimestamp = Pick<
          RawAttendanceLogDoc,
          "punchTimeUTC" | "receivedAt"
        >;
        const nowMs = Date.now();
        const [latestLog, count24h, count7d] = await Promise.all([
          RawAttendanceLogModel.findOne({ companyId, deviceId: deviceIdKey })
            .sort({ punchTimeUTC: -1 })
            .select({ punchTimeUTC: 1, receivedAt: 1 })
            .lean<RawAttendanceLogTimestamp>(),
          RawAttendanceLogModel.countDocuments({
            companyId,
            deviceId: deviceIdKey,
            punchTimeUTC: { $gte: new Date(nowMs - 24 * 60 * 60 * 1000) },
          }),
          RawAttendanceLogModel.countDocuments({
            companyId,
            deviceId: deviceIdKey,
            punchTimeUTC: { $gte: new Date(nowMs - 7 * 24 * 60 * 60 * 1000) },
          }),
        ]);
        lastLogAt = latestLog?.punchTimeUTC
          ? new Date(latestLog.punchTimeUTC)
          : null;
        lastLogReceivedAt = latestLog?.receivedAt
          ? new Date(latestLog.receivedAt)
          : null;
        logsLast24h = count24h;
        logsLast7d = count7d;
        if (lastLogAt) {
          logStalenessHours = Math.round(
            (nowMs - lastLogAt.getTime()) / (1000 * 60 * 60),
          );
        }
      } catch (logError: unknown) {
        const message =
          logError instanceof Error ? logError.message : String(logError);
        console.warn(
          "[DIAGNOSTICS] Failed to load device log health:",
          message,
        );
      }

      // Build enhanced diagnostics response
      const enhancedDiagnostics = {
        // Basic diagnostics (from zktecoService)
        configured: basicDiagnostics?.configured ?? false,
        configDetails: basicDiagnostics?.configDetails || {
          ip: activeDevice.ipAddress,
          port: activeDevice.port,
          deviceName: activeDevice.deviceName,
          deviceId: activeDevice.deviceId,
          syncMode: activeDevice.syncMode,
          syncInterval: activeDevice.syncInterval,
        },
        connectivity: basicDiagnostics?.connectivity || {
          canConnect: activeDevice.isOnline || false,
          responseTime: null,
          error: activeDevice.lastSyncError || null,
        },
        deviceInfo: basicDiagnostics?.deviceInfo || {
          firmwareVersion: activeDevice.firmwareVersion,
          serialNumber: activeDevice.serialNumber,
          deviceName: activeDevice.deviceName,
        },

        // Enhanced diagnostics
        staticIpValidation,
        lastRejectedSync: lastRejectedSyncInfo,
        lastSuccessfulTcpHandshake,
        employeeMapping,
        schedulerHealth,
        deviceLogHealth: {
          lastLogAt,
          lastLogReceivedAt,
          logsLast24h,
          logsLast7d,
          logStalenessHours,
        },

        // Recommendations
        recommendations: [
          ...(basicDiagnostics?.recommendations || []),
          ...(staticIpValidation.status === "INVALID"
            ? [
                `Static IP validation failed: ${staticIpValidation.message}. Update company settings or device IP.`,
              ]
            : []),
          ...(employeeMapping.completeness < 80
            ? [
                `Employee mapping completeness is ${employeeMapping.completeness}%. ${employeeMapping.employeesWithBiometricId}/${employeeMapping.totalEmployees} employees have biometricId configured.`,
                employeeMapping.unmappedLogsCount > 0
                  ? `${employeeMapping.unmappedLogsCount} unmapped biometric logs in the last 7 days. Review DeviceUnmappedLogs.`
                  : null,
              ].filter(Boolean)
            : []),
          ...(lastRejectedSyncInfo
            ? [
                `Last sync failed: ${lastRejectedSyncInfo.reason} (${lastRejectedSyncInfo.syncType}, ${lastRejectedSyncInfo.recordsFailed} records failed)`,
              ]
            : []),
          ...(!lastSuccessfulTcpHandshake
            ? [
                "No successful TCP handshake recorded. Device may be offline or unreachable.",
              ]
            : []),
          ...(schedulerHealth.devicesInRealtimeMode === 0 &&
          schedulerHealth.devicesInScheduledMode === 0
            ? [
                "No devices configured for automatic syncing. All devices are in manual mode.",
              ]
            : []),
          ...(!lastLogAt
            ? [
                "No biometric logs ingested yet for this device. If the device is online but logs remain empty, check on-device storage, attendance mode, and perform a reboot.",
              ]
            : []),
          ...(lastLogAt && logStalenessHours !== null && logStalenessHours >= 24
            ? [
                `No new device logs since ${new Date(lastLogAt).toISOString()}. If syncs are running but logs are stale, check device storage usage, attendance mode, and consider a factory reset/firmware update.`,
              ]
            : []),
        ].filter(Boolean),
      };

      res.json(enhancedDiagnostics);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/device/user/add", isAuthenticated, async (req: any, res) => {
    try {
      const { userId, name, employeeId, deviceId } = req.body;

      if (!userId || !name) {
        return res.status(400).json({ error: "userId and name are required" });
      }

      // Get device - use provided deviceId or find active device
      let device;
      if (deviceId) {
        device = await storage.getBiometricDevice(parseInt(deviceId, 10));
      } else {
        const devices = await storage.getBiometricDevices();
        device = devices.find((d) => d.isActive);
      }

      if (!device || !device.ipAddress) {
        return res.status(400).json({ error: "No active device configured" });
      }

      // Update zktecoService with device config
      zktecoService.updateDeviceConfig(
        device.ipAddress,
        device.port,
        device.deviceModel || device.deviceType,
      );

      // Check if user already exists in device by fetching attendance logs
      // If user has attendance records, they're already in device
      const records = await zktecoService.fetchAttendanceRecords();
      const existingUser = records.find(
        (r: any) => r.biometricUserId === userId.toString(),
      );

      if (existingUser) {
        return res.json({
          success: false,
          message: `User with biometric ID ${userId} already exists in device`,
          alreadyExists: true,
        });
      }

      const success = await zktecoService.addUserToDevice(userId, name);

      if (success) {
        // Update employee record with biometricId if employeeId is provided
        if (employeeId) {
          try {
            const empId = parseInt(employeeId, 10);
            await storage.updateEmployee(empId, {
              biometricId: userId.toString(),
            });
          } catch (updateError) {
            console.error("Error updating employee biometricId:", updateError);
            // Don't fail the request if employee update fails
          }
        }

        res.json({
          success: true,
          message: "User added to device successfully",
        });
      } else {
        res.status(500).json({ error: "Failed to add user to device" });
      }
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/device/user/remove", async (req, res) => {
    try {
      const { userId } = req.body;

      if (!userId) {
        return res.status(400).json({ error: "userId is required" });
      }

      const success = await zktecoService.removeUserFromDevice(userId);

      if (success) {
        res.json({
          success: true,
          message: "User removed from device successfully",
        });
      } else {
        res.status(500).json({ error: "Failed to remove user from device" });
      }
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Get employee sync status with device
  app.get(
    "/api/device/employee-sync-status",
    isAuthenticated,
    async (req: any, res) => {
      try {
        // Get companyId from authenticated user
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(400)
            .json({ error: "User must be associated with a company" });
        }

        // Filter employees by company
        const employees = await storage.getEmployees(companyId);

        // Check if there's an active device configured for this company
        const devices = await storage.getBiometricDevices(companyId);
        const hasActiveDevice = devices.some((d) => d.isActive && d.ipAddress);

        const lastPunches = await RawAttendanceLogModel.aggregate<{
          _id: number;
          lastPunch: Date;
        }>([
          { $match: { companyId, employeeId: { $ne: null } } },
          {
            $group: {
              _id: "$employeeId",
              lastPunch: { $max: "$punchTimeUTC" },
            },
          },
        ]);
        const lastPunchByEmployee = new Map(
          lastPunches.map((row) => [Number(row._id), row.lastPunch]),
        );

        // Map employees with sync status
        // isSynced = true if:
        // 1. Employee has biometricId set AND
        // 2. There's an active device configured
        // Note: We show "Synced" when employee is added to device, not only after they clock in/out
        const employeeSyncStatus = employees.map((emp) => {
          const hasAttendanceFromDevice = lastPunchByEmployee.has(emp.id);
          const isSynced = hasActiveDevice && !!emp.biometricId;
          const lastPunch = lastPunchByEmployee.get(emp.id) || null;

          return {
            id: emp.id,
            employeeId: emp.employeeId,
            firstName: emp.firstName,
            lastName: emp.lastName,
            biometricId: emp.biometricId,
            isSynced: isSynced, // Only synced if they're actually on the device (have attendance records)
            hasUsedDevice: hasAttendanceFromDevice,
            lastAttendanceDate: lastPunch,
          };
        });

        res.json(employeeSyncStatus);
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Sync device users to employees - creates new employees and updates existing ones
  app.post(
    "/api/employees/sync-from-device",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(403)
            .json({ error: "User not associated with a company" });
        }

        // Get the first active device
        const devices = await storage.getBiometricDevices(companyId);
        const activeDevice = devices.find((d) => d.isActive);

        if (!activeDevice || !activeDevice.ipAddress) {
          return res.status(400).json({ error: "No active device configured" });
        }

        // Update zktecoService with device config
        zktecoService.updateDeviceConfig(
          activeDevice.ipAddress,
          activeDevice.port,
          activeDevice.deviceModel || activeDevice.deviceType,
        );

        // Fetch attendance records from device to extract unique biometric IDs and names
        const records = await zktecoService.fetchAttendanceRecords();
        const employees = await storage.getEmployees(companyId);

        // Create a map of biometric IDs to names from device logs
        const deviceUserMap = new Map<string, string>();
        records.forEach((r: any) => {
          const bioId = r.biometricUserId;
          const name = r.name || "";
          if (
            bioId &&
            (!deviceUserMap.has(bioId) || !deviceUserMap.get(bioId))
          ) {
            deviceUserMap.set(bioId, name);
          }
        });

        // Extract unique biometric user IDs from device logs
        const deviceBiometricIds = Array.from(deviceUserMap.keys());

        let created = 0;
        let updated = 0;
        let skipped = 0;
        const errors: string[] = [];

        // Get company settings for default currency
        const companySettings = await storage.getCompanySettings(companyId);
        const defaultCurrency = companySettings?.defaultCurrency || "PKR";

        // Process each device user
        for (const biometricId of deviceBiometricIds) {
          try {
            const deviceUserName = deviceUserMap.get(biometricId) || "";

            // Auto-link: active employeeId matching device user ID
            const employeeByEmployeeId = employees.find(
              (emp) =>
                emp.status === "active" && emp.employeeId === biometricId,
            );
            if (
              employeeByEmployeeId &&
              employeeByEmployeeId.biometricId !== biometricId
            ) {
              await storage.updateEmployee(employeeByEmployeeId.id, {
                biometricId,
              });
              updated++;
              continue;
            }

            // Try to find existing employee by biometricId
            let employee = employees.find(
              (emp) => emp.biometricId === biometricId,
            );

            if (employee) {
              // Update existing employee - only update name if device has name
              if (deviceUserName) {
                const nameParts = deviceUserName.trim().split(/\s+/);
                const firstName = nameParts[0] || employee.firstName;
                const lastName =
                  nameParts.slice(1).join(" ") || employee.lastName || "";

                await storage.updateEmployee(employee.id, {
                  firstName,
                  lastName,
                  biometricId: biometricId,
                });
              } else {
                // Just update biometricId if no name from device
                await storage.updateEmployee(employee.id, {
                  biometricId: biometricId,
                });
              }
              updated++;
            } else {
              // Create new employee
              // Generate unique employee ID
              const existingIds = employees.map(
                (emp) => parseInt(emp.employeeId.replace(/\D/g, "")) || 0,
              );
              const nextId =
                existingIds.length > 0 ? Math.max(...existingIds) + 1 : 1;
              const employeeId = `EMP${String(nextId).padStart(4, "0")}`;

              // Parse name from device (device usually has single name field)
              const nameParts = deviceUserName.trim().split(/\s+/);
              const firstName = nameParts[0] || `Employee${nextId}`;
              const lastName = nameParts.slice(1).join(" ") || "";

              // Create employee with only Name and BiometricID
              const newEmployee: any = {
                employeeId,
                firstName,
                lastName,
                email: "", // Empty - not available from device
                status: "active",
                biometricId: biometricId,
                companyId,
              };
              // Add currency if it's a valid field
              if (defaultCurrency) {
                newEmployee.currency = defaultCurrency;
              }
              await storage.createEmployee(newEmployee);
              created++;
            }
          } catch (error: any) {
            errors.push(
              `Error processing biometric ID ${biometricId}: ${error.message}`,
            );
          }
        }

        res.json({
          success: true,
          message: `Sync completed: ${created} created, ${updated} updated, ${skipped} skipped`,
          created,
          updated,
          skipped,
          totalDeviceUsers: deviceBiometricIds.length,
          errors: errors.length > 0 ? errors : undefined,
        });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Sync users from device - extract biometric IDs from attendance logs and match with employees
  app.post(
    "/api/device/sync-users-from-logs",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(403)
            .json({ error: "User not associated with a company" });
        }

        // Get the first active device
        const devices = await storage.getBiometricDevices(companyId);
        const activeDevice = devices.find((d) => d.isActive) || devices[0];

        if (!activeDevice || !activeDevice.ipAddress) {
          return res.status(400).json({ error: "No active device configured" });
        }

        // Update zktecoService with device config
        zktecoService.updateDeviceConfig(
          activeDevice.ipAddress,
          activeDevice.port,
          activeDevice.deviceModel || activeDevice.deviceType,
        );

        // Fetch attendance records from device to extract unique biometric IDs and names
        const records = await zktecoService.fetchAttendanceRecords();
        const employees = await storage.getEmployees(companyId);

        // Create a map of biometric IDs to names from device logs
        const deviceUserMap = new Map<string, string>();
        records.forEach((r: any) => {
          const bioId = r.biometricUserId;
          const name = r.name || "";
          if (
            bioId &&
            (!deviceUserMap.has(bioId) || !deviceUserMap.get(bioId))
          ) {
            deviceUserMap.set(bioId, name);
          }
        });

        // Extract unique biometric user IDs from device logs
        const deviceBiometricIds = Array.from(deviceUserMap.keys());

        let matched = 0;
        let updated = 0;
        const errors: string[] = [];

        // Match employees by multiple methods
        for (const biometricId of deviceBiometricIds) {
          try {
            const deviceUserName = deviceUserMap.get(biometricId) || "";

            // Try multiple matching strategies:
            // 1. By biometricId
            let employee = employees.find(
              (emp) => emp.biometricId === biometricId,
            );

            // 2. By employeeId
            if (!employee) {
              employee = employees.find(
                (emp) =>
                  emp.status === "active" && emp.employeeId === biometricId,
              );
            }

            // 3. By first name only (device has single name field)
            if (!employee && deviceUserName) {
              employee = employees.find(
                (emp) =>
                  emp.firstName.toLowerCase() ===
                  deviceUserName.toLowerCase().trim(),
              );
            }

            if (employee) {
              matched++;
              // Update employee with biometricId if not already set
              if (
                !employee.biometricId ||
                employee.biometricId !== biometricId
              ) {
                await storage.updateEmployee(employee.id, {
                  biometricId: biometricId,
                });
                updated++;
              }
            } else {
              errors.push(
                `No employee found for biometric ID: ${biometricId}${deviceUserName ? ` (${deviceUserName})` : ""}`,
              );
            }
          } catch (error: any) {
            errors.push(
              `Error processing biometric ID ${biometricId}: ${error.message}`,
            );
          }
        }

        res.json({
          success: true,
          message: `Synced ${matched} employees from device logs`,
          matched,
          updated,
          totalDeviceUsers: deviceBiometricIds.length,
          errors: errors.length > 0 ? errors : undefined,
        });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  app.post("/api/device/sync", async (req, res) => {
    try {
      const deviceInfo = zktecoService.getDeviceInfo();

      // Fetch attendance records from device
      const records = await zktecoService.fetchAttendanceRecords();

      let synced = 0;
      const employees = await storage.getEmployees();

      for (const record of records) {
        // Try multiple matching strategies
        const biometricUserId = record.biometricUserId;
        const deviceUserName = (record as any).name || "";

        // 1. Match by biometricId
        let employee = employees.find((e) => e.biometricId === biometricUserId);

        // 2. Match by employeeId if biometricId doesn't match
        if (!employee && biometricUserId) {
          employee = employees.find((e) => e.employeeId === biometricUserId);
        }

        // 3. Match by first name only (device has single name field)
        if (!employee && deviceUserName) {
          employee = employees.find(
            (e) =>
              e.firstName.toLowerCase() === deviceUserName.toLowerCase().trim(),
          );
        }

        if (employee) {
          // Update employee with biometricId if not set
          if (!employee.biometricId && biometricUserId) {
            try {
              await storage.updateEmployee(employee.id, {
                biometricId: biometricUserId,
              });
            } catch (e) {
              // Ignore update errors
            }
          }

          const companyId = employee.companyId
            ? String(employee.companyId)
            : null;
          if (!companyId) {
            // Cannot tenant-safely read/write attendance without companyId
            continue;
          }

          // Get company timezone and convert device time from company timezone to UTC
          const companySettings = companyId
            ? await storage.getCompanySettings(companyId)
            : null;
          const companyTimezone = companySettings?.timezone || "UTC";
          const deviceTime = new Date(record.timestamp);
          const logTime = fromZonedTime(deviceTime, companyTimezone);

          // Check if employee already has an active session
          const activeSession = await storage.getActiveAttendance(
            employee.id,
            companyId,
          );

          if (activeSession) {
            // Intelligent clock out logic
            const clockInTime = new Date(activeSession.clockIn).getTime();
            const logTimeMs = logTime.getTime();
            const timeDiff = logTimeMs - clockInTime;

            // Check if this is a duplicate scan (within 1 minute of clock in)
            const isDuplicateScan = Math.abs(timeDiff) < 60000; // Within 1 minute = duplicate scan

            if (isDuplicateScan && timeDiff <= 0) {
              // This is a duplicate scan at or before clock in time - skip it
              console.log(
                `Skipping duplicate scan for employee ${employee.id} (within 1 minute of clock in, timeDiff: ${timeDiff}ms)`,
              );
              continue;
            }

            // If there's an active session and the new scan is after clock in, it's a clock out
            // Always close the active session unless it's a duplicate
            if (timeDiff > 0) {
              // This is a clock out - update existing record with device timestamp
              try {
                // Calculate hours worked to determine if half-day
                const hoursWorked = timeDiff / (1000 * 60 * 60);

                // Determine attendance status: half-day if 4.5-5 hours, otherwise present
                let attendanceStatus = "present";
                if (hoursWorked >= 4.5 && hoursWorked <= 5.5) {
                  attendanceStatus = "half_day";
                }

                // TENANT-SAFE: Include companyId for tenant isolation
                await storage.updateAttendanceRecord(
                  activeSession.id,
                  {
                    clockOut: logTime,
                    attendanceStatus: attendanceStatus,
                  } as any,
                  {
                    companyId, // TENANT-SAFE: Always provide companyId
                  },
                );

                console.log(
                  `✓ Clock OUT updated for employee ${employee.id}: Record ${activeSession.id}, ClockIn: ${new Date(activeSession.clockIn).toISOString()}, ClockOut: ${logTime.toISOString()}`,
                );
              } catch (updateError: any) {
                console.error(
                  `✗ Failed to update clock out for employee ${employee.id}: ${updateError.message}`,
                );
                console.error(`  Error stack: ${updateError.stack}`);
              }
            } else {
              // Time difference is negative or zero - this shouldn't happen normally
              // But if it does, close the old session and create a new one
              console.log(
                `⚠ Active session exists but log time (${logTime.toISOString()}) is before clock in (${new Date(activeSession.clockIn).toISOString()}) - closing old session`,
              );
              try {
                const clockInDate =
                  activeSession.clockIn instanceof Date
                    ? activeSession.clockIn
                    : new Date(activeSession.clockIn);
                // TENANT-SAFE: Include companyId for tenant isolation
                await storage.updateAttendanceRecord(
                  activeSession.id,
                  {
                    clockOut: new Date(
                      clockInDate.getTime() + 8 * 60 * 60 * 1000,
                    ), // Default 8 hours if no clock out
                    attendanceStatus: "present",
                  } as any,
                  {
                    companyId, // TENANT-SAFE: Always provide companyId
                  },
                );
                console.log(
                  `Closed old session for employee ${employee.id} and creating new one`,
                );

                // Create new clock in with validation
                const { attendanceValidationService } =
                  await import("./services/attendance-validation-service");

                const recordData: any = {
                  employeeId: employee.id,
                  clockIn: logTime,
                  clockOut: null,
                  biometricStatus: "success",
                  deviceId: deviceInfo.deviceId,
                  notes: null,
                  companyId: companyId,
                };

                // Generate deviceLogHash for historical sync
                const deviceLogHash = crypto
                  .createHash("sha256")
                  .update(
                    `${deviceInfo.deviceId}-${employee.id}-${logTime.toISOString()}-${record.timestamp}`,
                  )
                  .digest("hex");
                recordData.deviceLogHash = deviceLogHash;

                const validation =
                  await attendanceValidationService.validateBiometricRecord(
                    recordData,
                    {
                      checkDuplicates: true,
                      allowDefaults: true,
                    },
                  );

                if (!validation.valid) {
                  console.error(
                    `Validation failed for sync-month (closing session): ${validation.errors.join("; ")}`,
                  );
                  continue;
                }

                if (validation.validatedData) {
                  Object.assign(recordData, validation.validatedData);
                }

                recordData.attendanceStatus =
                  recordData.attendanceStatus || "present";

                await storage.createAttendanceRecord(recordData, {
                  validationResult: validation,
                });
              } catch (e) {
                console.error(`Error closing old session: ${e}`);
              }
            }
          } else {
            // No active session - create new clock in
            // Check for duplicate clock-in within 1 minute to avoid duplicates
            const allRecords = await storage.getAllAttendanceRecords(companyId);
            const employeeRecords = allRecords.filter(
              (rec: any) => rec.employeeId === employee.id,
            );
            const logTimeMs = logTime.getTime();

            const isDuplicate = employeeRecords.some((rec: any) => {
              if (!rec.clockIn) return false;
              const recTime = new Date(rec.clockIn).getTime();
              return Math.abs(recTime - logTimeMs) < 60000; // Within 1 minute
            });

            if (!isDuplicate) {
              // Validate biometric record before creating
              const { attendanceValidationService } =
                await import("./services/attendance-validation-service");

              const recordData: any = {
                employeeId: employee.id,
                clockIn: logTime,
                clockOut: null,
                biometricStatus: "success",
                deviceId: deviceInfo.deviceId,
                notes: null,
                companyId: companyId,
              };

              // Generate deviceLogHash for historical sync
              const deviceLogHash = crypto
                .createHash("sha256")
                .update(
                  `${deviceInfo.deviceId}-${employee.id}-${logTime.toISOString()}-${record.timestamp}`,
                )
                .digest("hex");
              recordData.deviceLogHash = deviceLogHash;

              const validation =
                await attendanceValidationService.validateBiometricRecord(
                  recordData,
                  {
                    checkDuplicates: true,
                    allowDefaults: true,
                  },
                );

              if (!validation.valid) {
                console.error(
                  `Validation failed for sync-month: ${validation.errors.join("; ")}`,
                );
                continue;
              }

              if (validation.validatedData) {
                Object.assign(recordData, validation.validatedData);
              }

              recordData.attendanceStatus =
                recordData.attendanceStatus || "present";

              await storage.createAttendanceRecord(recordData, {
                validationResult: validation,
              });
            } else {
              console.log(
                `Skipping duplicate clock in for employee ${employee.id} (within 1 minute of existing record)`,
              );
              continue;
            }
          }
          synced++;
        }
      }

      // Update device last sync time
      await storage.upsertDeviceStatus({
        ...deviceInfo,
        isOnline: true,
        lastSync: new Date(),
        firmwareVersion: null,
      });

      res.json({ success: true, recordsSynced: synced });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/device/sync-month", async (req, res) => {
    try {
      const { employeeId, month, year } = req.body;

      if (!employeeId || month === undefined || year === undefined) {
        return res
          .status(400)
          .json({ error: "employeeId, month, and year are required" });
      }

      const employee = await storage.getEmployee(employeeId);
      if (!employee) {
        return res.status(404).json({ error: "Employee not found" });
      }

      if (!employee.biometricId) {
        return res
          .status(400)
          .json({ error: "Employee does not have a biometric ID" });
      }

      const deviceInfo = zktecoService.getDeviceInfo();

      // Fetch all attendance records from device
      const allRecords = await zktecoService.fetchAttendanceRecords();

      // Filter records for the specific employee and month/year
      const monthRecords = allRecords.filter((record) => {
        if (record.biometricUserId !== employee.biometricId) {
          return false;
        }

        const recordDate = new Date(record.timestamp);
        return (
          recordDate.getMonth() === month && recordDate.getFullYear() === year
        );
      });

      let synced = 0;
      for (const record of monthRecords) {
        // Check if this record already exists
        const existingRecordsResult = await storage.getAttendanceRecords();
        const existingRecords = Array.isArray(existingRecordsResult)
          ? existingRecordsResult
          : existingRecordsResult.records;
        const alreadyExists = existingRecords.some((existing: any) => {
          const existingDate = new Date(existing.clockIn);
          const recordDate = new Date(record.timestamp);
          return (
            existing.employeeId === employeeId &&
            existingDate.getTime() === recordDate.getTime()
          );
        });

        if (!alreadyExists) {
          // Get company timezone and convert device time from company timezone to UTC
          const companyId = employee.companyId || undefined;
          const companySettings = companyId
            ? await storage.getCompanySettings(companyId)
            : null;
          const companyTimezone = companySettings?.timezone || "UTC";
          const deviceTime = new Date(record.timestamp);
          const logTime = fromZonedTime(deviceTime, companyTimezone);

          await storage.createAttendanceRecord({
            employeeId: employee.id,
            clockIn: logTime, // Converted to UTC
            clockOut: null,
            biometricStatus: "success",
            deviceId: deviceInfo.deviceId,
            notes: null,
            companyId: companyId, // Multi-tenant: company association
          } as any);
          synced++;
        }
      }

      res.json({ success: true, recordsSynced: synced });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Reports routes
  app.get("/api/reports", isAuthenticated, async (req: any, res) => {
    try {
      // Get companyId from session first, then fallback to database
      let companyId = req.user.companyId;

      if (!companyId) {
        const userId = req.user.claims.sub;
        const currentUser = await storage.getUser(userId);
        companyId = currentUser?.companyId || undefined;
      }

      const period = (req.query.period as string) || "month";
      const employeeId = req.query.employeeId
        ? parseInt(req.query.employeeId as string, 10)
        : undefined;

      const parseValidDate = (value: unknown): Date | null => {
        if (typeof value !== "string") return null;
        const trimmed = value.trim();
        if (
          !trimmed ||
          trimmed.toLowerCase() === "undefined" ||
          trimmed.toLowerCase() === "null"
        ) {
          return null;
        }
        const parsed = new Date(trimmed);
        return Number.isNaN(parsed.getTime()) ? null : parsed;
      };

      // Handle custom date range
      let startDate: Date | undefined;
      let endDate: Date | undefined;
      if (period === "custom" && req.query.startDate && req.query.endDate) {
        const parsedStart = parseValidDate(req.query.startDate);
        const parsedEnd = parseValidDate(req.query.endDate);
        if (!parsedStart || !parsedEnd) {
          return res.status(400).json({
            error:
              "Invalid custom date range. startDate and endDate must be valid ISO dates.",
          });
        }
        if (parsedStart > parsedEnd) {
          return res.status(400).json({
            error:
              "Invalid custom date range. startDate must be before or equal to endDate.",
          });
        }
        startDate = parsedStart;
        endDate = parsedEnd;
      }

      const reportData = await storage.getRawReportData(
        period,
        companyId,
        employeeId,
        startDate,
        endDate,
      );
      res.json({ reportData, companyId });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get(
    "/api/reports/employee/:employeeId",
    isAuthenticated,
    async (req: any, res) => {
      try {
        // Get companyId from session first, then fallback to database
        let companyId = req.user?.companyId;

        if (!companyId) {
          const userId = req.user?.claims?.sub;
          if (userId) {
            const currentUser = await storage.getUser(userId);
            companyId = currentUser?.companyId || undefined;
          }
        }

        const employeeId = parseInt(req.params.employeeId, 10);

        // Verify employee belongs to company
        if (companyId) {
          // Get employee without company filter first to check its companyId
          const employee = await storage.getEmployee(employeeId);
          if (!employee) {
            return res.status(404).json({ error: "Employee not found" });
          }

          // Check if employee belongs to company (direct or indirect)
          const hasDirectCompanyId = employee.companyId === companyId;
          let hasIndirectCompanyId = false;

          if (!hasDirectCompanyId) {
            // Check indirect relationship through users
            const companyEmployeeIds =
              await storage.getCompanyEmployeeIds(companyId);
            hasIndirectCompanyId = companyEmployeeIds.includes(employeeId);
          }

          if (!hasDirectCompanyId && !hasIndirectCompanyId) {
            return res.status(403).json({
              error: "Forbidden: Employee does not belong to your company",
            });
          }
        }

        const period = (req.query.period as string) || "month";

        const parseValidDate = (value: unknown): Date | null => {
          if (typeof value !== "string") return null;
          const trimmed = value.trim();
          if (
            !trimmed ||
            trimmed.toLowerCase() === "undefined" ||
            trimmed.toLowerCase() === "null"
          ) {
            return null;
          }
          const parsed = new Date(trimmed);
          return Number.isNaN(parsed.getTime()) ? null : parsed;
        };

        // Handle custom date range
        let startDate: Date | undefined;
        let endDate: Date | undefined;
        if (period === "custom" && req.query.startDate && req.query.endDate) {
          const parsedStart = parseValidDate(req.query.startDate);
          const parsedEnd = parseValidDate(req.query.endDate);
          if (!parsedStart || !parsedEnd) {
            return res.status(400).json({
              error:
                "Invalid custom date range. startDate and endDate must be valid ISO dates.",
            });
          }
          if (parsedStart > parsedEnd) {
            return res.status(400).json({
              error:
                "Invalid custom date range. startDate must be before or equal to endDate.",
            });
          }
          startDate = parsedStart;
          endDate = parsedEnd;
        }

        const analytics = await storage.getEmployeeAnalytics(
          employeeId,
          period,
          companyId,
          startDate,
          endDate,
        );
        res.json(analytics);
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Payroll Periods routes
  app.post("/api/payroll/periods", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      if (!companyId) {
        return res.status(400).json({ error: "Company ID is required" });
      }

      const { periodStart, periodEnd, notes } = req.body;
      if (!periodStart || !periodEnd) {
        return res
          .status(400)
          .json({ error: "periodStart and periodEnd are required" });
      }

      const period = await storage.createPayrollPeriod({
        companyId,
        periodStart: new Date(periodStart),
        periodEnd: new Date(periodEnd),
        status: "draft",
        notes: notes || null,
      });

      res.status(201).json(period);
    } catch (error: any) {
      console.error("Error creating payroll period:", error);
      res
        .status(500)
        .json({ error: error.message || "Failed to create payroll period" });
    }
  });

  app.get("/api/payroll/periods", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      if (!companyId) {
        return res.status(400).json({ error: "Company ID is required" });
      }

      const status = req.query.status as string | undefined;
      const periods = await storage.getPayrollPeriods(companyId, status);
      res.json(periods);
    } catch (error: any) {
      console.error("Error fetching payroll periods:", error);
      res
        .status(500)
        .json({ error: error.message || "Failed to fetch payroll periods" });
    }
  });

  app.get(
    "/api/payroll/periods/:id",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res.status(400).json({ error: "Company ID is required" });
        }

        const periodId = parseInt(req.params.id);
        if (isNaN(periodId)) {
          return res.status(400).json({ error: "Invalid period ID" });
        }

        const period = await storage.getPayrollPeriod(periodId, companyId);
        if (!period) {
          return res.status(404).json({ error: "Payroll period not found" });
        }

        res.json(period);
      } catch (error: any) {
        console.error("Error fetching payroll period:", error);
        res
          .status(500)
          .json({ error: error.message || "Failed to fetch payroll period" });
      }
    },
  );

  // Calculate payroll for a period
  app.post(
    "/api/payroll/periods/:id/calculate",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res.status(400).json({ error: "Company ID is required" });
        }

        const periodId = parseInt(req.params.id);
        if (isNaN(periodId)) {
          return res.status(400).json({ error: "Invalid period ID" });
        }

        const userId = req.user?.id || req.user?.claims?.sub;
        if (!userId) {
          return res.status(401).json({ error: "User ID is required" });
        }

        // Get period
        const period = await storage.getPayrollPeriod(periodId, companyId);
        if (!period) {
          return res.status(404).json({ error: "Payroll period not found" });
        }

        // Check if period is already locked
        if (period.status === "locked") {
          return res.status(400).json({
            error: "Payroll period is locked and cannot be recalculated",
          });
        }

        // Import services
        const { payrollSnapshotBuilder } =
          await import("./services/payroll-snapshot-builder");
        const { payrollRuleEngine } =
          await import("./services/payroll-rule-engine");
        const mongoose = await import("mongoose");
        const AttendanceRecordModel = mongoose.model("AttendanceRecord");

        // Get all active employees for the company
        const activeEmployees = await storage.getEmployees(companyId);
        // const activeEmployees = employees.filter(
        //   (emp) => emp.status === "active",
        // );

        // Calculate payroll for each employee
        const entries = [];
        for (const employee of activeEmployees) {
          try {
            // Build snapshot
            const snapshot = await payrollSnapshotBuilder.buildSnapshot({
              employeeId: employee.id,
              companyId,
              periodStart: new Date(period.periodStart),
              periodEnd: new Date(period.periodEnd),
            });

            // Calculate payroll using rule engine
            const calculation = payrollRuleEngine.calculate({
              snapshot,
              employee: employee as any,
            });

            // Auto-apply configured deductions
            const taxDeduction = Math.max(
              0,
              Number((employee as any).monthlyTaxDeduction ?? 0),
            );
            const employeeLoans = await storage.getEmployeeLoans(
              employee.id,
              companyId,
            );
            const periodEndDate = new Date(period.periodEnd);
            const activeDeductions = employeeLoans.filter((loan: any) => {
              const remaining = Number(
                loan.remainingBalance ?? loan.totalAmount ?? 0,
              );
              const start = new Date(loan.startDate);
              return (
                loan.status === "active" &&
                start <= periodEndDate &&
                remaining > 0
              );
            });
            const loanDeduction = activeDeductions
              .filter((loan: any) => loan.loanType === "loan")
              .reduce(
                (sum: number, loan: any) =>
                  sum + Math.max(0, Number(loan.monthlyDeduction ?? 0)),
                0,
              );
            const advanceDeduction = activeDeductions
              .filter((loan: any) => loan.loanType === "advance")
              .reduce(
                (sum: number, loan: any) =>
                  sum + Math.max(0, Number(loan.monthlyDeduction ?? 0)),
                0,
              );
            const netPay = Math.max(
              0,
              calculation.grossPay -
                (taxDeduction + loanDeduction + advanceDeduction),
            );

            // Hash snapshot for immutability
            const snapshotStr = JSON.stringify(
              snapshot,
              Object.keys(snapshot).sort(),
            );
            const snapshotHash = crypto
              .createHash("sha256")
              .update(snapshotStr)
              .digest("hex");

            // Create or update payroll entry
            const existingEntry = await storage.getPayrollEntryByEmployee(
              periodId,
              employee.id,
              companyId,
            );

            if (existingEntry) {
              // Update existing entry (only if not approved)
              if (
                existingEntry.status === "approved" ||
                existingEntry.status === "paid"
              ) {
                console.warn(
                  `Skipping recalculation for employee ${employee.id} - entry already approved`,
                );
                continue;
              }

              await storage.updatePayrollEntry(existingEntry.id, companyId, {
                snapshotHash,
                snapshotData: snapshot,
                baseSalary: calculation.baseSalary,
                regularPay: calculation.regularPay,
                overtimePay: calculation.overtimePay,
                medicalAllowance: calculation.medicalAllowance,
                transportationAllowance: calculation.transportationAllowance,
                absentDeduction: calculation.absentDeduction,
                grossPay: calculation.grossPay,
                taxDeduction,
                loanDeduction,
                advanceDeduction,
                netPay,
                currency: calculation.currency,
                calculationType: calculation.calculationType,
                appliedRules: calculation.appliedRules,
                calculatedAt: new Date(),
                calculatedBy: userId,
              });
            } else {
              // Create new entry
              await storage.createPayrollEntry({
                payrollPeriodId: periodId,
                companyId,
                employeeId: employee.id,
                snapshotHash,
                snapshotData: snapshot,
                baseSalary: calculation.baseSalary,
                regularPay: calculation.regularPay,
                overtimePay: calculation.overtimePay,
                medicalAllowance: calculation.medicalAllowance,
                transportationAllowance: calculation.transportationAllowance,
                absentDeduction: calculation.absentDeduction,
                grossPay: calculation.grossPay,
                taxDeduction,
                loanDeduction,
                advanceDeduction,
                netPay,
                currency: calculation.currency,
                calculationType: calculation.calculationType,
                appliedRules: calculation.appliedRules,
                status: "draft",
                calculatedAt: new Date(),
                calculatedBy: userId,
              });
            }

            entries.push({ employeeId: employee.id, success: true });
          } catch (error: any) {
            console.error(
              `Error calculating payroll for employee ${employee.id}:`,
              error,
            );
            entries.push({
              employeeId: employee.id,
              success: false,
              error: error.message,
            });
          }
        }

        // Update period status to processing
        await storage.updatePayrollPeriod(periodId, companyId, {
          status: "processing",
        });

        res.json({
          success: true,
          periodId,
          entriesCalculated: entries.filter((e) => e.success).length,
          entriesFailed: entries.filter((e) => !e.success).length,
          entries,
        });
      } catch (error: any) {
        console.error("Error calculating payroll:", error);
        res
          .status(500)
          .json({ error: error.message || "Failed to calculate payroll" });
      }
    },
  );

  // Approve payroll period (locks attendance records)
  app.patch(
    "/api/payroll/periods/:id/approve",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res.status(400).json({ error: "Company ID is required" });
        }

        const periodId = parseInt(req.params.id);
        if (isNaN(periodId)) {
          return res.status(400).json({ error: "Invalid period ID" });
        }

        // Safety check: Verify all entries are calculated (have snapshotData and snapshotHash)
        const entries = await storage.getPayrollEntries(periodId, companyId);
        if (entries.length === 0) {
          return res.status(400).json({
            error:
              "No payroll entries found for this period. Calculate payroll first.",
          });
        }

        const incompleteEntries = entries.filter((entry) => {
          // Check if entry is legacy (skip legacy entries)
          if (entry.isLegacy === true) {
            return false; // Legacy entries are allowed
          }
          // New entries must have snapshotData and snapshotHash
          return (
            !entry.snapshotData ||
            !entry.snapshotHash ||
            entry.snapshotHash === ""
          );
        });

        if (incompleteEntries.length > 0) {
          return res.status(400).json({
            error: `Cannot approve payroll period. ${incompleteEntries.length} entry/entries have incomplete calculations. Please recalculate payroll first.`,
            incompleteEntries: incompleteEntries.map((e) => ({
              id: e.id,
              employeeId: e.employeeId,
            })),
          });
        }

        const userId = req.user?.id || req.user?.claims?.sub;
        if (!userId) {
          return res.status(401).json({ error: "User ID is required" });
        }

        // Get period
        const period = await storage.getPayrollPeriod(periodId, companyId);
        if (!period) {
          return res.status(404).json({ error: "Payroll period not found" });
        }

        // Check if period is already locked
        if (period.status === "locked") {
          return res
            .status(400)
            .json({ error: "Payroll period is locked and cannot be modified" });
        }

        // Import AttendanceRecordModel
        const mongoose = await import("mongoose");
        const AttendanceRecordModel = mongoose.model("AttendanceRecord");

        // Lock attendance records for the period
        const periodStart = new Date(period.periodStart);
        const periodEnd = new Date(period.periodEnd);
        periodEnd.setHours(23, 59, 59, 999); // End of day

        const attendanceUpdateResult = await AttendanceRecordModel.updateMany(
          {
            companyId,
            workDate: {
              $gte: periodStart,
              $lte: periodEnd,
            },
            payrollLocked: { $ne: true }, // Only update if not already locked
          },
          {
            $set: {
              payrollLocked: true,
              updatedAt: new Date(),
            },
          },
        );

        // Approve all entries
        for (const entry of entries) {
          if (entry.status === "draft") {
            await storage.updatePayrollEntry(entry.id, companyId, {
              status: "approved",
              approvedAt: new Date(),
              approvedBy: userId,
            });
          }
        }

        // Update period status to approved
        await storage.updatePayrollPeriod(periodId, companyId, {
          status: "approved",
          approvedAt: new Date(),
          approvedBy: userId,
        });

        res.json({
          success: true,
          periodId,
          entriesApproved: entries.length,
          attendanceRecordsLocked: attendanceUpdateResult.modifiedCount,
        });
      } catch (error: any) {
        console.error("Error approving payroll:", error);
        res
          .status(500)
          .json({ error: error.message || "Failed to approve payroll" });
      }
    },
  );

  app.get(
  "/api/payroll/view/:year/:month",
  isAuthenticated,
  async (req, res) => {
    try {
      const companyId = req.user?.companyId;
      const { year, month } = req.params;

      const startDate = new Date(parseInt(year), parseInt(month) - 1, 1);
      const endDate = new Date(parseInt(year), parseInt(month), 0, 23, 59, 59);

      // 1. Fetch Leaves along with other data
      const [employees, rawLogs, loans, leaves, leaveTypes] = await Promise.all([
        EmployeeModel.find({ companyId, status: "active" }).lean(),
        RawAttendanceLogModel.find({
          companyId,
          punchTimeUTC: { $gte: startDate, $lte: endDate },
        }).lean(),
        EmployeeLoanModel.find({ companyId, status: "active" }).lean(),
        // Assuming LeaveModel exists based on previous context
        EmployeeLeaveModel.find({ 
          companyId, 
          status: "approved",
          startDate: { $lte: endDate },
          endDate: { $gte: startDate }
        }).lean(),
        storage.getLeaveTypes(companyId),
      ]);

      const attendanceMap = new Map();
      rawLogs.forEach((log) => {
        const dateKey = new Date(log.punchTimeUTC).toISOString().split("T")[0];
        const key = `${log.employeeId}_${dateKey}`;
        attendanceMap.set(key, true);
      });

      const workingDays: string[] = [];
      let cursor = new Date(startDate);
      while (cursor <= endDate) {
        if (cursor.getDay() !== 0 && cursor.getDay() !== 6) {
          workingDays.push(cursor.toISOString().split("T")[0]);
        }
        cursor.setDate(cursor.getDate() + 1);
      }

      const payrollReport = employees.map((emp) => {
        // 2. Filter leaves for this specific employee
        const empLeaves = leaves.filter(l => l.employeeId === emp.id);
        
        let presentDays = 0;
        let approvedLeaveDays = 0;
        let leaveExceededDays = 0;
        let totalLeavesFound = 0;

      
        const leaveUsageByType: Record<string, number> = {};

        workingDays.forEach((date) => {
          const dateObj = new Date(date);
          const key = `${emp.id}_${date}`;

          if (attendanceMap.has(key)) {
            presentDays++;
          } else {
            const activeLeave = empLeaves.find(l => {
              const lStart = new Date(l.startDate);
              const lEnd = new Date(l.endDate);
              lStart.setHours(0,0,0,0);
              lEnd.setHours(23,59,59,999);
              return dateObj >= lStart && dateObj <= lEnd;
            });

            if (activeLeave) {
              totalLeavesFound++;
              const tId = String(activeLeave.leaveTypeId);
              const typeDef = leaveTypes.find(t => String(t.id) === tId);
              const monthlyLimit = typeDef ? (typeDef.maxDaysPerYear / 12) : 0;
              
              leaveUsageByType[tId] = (leaveUsageByType[tId] || 0) + 1;

              if (leaveUsageByType[tId] > monthlyLimit) {
                leaveExceededDays++;
              } else {
                approvedLeaveDays++;
              }
            }
          }
        });

        // const absentDays = workingDays.length - presentDays - approvedLeaveDays;

        // 1. FIXED: Absent = Total Working - Present - All Leaves (Paid or Unpaid)
        const absentDays = Math.max(0, workingDays.length - presentDays - totalLeavesFound);

        const basic = Number(emp.basicSalary || 0);
        const medical = Number(emp.medicalAllowance || 0);
        const transport = Number(emp.transportationAllowance || 0);
        const monthlyGross = basic + medical + transport;

        const dailyRate = workingDays.length > 0 ? monthlyGross / workingDays.length : 0;
        const absentDeduction = absentDays * dailyRate;

        const tax = Number(emp.monthlyTaxDeduction || 0);
        const empLoans = loans.filter((l) => l.employeeId === emp.id);
        const loanDeduction = empLoans.reduce((sum, l) => sum + Number(l.monthlyDeduction || 0), 0);

        const leaveExceededDeduction = leaveExceededDays * dailyRate;
        const netPay = monthlyGross - absentDeduction - leaveExceededDeduction - tax - loanDeduction;


        return {
          employeeId: emp.id,
          name: `${emp.firstName} ${emp.lastName}`,
          departmentId: emp.departmentId,
          stats: {
            presentDays,
            absentDays,
            approvedLeaveDays: Number(approvedLeaveDays.toFixed(2)),
            leaveExceededDays: Number(leaveExceededDays.toFixed(2)),
            workingDays: workingDays.length,
          },
          leaves: empLeaves.map(l => ({
            type: l.type,
            startDate: l.startDate,
            endDate: l.endDate,
            status: l.status,
          })),
          financials: {
            monthlyGross: Math.round(monthlyGross),
            absentDeduction: Math.round(absentDeduction),
            taxDeduction: Math.round(tax),
            loanDeduction: Math.round(loanDeduction),
            netPay: Math.round(Math.max(0, netPay)),
            leaveExceededDeduction: Math.round(leaveExceededDeduction),

          },
        };
      });

      res.json({
        month: startDate.toLocaleString("default", { month: "long" }),
        year,
        totalCompanyCost: Math.round(
          payrollReport.reduce((sum, r) => sum + r.financials.netPay, 0),
        ),
        report: payrollReport,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  },
);


  // Lock payroll period (irreversible)
  app.patch(
    "/api/payroll/periods/:id/lock",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res.status(400).json({ error: "Company ID is required" });
        }

        const periodId = parseInt(req.params.id);
        if (isNaN(periodId)) {
          return res.status(400).json({ error: "Invalid period ID" });
        }

        const userId = req.user?.id || req.user?.claims?.sub;
        if (!userId) {
          return res.status(401).json({ error: "User ID is required" });
        }

        // Get period
        const period = await storage.getPayrollPeriod(periodId, companyId);
        if (!period) {
          return res.status(404).json({ error: "Payroll period not found" });
        }

        // Check if period is already locked
        if (period.status === "locked") {
          return res
            .status(400)
            .json({ error: "Payroll period is already locked" });
        }

        // Check if period is approved (should be approved before locking)
        if (period.status !== "approved") {
          return res
            .status(400)
            .json({ error: "Payroll period must be approved before locking" });
        }

        // Lock period (irreversible)
        await storage.updatePayrollPeriod(periodId, companyId, {
          status: "locked",
          lockedAt: new Date(),
          lockedBy: userId,
        });

        res.json({
          success: true,
          periodId,
          message:
            "Payroll period locked successfully. This action is irreversible.",
        });
      } catch (error: any) {
        console.error("Error locking payroll period:", error);
        res
          .status(500)
          .json({ error: error.message || "Failed to lock payroll period" });
      }
    },
  );

  // List payroll entries for a period
  app.get(
    "/api/payroll/periods/:id/entries",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res.status(400).json({ error: "Company ID is required" });
        }

        const periodId = parseInt(req.params.id);
        if (isNaN(periodId)) {
          return res.status(400).json({ error: "Invalid period ID" });
        }

        // Verify period exists
        const period = await storage.getPayrollPeriod(periodId, companyId);
        if (!period) {
          return res.status(404).json({ error: "Payroll period not found" });
        }

        // Get entries
        const entries = await storage.getPayrollEntries(periodId, companyId);

        // Enrich with employee data
        const employees = await storage.getEmployees(companyId);
        const employeeMap = new Map(employees.map((emp) => [emp.id, emp]));

        const enrichedEntries = entries.map((entry) => ({
          ...entry,
          employee: employeeMap.get(entry.employeeId) || null,
        }));

        res.json(enrichedEntries);
      } catch (error: any) {
        console.error("Error fetching payroll entries:", error);
        res
          .status(500)
          .json({ error: error.message || "Failed to fetch payroll entries" });
      }
    },
  );

  // #region agent log
  app.use("/api/payroll/entries", (req, _res, next) => {
    fetch("http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        location: "server/routes.ts:6395",
        message: "payroll entries request",
        data: { method: req.method, path: req.path, hasUser: !!req.user },
        timestamp: Date.now(),
        sessionId: "debug-session",
        runId: "pre-fix",
        hypothesisId: "H1",
      }),
    }).catch(() => {});
    next();
  });
  // #endregion

  // Compute payroll snapshot for a single entry (read-only)
  app.get(
    "/api/payroll/entries/:id/snapshot",
    isAuthenticated,
    async (req: any, res) => {
      try {
        // #region agent log
        fetch(
          "http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              location: "server/routes.ts:6396",
              message: "snapshot request",
              data: { params: req.params, hasUser: !!req.user },
              timestamp: Date.now(),
              sessionId: "debug-session",
              runId: "pre-fix",
              hypothesisId: "H4",
            }),
          },
        ).catch(() => {});
        // #endregion
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res.status(400).json({ error: "Company ID is required" });
        }

        const entryId = parseInt(req.params.id, 10);
        if (isNaN(entryId)) {
          return res.status(400).json({ error: "Invalid payroll entry ID" });
        }

        const entry = await storage.getPayrollEntry(entryId, companyId);
        if (!entry) {
          return res.status(404).json({ error: "Payroll entry not found" });
        }

        const period = await storage.getPayrollPeriod(
          entry.payrollPeriodId,
          companyId,
        );
        if (!period) {
          return res.status(404).json({ error: "Payroll period not found" });
        }

        const { payrollSnapshotBuilder } =
          await import("./services/payroll-snapshot-builder");
        const snapshot = await payrollSnapshotBuilder.buildSnapshot({
          employeeId: entry.employeeId,
          companyId,
          periodStart: new Date(period.periodStart),
          periodEnd: new Date(period.periodEnd),
        });

        // #region agent log
        fetch(
          "http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              location: "server/routes.ts:6418",
              message: "snapshot built",
              data: {
                entryId,
                workHours: snapshot?.workHours,
                overtimeHours: snapshot?.overtimeHours,
                absentDays: snapshot?.absentDays,
              },
              timestamp: Date.now(),
              sessionId: "debug-session",
              runId: "pre-fix",
              hypothesisId: "H4",
            }),
          },
        ).catch(() => {});
        // #endregion
        res.json(snapshot);
      } catch (error: any) {
        console.error("Error building payroll snapshot:", error);
        res
          .status(500)
          .json({ error: error.message || "Failed to build payroll snapshot" });
      }
    },
  );

  // Update payroll entry (manual edit)
  app.patch(
    "/api/payroll/entries/:id",
    isAuthenticated,
    async (req: any, res) => {
      try {
        // #region agent log
        fetch(
          "http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              location: "server/routes.ts:6434",
              message: "edit entry request",
              data: {
                params: req.params,
                bodyKeys: Object.keys(req.body || {}),
                hasUser: !!req.user,
              },
              timestamp: Date.now(),
              sessionId: "debug-session",
              runId: "pre-fix",
              hypothesisId: "H1",
            }),
          },
        ).catch(() => {});
        // #endregion
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res.status(400).json({ error: "Company ID is required" });
        }

        const userId = req.user?.id || req.user?.claims?.sub;
        if (!userId) {
          return res.status(401).json({ error: "User ID is required" });
        }

        const normalizedRole = req.user?.role
          ?.toLowerCase()
          .replace(/[\s-]/g, "_");
        const isSuperAdmin = normalizedRole === "super_admin";
        const userPermissions = await getUserPermissions(userId, storage);
        const canEditPayroll =
          isSuperAdmin ||
          userPermissions.includes(formatPermission("payroll", "edit"));
        if (!canEditPayroll) {
          // #region agent log
          fetch(
            "http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf",
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                location: "server/routes.ts:6450",
                message: "edit entry forbidden",
                data: {
                  isSuperAdmin,
                  permissionsCount: userPermissions.length,
                },
                timestamp: Date.now(),
                sessionId: "debug-session",
                runId: "pre-fix",
                hypothesisId: "H2",
              }),
            },
          ).catch(() => {});
          // #endregion
          return res.status(403).json({
            error:
              "Forbidden: You don't have permission to edit payroll entries",
          });
        }

        const entryId = parseInt(req.params.id, 10);
        if (isNaN(entryId)) {
          return res.status(400).json({ error: "Invalid payroll entry ID" });
        }

        const entry = await storage.getPayrollEntry(entryId, companyId);
        if (!entry) {
          // #region agent log
          fetch(
            "http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf",
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                location: "server/routes.ts:6460",
                message: "edit entry not found",
                data: { entryId, companyId },
                timestamp: Date.now(),
                sessionId: "debug-session",
                runId: "pre-fix",
                hypothesisId: "H3",
              }),
            },
          ).catch(() => {});
          // #endregion
          return res.status(404).json({ error: "Payroll entry not found" });
        }

        if (entry.status === "approved" || entry.status === "paid") {
          return res
            .status(400)
            .json({ error: "Cannot edit approved or paid payroll entries" });
        }

        const toNumber = (value: any, field: string) => {
          if (value === undefined) return undefined;
          const num = Number(value);
          if (!Number.isFinite(num) || num < 0) {
            throw new Error(`${field} must be a non-negative number`);
          }
          return num;
        };

        const grossPay = toNumber(req.body.grossPay, "grossPay");
        const taxDeduction = toNumber(req.body.taxDeduction, "taxDeduction");
        const loanDeduction = toNumber(req.body.loanDeduction, "loanDeduction");
        const advanceDeduction = toNumber(
          req.body.advanceDeduction,
          "advanceDeduction",
        );
        const notes =
          typeof req.body.notes === "string" ? req.body.notes : undefined;

        const nextGrossPay = grossPay ?? entry.grossPay ?? 0;
        const nextTax = taxDeduction ?? entry.taxDeduction ?? 0;
        const nextLoan = loanDeduction ?? entry.loanDeduction ?? 0;
        const nextAdvance = advanceDeduction ?? entry.advanceDeduction ?? 0;
        const nextNetPay = Math.max(
          0,
          nextGrossPay - (nextTax + nextLoan + nextAdvance),
        );

        const updated = await storage.updatePayrollEntry(entry.id, companyId, {
          grossPay: nextGrossPay,
          taxDeduction: nextTax,
          loanDeduction: nextLoan,
          advanceDeduction: nextAdvance,
          netPay: nextNetPay,
          ...(notes !== undefined ? { notes } : {}),
          appliedRules: [
            ...(entry.appliedRules || []),
            `Manual edit by ${userId} on ${new Date().toISOString()}`,
          ],
        });

        res.json(updated);
      } catch (error: any) {
        console.error("Error updating payroll entry:", error);
        res
          .status(500)
          .json({ error: error.message || "Failed to update payroll entry" });
      }
    },
  );

  // Payroll Override Requests
  app.post(
    "/api/payroll/override-requests",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res.status(400).json({ error: "Company ID is required" });
        }

        const userId = req.user?.id || req.user?.claims?.sub;
        if (!userId) {
          return res.status(401).json({ error: "User ID is required" });
        }

        // Check if user is admin
        const normalizedRole = req.user?.role
          ?.toLowerCase()
          .replace(/[\s-]/g, "_");
        if (normalizedRole !== "admin" && normalizedRole !== "super_admin") {
          return res.status(403).json({
            error: "Only admins can request payroll compensation overrides",
          });
        }

        const { payrollEntryId, fromAbsentDays, toLeaveDays, requestReason } =
          req.body;

        if (
          !payrollEntryId ||
          !fromAbsentDays ||
          !toLeaveDays ||
          !requestReason
        ) {
          return res.status(400).json({
            error:
              "payrollEntryId, fromAbsentDays, toLeaveDays, and requestReason are required",
          });
        }

        // Get payroll entry
        const entry = await storage.getPayrollEntry(payrollEntryId, companyId);
        if (!entry) {
          return res.status(404).json({ error: "Payroll entry not found" });
        }

        // Check if entry is approved (cannot request override after approval)
        if (entry.status === "approved" || entry.status === "paid") {
          return res.status(400).json({
            error:
              "Cannot request override for approved or paid payroll entries",
          });
        }

        // Check for existing pending request
        const existingRequests =
          await storage.getPayrollOverrideRequestsByEntry(
            payrollEntryId,
            companyId,
          );
        const pendingRequest = existingRequests.find(
          (r: any) => r.status === "pending",
        );
        if (pendingRequest) {
          return res.status(400).json({
            error:
              "A pending override request already exists for this payroll entry",
          });
        }

        // Create override request
        const overrideRequest = await storage.createPayrollOverrideRequest({
          payrollEntryId,
          companyId,
          employeeId: entry.employeeId,
          fromAbsentDays: parseInt(fromAbsentDays),
          toLeaveDays: parseInt(toLeaveDays),
          requestedBy: userId,
          requestedByRole:
            normalizedRole === "super_admin" ? "super_admin" : "admin",
          requestReason: requestReason.trim(),
          status: "pending",
          metadata: {
            originalSnapshot: entry.snapshotData,
            originalAbsentDays: entry.snapshotData?.absentDays || 0,
            originalLeaveDays: entry.snapshotData?.leaveDays || 0,
          },
        });

        res.status(201).json(overrideRequest);
      } catch (error: any) {
        console.error("Error creating payroll override request:", error);
        res.status(500).json({
          error: error.message || "Failed to create payroll override request",
        });
      }
    },
  );

  app.get(
    "/api/payroll/override-requests",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res.status(400).json({ error: "Company ID is required" });
        }

        const status = req.query.status as string | undefined;
        const requests = await storage.getPayrollOverrideRequests(
          companyId,
          status,
        );
        res.json(requests);
      } catch (error: any) {
        console.error("Error fetching payroll override requests:", error);
        res.status(500).json({
          error: error.message || "Failed to fetch payroll override requests",
        });
      }
    },
  );

  app.get(
    "/api/payroll/override-requests/entry/:entryId",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res.status(400).json({ error: "Company ID is required" });
        }

        const entryId = parseInt(req.params.entryId);
        if (isNaN(entryId)) {
          return res.status(400).json({ error: "Invalid entry ID" });
        }

        const requests = await storage.getPayrollOverrideRequestsByEntry(
          entryId,
          companyId,
        );
        res.json(requests);
      } catch (error: any) {
        console.error("Error fetching payroll override requests:", error);
        res.status(500).json({
          error: error.message || "Failed to fetch payroll override requests",
        });
      }
    },
  );

  app.post(
    "/api/payroll/override-requests/:id/approve",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res.status(400).json({ error: "Company ID is required" });
        }

        const userId = req.user?.id || req.user?.claims?.sub;
        if (!userId) {
          return res.status(401).json({ error: "User ID is required" });
        }

        // Only super_admin can approve
        const normalizedRole = req.user?.role
          ?.toLowerCase()
          .replace(/[\s-]/g, "_");
        if (normalizedRole !== "super_admin") {
          return res.status(403).json({
            error: "Only super_admin can approve payroll override requests",
          });
        }

        const id = parseInt(req.params.id);
        if (isNaN(id)) {
          return res.status(400).json({ error: "Invalid request ID" });
        }

        const { approvalReason } = req.body;
        if (
          !approvalReason ||
          typeof approvalReason !== "string" ||
          approvalReason.trim().length === 0
        ) {
          return res.status(400).json({ error: "approvalReason is required" });
        }

        // Get override request
        const request = await storage.getPayrollOverrideRequest(id, companyId);
        if (!request) {
          return res.status(404).json({ error: "Override request not found" });
        }

        if (request.status !== "pending") {
          return res
            .status(400)
            .json({ error: `Override request is already ${request.status}` });
        }

        // Get payroll entry
        const entry = await storage.getPayrollEntry(
          request.payrollEntryId,
          companyId,
        );
        if (!entry) {
          return res.status(404).json({ error: "Payroll entry not found" });
        }

        // Check if entry is approved (cannot override after approval)
        if (entry.status === "approved" || entry.status === "paid") {
          return res.status(400).json({
            error:
              "Cannot approve override for approved or paid payroll entries",
          });
        }

        // Import services for recalculation
        const { payrollSnapshotBuilder } =
          await import("./services/payroll-snapshot-builder");
        const { payrollRuleEngine } =
          await import("./services/payroll-rule-engine");

        // Get employee
        const employee = await storage.getEmployee(entry.employeeId, companyId);
        if (!employee) {
          return res.status(404).json({ error: "Employee not found" });
        }

        // Get period
        const period = await storage.getPayrollPeriod(
          entry.payrollPeriodId,
          companyId,
        );
        if (!period) {
          return res.status(404).json({ error: "Payroll period not found" });
        }

        // Rebuild snapshot with updated absent/leave days
        const originalSnapshot = entry.snapshotData || {};
        const updatedSnapshot = {
          ...originalSnapshot,
          absentDays: Math.max(
            0,
            (originalSnapshot.absentDays || 0) - request.fromAbsentDays,
          ),
          leaveDays: (originalSnapshot.leaveDays || 0) + request.toLeaveDays,
        };

        // Recalculate payroll with updated snapshot
        const calculation = payrollRuleEngine.calculate({
          snapshot: updatedSnapshot as any,
          employee: employee as any,
        });

        // Hash updated snapshot
        const snapshotStr = JSON.stringify(
          updatedSnapshot,
          Object.keys(updatedSnapshot).sort(),
        );
        const snapshotHash = crypto
          .createHash("sha256")
          .update(snapshotStr)
          .digest("hex");

        // Update payroll entry (only if not approved)
        await storage.updatePayrollEntry(entry.id, companyId, {
          snapshotData: updatedSnapshot,
          snapshotHash,
          absentDeduction: calculation.absentDeduction,
          grossPay: calculation.grossPay,
          netPay:
            calculation.grossPay -
            (entry.taxDeduction ?? 0) -
            (entry.loanDeduction ?? 0) -
            (entry.advanceDeduction ?? 0),
          appliedRules: [
            ...(calculation.appliedRules || []),
            `Override approved: ${request.fromAbsentDays} absent days converted to ${request.toLeaveDays} leave days`,
          ],
        });

        // Update override request status
        const updatedRequest = await storage.updatePayrollOverrideRequest(
          id,
          companyId,
          {
            status: "approved",
            approvedBy: userId,
            approvedByRole: "super_admin",
            approvalReason: approvalReason.trim(),
            approvedAt: new Date(),
          },
        );

        res.json({
          success: true,
          request: updatedRequest,
          message: "Payroll override approved. Payroll entry recalculated.",
        });
      } catch (error: any) {
        console.error("Error approving payroll override request:", error);
        res.status(500).json({
          error: error.message || "Failed to approve payroll override request",
        });
      }
    },
  );

  app.post(
    "/api/payroll/override-requests/:id/reject",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res.status(400).json({ error: "Company ID is required" });
        }

        const userId = req.user?.id || req.user?.claims?.sub;
        if (!userId) {
          return res.status(401).json({ error: "User ID is required" });
        }

        // Only super_admin can reject
        const normalizedRole = req.user?.role
          ?.toLowerCase()
          .replace(/[\s-]/g, "_");
        if (normalizedRole !== "super_admin") {
          return res.status(403).json({
            error: "Only super_admin can reject payroll override requests",
          });
        }

        const id = parseInt(req.params.id);
        if (isNaN(id)) {
          return res.status(400).json({ error: "Invalid request ID" });
        }

        const { approvalReason } = req.body;
        if (
          !approvalReason ||
          typeof approvalReason !== "string" ||
          approvalReason.trim().length === 0
        ) {
          return res.status(400).json({ error: "approvalReason is required" });
        }

        // Get override request
        const request = await storage.getPayrollOverrideRequest(id, companyId);
        if (!request) {
          return res.status(404).json({ error: "Override request not found" });
        }

        if (request.status !== "pending") {
          return res
            .status(400)
            .json({ error: `Override request is already ${request.status}` });
        }

        // Update override request status
        const updatedRequest = await storage.updatePayrollOverrideRequest(
          id,
          companyId,
          {
            status: "rejected",
            approvedBy: userId,
            approvedByRole: "super_admin",
            approvalReason: approvalReason.trim(),
            approvedAt: new Date(),
          },
        );

        res.json({
          success: true,
          request: updatedRequest,
          message: "Payroll override request rejected.",
        });
      } catch (error: any) {
        console.error("Error rejecting payroll override request:", error);
        res.status(500).json({
          error: error.message || "Failed to reject payroll override request",
        });
      }
    },
  );

  // Migration endpoint: Mark existing payroll records as legacy
  app.post(
    "/api/payroll/migrate/mark-legacy",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res.status(400).json({ error: "Company ID is required" });
        }

        // Only super_admin can run migration
        const normalizedRole = req.user?.role
          ?.toLowerCase()
          .replace(/[\s-]/g, "_");
        if (normalizedRole !== "super_admin") {
          return res
            .status(403)
            .json({ error: "Only super_admin can run payroll migration" });
        }

        const result = await storage.markPayrollRecordsAsLegacy(companyId);

        res.json({
          success: true,
          message: "Payroll records marked as legacy successfully",
          ...result,
        });
      } catch (error: any) {
        console.error("Error marking payroll records as legacy:", error);
        res.status(500).json({
          error: error.message || "Failed to mark payroll records as legacy",
        });
      }
    },
  );

  // Employee Loans and Advances routes
  app.get("/api/employee-loans", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      const { employeeId, loanType } = req.query;

      const loans = await storage.getEmployeeLoans(
        employeeId ? parseInt(employeeId as string, 10) : undefined,
        companyId,
        loanType as "loan" | "advance" | undefined,
      );
      res.json(loans);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/employee-loans/:id", isAuthenticated, async (req: any, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      const companyId = req.user?.companyId;

      const loan = await storage.getEmployeeLoan(id, companyId);
      if (!loan) {
        return res
          .status(404)
          .json({ error: "Loan not found or does not belong to your company" });
      }
      res.json(loan);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/employee-loans", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      if (!companyId) {
        return res
          .status(400)
          .json({ error: "User must be associated with a company" });
      }

      const validated = insertEmployeeLoanSchema.parse(req.body);

      // Verify employee belongs to company
      const employee = await storage.getEmployee(
        validated.employeeId,
        companyId,
      );
      if (!employee) {
        return res.status(404).json({
          error: "Employee not found or does not belong to your company",
        });
      }

      const loan = await storage.createEmployeeLoan({
        ...validated,
        companyId,
        remainingBalance:
          validated.remainingBalance !== undefined
            ? validated.remainingBalance
            : validated.totalAmount,
      });
      res.json(loan);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.patch(
    "/api/employee-loans/:id",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const id = parseInt(req.params.id, 10);
        const companyId = req.user?.companyId;

        // Verify loan belongs to company
        const existingLoan = await storage.getEmployeeLoan(id, companyId);
        if (!existingLoan) {
          return res.status(404).json({
            error: "Loan not found or does not belong to your company",
          });
        }

        const validated = insertEmployeeLoanSchema.partial().parse(req.body);
        // Ensure companyId is not changed during update (preserve existing)
        const updateData: any = { ...validated };
        if (
          updateData.companyId === null ||
          updateData.companyId === undefined
        ) {
          delete updateData.companyId;
        }
        // Never allow companyId to be changed
        delete updateData.companyId;
        const loan = await storage.updateEmployeeLoan(id, updateData);

        // If remaining balance reached 0, it's automatically marked as completed
        res.json(loan);
      } catch (error: any) {
        res.status(400).json({ error: error.message });
      }
    },
  );

  app.delete(
    "/api/employee-loans/:id",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const id = parseInt(req.params.id, 10);
        const companyId = req.user?.companyId;

        // Verify loan belongs to company
        const existingLoan = await storage.getEmployeeLoan(id, companyId);
        if (!existingLoan) {
          return res.status(404).json({
            error: "Loan not found or does not belong to your company",
          });
        }

        await storage.deleteEmployeeLoan(id);
        res.json({ success: true });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Onboarding Routes - Setup wizard for new Super Admins

  // GET /api/onboarding/status - check setup state
  app.get("/api/onboarding/status", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      if (!companyId)
        return res
          .status(400)
          .json({ error: "No company associated with user" });

      const company = await companyService.findById(companyId);
      if (!company) return res.status(404).json({ error: "Company not found" });

      const settings = await storage.getCompanySettings(companyId);
      const leaveTypes = await storage.getLeaveTypes(companyId);

      res.json({
        setupCompleted: company.setupCompleted ?? false,
        setupStep: company.setupStep ?? 0,
        hasSettings: !!settings,
        hasLeaveTypes: leaveTypes.length > 0,
        company: {
          name: company.name,
          setupCompleted: company.setupCompleted,
          setupStep: company.setupStep,
        },
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // PUT /api/onboarding/step - save progress for a given step
  app.put(
    "/api/onboarding/step/:stepNum",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId)
          return res
            .status(400)
            .json({ error: "No company associated with user" });

        const stepNum = parseInt(req.params.stepNum, 10);
        if (isNaN(stepNum) || stepNum < 0 || stepNum > 6) {
          return res.status(400).json({ error: "Invalid step number (0-6)" });
        }

        const body = req.body || {};

        // Save step-specific data
        switch (stepNum) {
          case 0: // Company Profile
          case 2: // Attendance Policy
          case 4: // Work Rules
          case 6: // Security
            // Persist any settings provided in body
            if (Object.keys(body).length > 0) {
              await storage.upsertCompanySettings(body, companyId, {
                userId: req.user.id,
                allowTimezoneUpdate: true,
              });
            }
            break;

          case 3: // Leave Policy - create/update leave types
            if (Array.isArray(body.leaveTypes)) {
              for (const lt of body.leaveTypes) {
                if (lt.id) {
                  await storage.updateLeaveType(lt.id, companyId, lt);
                } else {
                  await storage.createLeaveType({ companyId, ...lt });
                }
              }
            }
            break;

          case 5: // Holidays - create company holidays
            if (Array.isArray(body.holidays)) {
              for (const h of body.holidays) {
                if (h.date && h.name) {
                  const holidayDate = new Date(h.date);
                  await storage.createCompanyHoliday({
                    companyId,
                    name: h.name,
                    date: holidayDate,
                    isRecurring: h.isRecurring ?? false,
                  });
                }
              }
            }
            break;

          default:
            break;
        }

        // Advance the setup step if this step is higher than current
        const company = await companyService.findById(companyId);
        const currentStep = company?.setupStep ?? 0;
        if (stepNum >= currentStep) {
          await companyService.update(companyId, {
            setupStep: stepNum + 1,
          } as any);
        }

        res.json({ success: true, step: stepNum, nextStep: stepNum + 1 });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // POST /api/onboarding/complete - finalize onboarding
  app.post(
    "/api/onboarding/complete",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId)
          return res
            .status(400)
            .json({ error: "No company associated with user" });

        // Initialize default leave types if none configured
        await storage.initializeDefaultLeaveTypes(companyId);

        // Mark company setup as complete
        const company = await companyService.update(companyId, {
          setupCompleted: true,
          setupStep: 7,
        } as any);
        if (!company)
          return res.status(404).json({ error: "Company not found" });

        res.json({ success: true, redirect: "/dashboard" });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // GET /api/onboarding/holiday-presets - regional holiday presets by country
  app.get(
    "/api/onboarding/holiday-presets",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const country = ((req.query.country as string) || "PK").toUpperCase();
        const year = parseInt(
          (req.query.year as string) || String(new Date().getFullYear()),
          10,
        );

        // Static holiday presets per country
        const presets: Record<
          string,
          Array<{ name: string; month: number; day: number }>
        > = {
          PK: [
            // Pakistan
            { name: "Kashmir Day", month: 2, day: 5 },
            { name: "Pakistan Day", month: 3, day: 23 },
            { name: "Labour Day", month: 5, day: 1 },
            { name: "Independence Day", month: 8, day: 14 },
            { name: "Iqbal Day", month: 11, day: 9 },
            { name: "Quaid-e-Azam Day", month: 12, day: 25 },
          ],
          US: [
            // United States
            { name: "New Year's Day", month: 1, day: 1 },
            { name: "Independence Day", month: 7, day: 4 },
            { name: "Veterans Day", month: 11, day: 11 },
            { name: "Christmas Day", month: 12, day: 25 },
          ],
          AE: [
            // UAE
            { name: "New Year's Day", month: 1, day: 1 },
            { name: "Commemoration Day", month: 11, day: 30 },
            { name: "National Day", month: 12, day: 2 },
            { name: "National Day Holiday", month: 12, day: 3 },
          ],
          GB: [
            // UK
            { name: "New Year's Day", month: 1, day: 1 },
            { name: "Christmas Day", month: 12, day: 25 },
            { name: "Boxing Day", month: 12, day: 26 },
          ],
          IN: [
            // India
            { name: "Republic Day", month: 1, day: 26 },
            { name: "Independence Day", month: 8, day: 15 },
            { name: "Gandhi Jayanti", month: 10, day: 2 },
          ],
          SA: [
            // Saudi Arabia
            { name: "National Day", month: 9, day: 23 },
            { name: "Founding Day", month: 2, day: 22 },
          ],
        };

        const countryHolidays = presets[country] || [];
        const result = countryHolidays.map((h) => ({
          name: h.name,
          date: `${year}-${String(h.month).padStart(2, "0")}-${String(h.day).padStart(2, "0")}`,
        }));

        res.json({ country, year, holidays: result });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Leave Types CRUD (used during onboarding and settings)
  app.get("/api/leave-types", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      if (!companyId)
        return res.status(400).json({ error: "No company associated" });
      const types = await storage.getLeaveTypes(companyId);
      res.json(types);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/leave-types", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      if (!companyId)
        return res.status(400).json({ error: "No company associated" });
      const {
        name,
        maxDaysPerYear,
        isPaid,
        isAccrued,
        accrualPerMonth,
        carryForwardPercent,
        requiresApproval,
      } = req.body;
      if (!name)
        return res.status(400).json({ error: "Leave type name is required" });
      const leaveType = await storage.createLeaveType({
        companyId,
        name,
        maxDaysPerYear,
        isPaid,
        isAccrued,
        accrualPerMonth,
        carryForwardPercent,
        requiresApproval,
      });
      res.status(201).json(leaveType);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.patch("/api/leave-types/:id", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      if (!companyId)
        return res.status(400).json({ error: "No company associated" });
      const id = parseInt(req.params.id, 10);
      const updated = await storage.updateLeaveType(id, companyId, req.body);
      res.json(updated);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.delete("/api/leave-types/:id", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      if (!companyId)
        return res.status(400).json({ error: "No company associated" });
      const id = parseInt(req.params.id, 10);
      await storage.deleteLeaveType(id, companyId);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Company settings routes
  app.get("/api/settings/company", isAuthenticated, async (req: any, res) => {
    try {
      // Get companyId from session first, then fallback to database
      let companyId = req.user.companyId;

      if (!companyId) {
        const userId = req.user.claims.sub;
        const currentUser = await storage.getUser(userId);
        companyId = currentUser?.companyId || undefined;
      }

      if (!companyId) {
        return res
          .status(403)
          .json({ error: "User not associated with a company" });
      }

      const settings = await storage.getCompanySettings(companyId);
      if (!settings) {
        // If settings don't exist, try to get company name from companies table
        const { companyService } =
          await import("./modules/companies/service.js");
        const company = await companyService.findById(companyId);
        if (company) {
          // Return a default settings object with company name
          return res.json({
            companyName: company.name,
            defaultCurrency: "PKR",
            dashboardComparisonPeriod: "yesterday",
          });
        }
        return res.status(404).json({ error: "Settings not found" });
      }
      res.json(settings);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.put("/api/settings/company", isAuthenticated, async (req: any, res) => {
    try {
      // Get companyId from session first, then fallback to database
      let companyId = req.user.companyId;
      const userId = req.user.claims.sub;
      const currentUser = await storage.getUser(userId);

      if (!companyId) {
        companyId = currentUser?.companyId || undefined;
      }

      if (!companyId) {
        return res
          .status(403)
          .json({ error: "User not associated with a company" });
      }

      // Check if user is trying to update timezone
      let allowTimezoneUpdate = false;
      if (req.body.timezone !== undefined) {
        // Only Super Admin or Company Admin can update timezone
        if (!currentUser) {
          return res.status(403).json({ error: "Forbidden: User not found" });
        }

        allowTimezoneUpdate = await canUpdateTimezone(userId, companyId);

        if (!allowTimezoneUpdate) {
          return res.status(403).json({
            error:
              "Forbidden: Only Super Admin or Company Admin can update company timezone",
          });
        }

        // Validate timezone format
        try {
          Intl.DateTimeFormat(undefined, { timeZone: req.body.timezone });
        } catch (e) {
          return res.status(400).json({
            error:
              "Invalid timezone format. Must be a valid IANA timezone identifier (e.g., 'America/New_York', 'Asia/Karachi', 'UTC')",
          });
        }
      }

      // Get existing settings to preserve timezone if user is not authorized
      const existingSettings = await storage.getCompanySettings(companyId);
      const updateData = { ...req.body };

      // Coerce Drizzle numeric fields from number→string (DB returns numbers, Zod schema expects strings)
      for (const numericField of ["minHoursForHalfDay", "minHoursForPresent"]) {
        if (
          updateData[numericField] != null &&
          typeof updateData[numericField] !== "string"
        ) {
          updateData[numericField] = String(updateData[numericField]);
        }
      }

      // If user is not authorized to update timezone, remove it from update
      if (req.body.timezone !== undefined && !allowTimezoneUpdate) {
        // Remove timezone from update data, keep existing timezone
        delete updateData.timezone;
        if (existingSettings?.timezone) {
          updateData.timezone = existingSettings.timezone;
        }
      }

      // Check if user is trying to update policy fields (working days, default shift)
      const isUpdatingPolicy =
        req.body.workingDays !== undefined ||
        req.body.defaultShiftStartTime !== undefined ||
        req.body.defaultShiftEndTime !== undefined;

      if (isUpdatingPolicy) {
        // Only Super Admin can update policy fields
        if (!currentUser) {
          return res.status(403).json({ error: "Forbidden: User not found" });
        }

        const role = currentUser.role || "";
        const normalizedRole = role.toLowerCase().replace(/[\s-]/g, "_");
        const isSuperAdmin =
          normalizedRole === "super_admin" ||
          role.toLowerCase() === "super admin" ||
          role.toLowerCase() === "super-admin" ||
          /super.*admin/i.test(role);

        if (!isSuperAdmin) {
          return res.status(403).json({
            error: "Forbidden: Only Super Admin can update working days policy",
          });
        }

        // Validate working days - at least one day must be selected
        if (req.body.workingDays) {
          const workingDays = req.body.workingDays;
          const days = [
            "monday",
            "tuesday",
            "wednesday",
            "thursday",
            "friday",
            "saturday",
            "sunday",
          ];
          const hasWorkingDay = days.some((day) => workingDays[day] === true);
          if (!hasWorkingDay) {
            return res
              .status(400)
              .json({ error: "At least one working day must be selected" });
          }
        }

        // Validate default shift times
        if (req.body.defaultShiftStartTime) {
          const timeRegex = /^([0-1][0-9]|2[0-3]):[0-5][0-9]$/;
          if (!timeRegex.test(req.body.defaultShiftStartTime)) {
            return res.status(400).json({
              error: "Invalid defaultShiftStartTime format. Use HH:MM format",
            });
          }
        }

        if (req.body.defaultShiftEndTime) {
          const timeRegex = /^([0-1][0-9]|2[0-3]):[0-5][0-9]$/;
          if (!timeRegex.test(req.body.defaultShiftEndTime)) {
            return res.status(400).json({
              error: "Invalid defaultShiftEndTime format. Use HH:MM format",
            });
          }
        }

        // Validate shift times don't conflict (unless crossing midnight)
        if (req.body.defaultShiftStartTime && req.body.defaultShiftEndTime) {
          const [startHour, startMin] = req.body.defaultShiftStartTime
            .split(":")
            .map(Number);
          const [endHour, endMin] = req.body.defaultShiftEndTime
            .split(":")
            .map(Number);
          const startMinutes = startHour * 60 + startMin;
          const endMinutes = endHour * 60 + endMin;

          // Allow same time (edge case) or end after start, or crossing midnight
          if (endMinutes <= startMinutes && endMinutes !== startMinutes) {
            // This is valid (crosses midnight), but we'll allow it
          }
        }
      }

      const validated = insertCompanySettingsSchema.parse(updateData);
      // Pass userId and timezone update permission to storage for audit logging
      const settings = await storage.upsertCompanySettings(
        validated,
        companyId,
        {
          userId: userId,
          allowTimezoneUpdate: allowTimezoneUpdate || undefined,
        },
      );

      // Invalidate policy cache if policy fields were updated
      if (isUpdatingPolicy) {
        const { policyResolverService } =
          await import("./services/policy-resolver-service");
        policyResolverService.invalidateCache(companyId);
      }

      // Update ZKTeco service configuration if device settings are provided
      if (
        settings.zktecoDeviceIp ||
        settings.zktecoDevicePort ||
        settings.zktecoDeviceType
      ) {
        zktecoService.updateDeviceConfig(
          settings.zktecoDeviceIp || undefined,
          settings.zktecoDevicePort || undefined,
          settings.zktecoDeviceType || undefined,
        );
      }

      res.json(settings);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // WhatsApp integration routes
  app.get(
    "/api/integrations/whatsapp",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(400)
            .json({ error: "User must be associated with a company" });
        }

        const config = await storage.getWhatsAppIntegration(companyId);
        const response = {
          enabled: config?.enabled ?? false,
          provider: config?.provider ?? "meta",
          phoneNumberMasked: maskValue(config?.phoneNumber || null),
          businessAccountIdMasked: maskValue(config?.businessAccountId || null),
          groupJidMasked: maskGroupJid(config?.groupJid || null),
          notifyClockIn: config?.notifyClockIn ?? true,
          notifyClockOut: config?.notifyClockOut ?? true,
          notifyMissed: config?.notifyMissed ?? true,
          notifyManualOverride: config?.notifyManualOverride ?? true,
          templateApproved: config?.templateApproved ?? false,
          templateStatus: config?.templateStatus ?? "pending",
          rateLimitPerMinute: config?.rateLimitPerMinute ?? 30,
          accessTokenConfigured: Boolean(config?.accessToken),
          lastWebhookEvent: config?.lastWebhookEvent ?? null,
        };

        res.json(response);
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  app.post(
    "/api/integrations/whatsapp",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(400)
            .json({ error: "User must be associated with a company" });
        }

        const clientIp = extractClientIP(req);
        const rateKey = `whatsapp:create:${companyId}:${clientIp}`;
        if (isRateLimited(rateKey, 30, 60_000)) {
          return res.status(429).json({ error: "Too many requests" });
        }

        const parsed = whatsappIntegrationInputSchema.parse(req.body || {});
        const cleaned: any = {
          enabled: parsed.enabled,
          provider: parsed.provider,
          notifyClockIn: parsed.notifyClockIn,
          notifyClockOut: parsed.notifyClockOut,
          notifyMissed: parsed.notifyMissed,
          notifyManualOverride: parsed.notifyManualOverride,
          templateApproved: parsed.templateApproved,
          templateStatus: parsed.templateStatus,
          rateLimitPerMinute: parsed.rateLimitPerMinute,
        };
        if (parsed.phoneNumber) cleaned.phoneNumber = parsed.phoneNumber;
        if (parsed.businessAccountId)
          cleaned.businessAccountId = parsed.businessAccountId;
        if (parsed.groupJid) cleaned.groupJid = parsed.groupJid;
        if (parsed.accessToken) cleaned.accessToken = parsed.accessToken;

        const updated = await storage.upsertWhatsAppIntegration(
          cleaned,
          companyId,
        );
        res.json({
          enabled: updated.enabled ?? false,
          provider: updated.provider ?? "meta",
          phoneNumberMasked: maskValue(updated.phoneNumber || null),
          businessAccountIdMasked: maskValue(updated.businessAccountId || null),
          groupJidMasked: maskGroupJid(updated.groupJid || null),
          notifyClockIn: updated.notifyClockIn ?? true,
          notifyClockOut: updated.notifyClockOut ?? true,
          notifyMissed: updated.notifyMissed ?? true,
          notifyManualOverride: updated.notifyManualOverride ?? true,
          templateApproved: updated.templateApproved ?? false,
          templateStatus: updated.templateStatus ?? "pending",
          rateLimitPerMinute: updated.rateLimitPerMinute ?? 30,
          accessTokenConfigured: Boolean(updated.accessToken),
        });
      } catch (error: any) {
        res.status(400).json({ error: error.message });
      }
    },
  );

  app.put(
    "/api/integrations/whatsapp",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(400)
            .json({ error: "User must be associated with a company" });
        }

        const clientIp = extractClientIP(req);
        const rateKey = `whatsapp:update:${companyId}:${clientIp}`;
        if (isRateLimited(rateKey, 30, 60_000)) {
          return res.status(429).json({ error: "Too many requests" });
        }

        const parsed = whatsappIntegrationInputSchema.parse(req.body || {});
        const cleaned: any = {
          enabled: parsed.enabled,
          provider: parsed.provider,
          notifyClockIn: parsed.notifyClockIn,
          notifyClockOut: parsed.notifyClockOut,
          notifyMissed: parsed.notifyMissed,
          notifyManualOverride: parsed.notifyManualOverride,
          templateApproved: parsed.templateApproved,
          templateStatus: parsed.templateStatus,
          rateLimitPerMinute: parsed.rateLimitPerMinute,
        };
        if (parsed.phoneNumber) cleaned.phoneNumber = parsed.phoneNumber;
        if (parsed.businessAccountId)
          cleaned.businessAccountId = parsed.businessAccountId;
        if (parsed.groupJid) cleaned.groupJid = parsed.groupJid;
        if (parsed.accessToken) cleaned.accessToken = parsed.accessToken;

        const updated = await storage.upsertWhatsAppIntegration(
          cleaned,
          companyId,
        );
        res.json({
          enabled: updated.enabled ?? false,
          provider: updated.provider ?? "meta",
          phoneNumberMasked: maskValue(updated.phoneNumber || null),
          businessAccountIdMasked: maskValue(updated.businessAccountId || null),
          groupJidMasked: maskGroupJid(updated.groupJid || null),
          notifyClockIn: updated.notifyClockIn ?? true,
          notifyClockOut: updated.notifyClockOut ?? true,
          notifyMissed: updated.notifyMissed ?? true,
          notifyManualOverride: updated.notifyManualOverride ?? true,
          templateApproved: updated.templateApproved ?? false,
          templateStatus: updated.templateStatus ?? "pending",
          rateLimitPerMinute: updated.rateLimitPerMinute ?? 30,
          accessTokenConfigured: Boolean(updated.accessToken),
        });
      } catch (error: any) {
        res.status(400).json({ error: error.message });
      }
    },
  );

  app.delete(
    "/api/integrations/whatsapp",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(400)
            .json({ error: "User must be associated with a company" });
        }

        const clientIp = extractClientIP(req);
        const rateKey = `whatsapp:delete:${companyId}:${clientIp}`;
        if (isRateLimited(rateKey, 10, 60_000)) {
          return res.status(429).json({ error: "Too many requests" });
        }

        const result = await storage.deleteWhatsAppIntegration(companyId);
        res.json({ success: true, deleted: result.deleted });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // WhatsApp test connection endpoint
  app.post(
    "/api/integrations/whatsapp/test",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(400)
            .json({ error: "User must be associated with a company" });
        }

        const clientIp = extractClientIP(req);
        const rateKey = `whatsapp:test:${companyId}:${clientIp}`;
        if (isRateLimited(rateKey, 5, 60_000)) {
          return res
            .status(429)
            .json({ error: "Too many test requests. Try again later." });
        }

        const { testWhatsAppConnection } =
          await import("./services/integrations/whatsapp.service");
        const overrideConfig = req.body || {};
        const result = await testWhatsAppConnection(companyId, {
          accessToken: overrideConfig.accessToken,
          phoneNumber: overrideConfig.phoneNumber,
          businessAccountId: overrideConfig.businessAccountId,
          groupJid: overrideConfig.groupJid,
        });

        res.json(result);
      } catch (error: any) {
        res.status(500).json({
          success: false,
          message: "Test failed",
          error: error.message,
        });
      }
    },
  );

  // WhatsApp message logs endpoint with pagination
  app.get(
    "/api/integrations/whatsapp/logs",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(400)
            .json({ error: "User must be associated with a company" });
        }

        const page = parseInt(String(req.query.page || "1"), 10);
        const limit = parseInt(String(req.query.limit || "20"), 10);
        const status = req.query.status as string | undefined;
        const eventType = req.query.eventType as string | undefined;
        const startDateStr = req.query.startDate as string | undefined;
        const endDateStr = req.query.endDate as string | undefined;

        const params: any = { page, limit };
        if (status) params.status = status;
        if (eventType) params.eventType = eventType;
        if (startDateStr) params.startDate = new Date(startDateStr);
        if (endDateStr) params.endDate = new Date(endDateStr);

        const result = await storage.listWhatsAppMessageLogs(companyId, params);
        res.json(result);
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // WhatsApp message stats endpoint
  app.get(
    "/api/integrations/whatsapp/stats",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(400)
            .json({ error: "User must be associated with a company" });
        }

        const stats = await storage.getWhatsAppMessageStats(companyId);
        res.json(stats);
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // WhatsApp webhook verification (GET for Meta verification)
  app.get("/api/integrations/whatsapp/webhook", (req, res) => {
    const mode = req.query["hub.mode"];
    const token = req.query["hub.verify_token"];
    const challenge = req.query["hub.challenge"];

    const verifyToken = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
    if (mode === "subscribe" && token && verifyToken && token === verifyToken) {
      return res.status(200).send(challenge);
    }
    return res.sendStatus(403);
  });

  // WhatsApp webhook receiver (POST for delivery status updates)
  // Phase 7 - Enhanced with IP validation and audit logging
  app.post(
    "/api/integrations/whatsapp/webhook",
    express.raw({ type: "application/json" }),
    async (req, res) => {
      const clientIP = extractClientIP(req) || "unknown";

      try {
        const {
          verifyWebhookSignature,
          validateWebhookIP,
          processWebhookEvent,
          META_WEBHOOK_IP_RANGES,
        } = await import("./services/integrations/whatsapp.service");
        const { whatsappAlertService } =
          await import("./services/monitoring/whatsapp-alert.service");

        // Parse body first to extract phone number for company lookup
        let body = req.body;
        if (Buffer.isBuffer(body)) {
          body = JSON.parse(body.toString());
        }

        // Extract phone number ID to find company
        const entry = body?.entry?.[0];
        const phoneNumberId =
          entry?.changes?.[0]?.value?.metadata?.phone_number_id;

        // Find company by phone number ID
        let companyId: string | null = null;
        if (phoneNumberId) {
          const integration =
            await storage.findWhatsAppIntegrationByPhoneNumber(phoneNumberId);
          companyId = integration?.companyId || null;
        }

        // IP Validation (Phase 7 - Security Hardening)
        const ipAllowlistEnabled =
          process.env.WHATSAPP_META_IP_ALLOWLIST === "true";
        if (ipAllowlistEnabled) {
          // Use Meta's known IP ranges or company-specific allowlist
          let allowedIps = META_WEBHOOK_IP_RANGES;
          if (companyId) {
            const integration = await storage.getWhatsAppIntegration(companyId);
            if (integration?.webhookAllowedIps?.length) {
              allowedIps = integration.webhookAllowedIps;
            }
          }

          if (!validateWebhookIP(clientIP, allowedIps)) {
            console.warn(
              `[WhatsApp Webhook] Blocked request from unauthorized IP: ${clientIP}`,
            );

            // Log the blocked attempt
            if (companyId) {
              await storage.createIntegrationAuditLog({
                companyId,
                action: "webhook_ip_blocked",
                performedBy: "system",
                details: { ip: clientIP },
                ipAddress: clientIP,
              });
            }

            return res.sendStatus(403);
          }
        }

        // Verify webhook signature if app secret is configured
        const appSecret = process.env.META_APP_SECRET;
        const signature = req.headers["x-hub-signature-256"] as string;

        if (appSecret && signature) {
          const rawBody =
            typeof req.body === "string"
              ? req.body
              : Buffer.isBuffer(req.body)
                ? req.body.toString()
                : JSON.stringify(req.body);
          const isValid = verifyWebhookSignature(rawBody, signature, appSecret);

          if (!isValid) {
            console.warn(
              "[WhatsApp Webhook] Invalid signature from IP:",
              clientIP,
            );

            // Alert on signature mismatch (potential security issue)
            if (companyId) {
              await whatsappAlertService.triggerAlert({
                type: "webhook_signature_mismatch",
                companyId,
                details: { ip: clientIP },
              });

              await storage.createIntegrationAuditLog({
                companyId,
                action: "webhook_signature_invalid",
                performedBy: "system",
                details: { ip: clientIP },
                ipAddress: clientIP,
              });
            }

            return res.sendStatus(401);
          }
        }

        // Process the webhook event
        if (companyId && phoneNumberId) {
          console.log(
            `[WhatsApp Webhook] Processing event for company ${companyId}, phone: ${phoneNumberId}`,
          );

          try {
            const result = await processWebhookEvent(companyId, body);

            // Record successful webhook
            await whatsappAlertService.recordWebhookSuccess(companyId);

            // Log the webhook event
            await storage.createIntegrationAuditLog({
              companyId,
              action: "webhook_received",
              performedBy: "system",
              details: {
                phoneNumberId,
                processed: result.processed,
                updates: result.updates,
              },
              ipAddress: clientIP,
            });
          } catch (processError: any) {
            // Record webhook failure
            await whatsappAlertService.recordWebhookFailure(
              companyId,
              processError?.message || "Unknown processing error",
              body,
            );
          }
        } else if (phoneNumberId) {
          console.log(
            `[WhatsApp Webhook] Received event for unknown phone: ${phoneNumberId}`,
          );
        }

        res.sendStatus(200);
      } catch (error: any) {
        console.error("[WhatsApp Webhook] Error:", error);
        res.sendStatus(200); // Always respond 200 to prevent Meta from retrying
      }
    },
  );

  // WhatsApp Health Check API (Phase 6 - Enterprise Hardening)
  // Meta API ping cache: store per-company results for 60 seconds to avoid hammering Meta
  const metaApiPingCache = new Map<
    string,
    { result: { reachable: boolean; latencyMs: number }; timestamp: number }
  >();
  const META_PING_CACHE_TTL = 60_000; // 60 seconds

  app.get("/api/health/whatsapp", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      if (!companyId) {
        return res
          .status(400)
          .json({ error: "User must be associated with a company" });
      }

      const { getRateLimiter } =
        await import("./services/infra/whatsapp-rate-limiter");
      const { tokenRotationService } =
        await import("./services/security/token-rotation.service");
      const { whatsappUsageService } =
        await import("./services/billing/whatsapp-usage.service");
      const { getConnectionStatus } = await import("./db");

      // Get rate limiter status
      const rateLimiter = getRateLimiter();
      const rateLimiterStatus = rateLimiter.getStatus();

      // Get token status
      const tokenStatus = await tokenRotationService.getTokenStatus(companyId);

      // Get usage stats
      const usageStats = await whatsappUsageService.getUsageStats(companyId);

      // Get MongoDB status
      const mongoStatus = getConnectionStatus();

      // Get WhatsApp integration config
      const integration = await storage.getWhatsAppIntegration(companyId);

      // Check Meta API (with 60-second per-company cache to avoid hammering Meta)
      let metaApiStatus = { reachable: false, latencyMs: 0 };
      const cached = metaApiPingCache.get(companyId);
      if (cached && Date.now() - cached.timestamp < META_PING_CACHE_TTL) {
        metaApiStatus = cached.result;
      } else if (integration?.accessToken) {
        const start = Date.now();
        try {
          const response = await fetch(
            `https://graph.facebook.com/v24.0/${integration.phoneNumber}`,
            {
              method: "GET",
              headers: { Authorization: `Bearer ${integration.accessToken}` },
            },
          );
          metaApiStatus = {
            reachable: response.ok,
            latencyMs: Date.now() - start,
          };
        } catch {
          metaApiStatus = { reachable: false, latencyMs: Date.now() - start };
        }
        metaApiPingCache.set(companyId, {
          result: metaApiStatus,
          timestamp: Date.now(),
        });
      }

      // Webhook status (kept for reference but not used in overall health for outbound-only mode)
      const lastWebhook = integration?.lastWebhookEvent;

      // Get queue status
      const stats = await storage.getWhatsAppMessageStats(companyId);

      // Overall status based on outbound essentials: Meta API reachable + token valid
      const overallStatus =
        metaApiStatus.reachable && tokenStatus.valid ? "healthy" : "degraded";

      res.json({
        status: overallStatus,
        outboundOnly: true,
        timestamp: new Date().toISOString(),
        redis: {
          type: rateLimiterStatus.type,
          connected: rateLimiterStatus.connected,
          latencyMs: rateLimiterStatus.latencyMs,
        },
        mongodb: {
          connected: mongoStatus.isConnected,
          readyState: mongoStatus.readyState,
        },
        metaApi: metaApiStatus,
        token: {
          valid: tokenStatus.valid,
          expiresAt: tokenStatus.expiresAt,
          daysUntilExpiry: tokenStatus.daysUntilExpiry,
          rotationEnabled: tokenStatus.rotationEnabled,
          lastRotatedAt: tokenStatus.lastRotatedAt,
        },
        webhook: {
          lastReceived: lastWebhook,
          healthy: false, // Not applicable for outbound-only mode
          note: "Webhook is optional for outbound-only notifications",
        },
        queue: {
          pending: stats.queuedCount,
          failedThisMonth: stats.failedThisMonth,
        },
        usage: {
          messagesThisMonth: usageStats.messagesSent,
          monthlyLimit: usageStats.monthlyLimit,
          usagePercent: usageStats.usagePercent,
          daysUntilReset: usageStats.daysUntilReset,
        },
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message, status: "error" });
    }
  });

  // WhatsApp Usage Stats API (Phase 4 - Enterprise Hardening)
  app.get(
    "/api/integrations/whatsapp/usage",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(400)
            .json({ error: "User must be associated with a company" });
        }

        const { whatsappUsageService } =
          await import("./services/billing/whatsapp-usage.service");
        const usageStats = await whatsappUsageService.getUsageStats(companyId);

        res.json(usageStats);
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // WhatsApp Token Status API (Phase 5 - Enterprise Hardening)
  app.get(
    "/api/integrations/whatsapp/token-status",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(400)
            .json({ error: "User must be associated with a company" });
        }

        const { tokenRotationService } =
          await import("./services/security/token-rotation.service");
        const tokenStatus =
          await tokenRotationService.getTokenStatus(companyId);

        res.json(tokenStatus);
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // WhatsApp Token Rotation API (Phase 5 - Enterprise Hardening)
  app.post(
    "/api/integrations/whatsapp/rotate-token",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(400)
            .json({ error: "User must be associated with a company" });
        }

        const { tokenRotationService } =
          await import("./services/security/token-rotation.service");
        const result = await tokenRotationService.rotateToken(companyId);

        // Log the manual rotation
        await storage.createIntegrationAuditLog({
          companyId,
          action: "manual_token_rotation",
          performedBy: req.user?.id || "unknown",
          details: { success: result.success, error: result.error },
          ipAddress: extractClientIP(req),
        });

        res.json(result);
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // WhatsApp Audit Logs API (Phase 6 - Security Hardening)
  app.get(
    "/api/integrations/whatsapp/audit-logs",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(400)
            .json({ error: "User must be associated with a company" });
        }

        const action = req.query.action as string | undefined;
        const limit = parseInt(req.query.limit as string) || 50;
        const offset = parseInt(req.query.offset as string) || 0;

        const logs = await storage.getIntegrationAuditLogs(companyId, {
          action,
          limit,
          offset,
        });

        res.json({ logs, limit, offset });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Policy Endpoints
  app.get(
    "/api/policy/working-days",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(403)
            .json({ error: "User not associated with a company" });
        }

        const { policyResolverService } =
          await import("./services/policy-resolver-service");
        const workingDays =
          await policyResolverService.getWorkingDays(companyId);

        res.json({ workingDays, companyId });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  app.get(
    "/api/policy/default-shift",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(403)
            .json({ error: "User not associated with a company" });
        }

        const { policyResolverService } =
          await import("./services/policy-resolver-service");
        const boundaries =
          await policyResolverService.getDefaultShiftBoundaries(companyId);

        res.json({ ...boundaries, companyId });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Company Holidays API Routes
  // GET /api/company-holidays - Get all holidays for company
  app.get("/api/company-holidays", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      if (!companyId) {
        return res
          .status(403)
          .json({ error: "User not associated with a company" });
      }

      const { startDate, endDate } = req.query;
      const start = startDate ? new Date(startDate) : undefined;
      const end = endDate ? new Date(endDate) : undefined;

      const holidays = await storage.getCompanyHolidays(companyId, start, end);
      res.json(holidays);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // POST /api/company-holidays - Create a new holiday
  app.post("/api/company-holidays", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      if (!companyId) {
        return res
          .status(403)
          .json({ error: "User not associated with a company" });
      }

      const userId = req.user?.claims?.sub;
      if (!userId) {
        return res.status(403).json({ error: "User not authenticated" });
      }

      // Check if user can manage company holidays
      const canManage = await canManageCompanyHolidays(userId, companyId);
      if (!canManage) {
        return res.status(403).json({
          error:
            "Forbidden: Only Super Admin or Company Admin can create company holidays",
        });
      }

      const { name, date, isRecurring } = req.body;

      if (!name || !date) {
        return res.status(400).json({ error: "name and date are required" });
      }

      const holidayDate = new Date(date);
      if (isNaN(holidayDate.getTime())) {
        return res.status(400).json({ error: "Invalid date format" });
      }

      const holiday = await storage.createCompanyHoliday({
        companyId,
        name,
        date: holidayDate,
        isRecurring: isRecurring || false,
      });

      console.log(
        `[AUDIT] Company ${companyId} holiday created by user ${userId}: ${name} on ${date}`,
      );
      res.json(holiday);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // PUT /api/company-holidays/:id - Update a holiday
  app.put(
    "/api/company-holidays/:id",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(403)
            .json({ error: "User not associated with a company" });
        }

        const userId = req.user?.claims?.sub;
        if (!userId) {
          return res.status(403).json({ error: "User not authenticated" });
        }

        // Check if user can manage company holidays
        const canManage = await canManageCompanyHolidays(userId, companyId);
        if (!canManage) {
          return res.status(403).json({
            error:
              "Forbidden: Only Super Admin or Company Admin can update company holidays",
          });
        }

        const holidayId = parseInt(req.params.id);
        if (isNaN(holidayId)) {
          return res.status(400).json({ error: "Invalid holiday ID" });
        }

        const { name, date, isRecurring } = req.body;
        const updateData: any = {};

        if (name !== undefined) updateData.name = name;
        if (date !== undefined) {
          const holidayDate = new Date(date);
          if (isNaN(holidayDate.getTime())) {
            return res.status(400).json({ error: "Invalid date format" });
          }
          updateData.date = holidayDate;
        }
        if (isRecurring !== undefined) updateData.isRecurring = isRecurring;

        const updated = await storage.updateCompanyHoliday(
          holidayId,
          companyId,
          updateData,
        );
        console.log(
          `[AUDIT] Company ${companyId} holiday ${holidayId} updated by user ${userId}`,
        );
        res.json(updated);
      } catch (error: any) {
        res.status(400).json({ error: error.message });
      }
    },
  );

  // DELETE /api/company-holidays/:id - Delete a holiday
  app.delete(
    "/api/company-holidays/:id",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(403)
            .json({ error: "User not associated with a company" });
        }

        const userId = req.user?.claims?.sub;
        if (!userId) {
          return res.status(403).json({ error: "User not authenticated" });
        }

        // Check if user can manage company holidays
        const canManage = await canManageCompanyHolidays(userId, companyId);
        if (!canManage) {
          return res.status(403).json({
            error:
              "Forbidden: Only Super Admin or Company Admin can delete company holidays",
          });
        }

        const holidayId = parseInt(req.params.id);
        if (isNaN(holidayId)) {
          return res.status(400).json({ error: "Invalid holiday ID" });
        }

        await storage.deleteCompanyHoliday(holidayId, companyId);
        console.log(
          `[AUDIT] Company ${companyId} holiday ${holidayId} deleted by user ${userId}`,
        );
        res.json({ success: true });
      } catch (error: any) {
        res.status(400).json({ error: error.message });
      }
    },
  );

  app.post(
    "/api/policy/invalidate-cache",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const userId = req.user?.claims?.sub;
        const currentUser = await storage.getUser(userId);

        if (!currentUser) {
          return res.status(403).json({ error: "Forbidden: User not found" });
        }

        // Check if user is Super Admin
        const role = currentUser.role || "";
        const normalizedRole = role.toLowerCase().replace(/[\s-]/g, "_");
        const isSuperAdmin =
          normalizedRole === "super_admin" ||
          role.toLowerCase() === "super admin" ||
          role.toLowerCase() === "super-admin" ||
          /super.*admin/i.test(role);

        if (!isSuperAdmin) {
          return res
            .status(403)
            .json({ error: "Forbidden: Super Admin access required" });
        }

        const companyId = req.body.companyId || currentUser.companyId;
        if (!companyId) {
          return res.status(400).json({ error: "Company ID is required" });
        }

        const { policyResolverService } =
          await import("./services/policy-resolver-service");
        policyResolverService.invalidateCache(companyId);

        res.json({
          message: "Policy cache invalidated successfully",
          companyId,
        });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Background Job Management Routes (Super Admin only)
  app.post(
    "/api/admin/auto-close-sessions",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const user = req.user;
        if (!user) {
          return res.status(401).json({ error: "Unauthorized" });
        }

        // Check if user is super-admin
        const normalizedRole = user.role?.toLowerCase().replace(/[\s-]/g, "_");
        if (normalizedRole !== "super_admin") {
          return res
            .status(403)
            .json({ error: "Only super-admins can trigger auto-close check" });
        }

        const companyId = user.companyId;
        const { autoCloseService } =
          await import("./services/auto-close-service");

        const result =
          await autoCloseService.checkAndCloseExceededSessions(companyId);

        res.json({
          success: true,
          checked: result.checked,
          closed: result.closed,
          errors: result.errors,
        });
      } catch (error: any) {
        console.error("Error running auto-close check:", error);
        res
          .status(500)
          .json({ error: error.message || "Failed to run auto-close check" });
      }
    },
  );

  app.post(
    "/api/admin/inactivity-check",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const userId = req.user?.claims?.sub;
        const currentUser = await storage.getUser(userId);

        if (!currentUser) {
          return res.status(403).json({ error: "Forbidden: User not found" });
        }

        // Check if user is Super Admin
        const role = currentUser.role || "";
        const normalizedRole = role.toLowerCase().replace(/[\s-]/g, "_");
        const isSuperAdmin =
          normalizedRole === "super_admin" ||
          role.toLowerCase() === "super admin" ||
          role.toLowerCase() === "super-admin" ||
          /super.*admin/i.test(role);

        if (!isSuperAdmin) {
          return res
            .status(403)
            .json({ error: "Forbidden: Super Admin access required" });
        }

        const companyId = req.body.companyId || currentUser.companyId;

        const { inactivityDetectionService } =
          await import("./services/inactivity-detection-service");
        const result =
          await inactivityDetectionService.checkAndMarkInactiveEmployees(
            companyId,
          );

        res.json({
          success: true,
          ...result,
          message: `Checked ${result.checked} employees, marked ${result.marked} as absent`,
        });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Super Admin Management Routes (System-level, only for super admins)
  // Returns only the current logged-in super admin account
  app.get(
    "/api/system/super-admins/current",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const userId = req.user.claims.sub;
        const currentUser = await storage.getUser(userId);

        if (!currentUser) {
          return res.status(403).json({ error: "Forbidden: User not found" });
        }

        // Only super admins can access this - check various role formats
        const role = currentUser.role || "";
        const normalizedRole = role.toLowerCase().replace(/[\s-]/g, "_");
        const isSuperAdmin =
          normalizedRole === "super_admin" ||
          role.toLowerCase() === "super admin" ||
          role.toLowerCase() === "super-admin" ||
          /super.*admin/i.test(role);

        if (!isSuperAdmin) {
          console.log(
            `[SYSTEM] Access denied for user ${userId} with role: ${role} (normalized: ${normalizedRole})`,
          );
          return res
            .status(403)
            .json({ error: "Forbidden: Super Admin access required" });
        }

        // Get company name for current user
        let companyName = "No Company";
        if (currentUser.companyId) {
          const { companyService } =
            await import("./modules/companies/service.js");
          const company = await companyService.findById(currentUser.companyId);
          companyName = company?.name || "Unknown Company";
        }

        // Return only the current user's super admin account
        // storage.getUser already returns a plain object, so we can use it directly
        const currentSuperAdmin = {
          ...currentUser,
          companyName,
        };

        console.log(
          `[SYSTEM] Returning current super admin account for user ${userId}`,
        );
        res.json([currentSuperAdmin]); // Return as array for consistency with frontend
      } catch (error: any) {
        console.error("[SYSTEM] Error fetching current super admin:", error);
        res.status(500).json({
          error: error.message || "Failed to fetch super admin account",
        });
      }
    },
  );

  // Delete current super admin's own account and company
  app.delete(
    "/api/system/super-admins/current",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const currentUserId = req.user.claims.sub;
        const currentUser = await storage.getUser(currentUserId);

        if (!currentUser) {
          return res.status(403).json({ error: "Forbidden: User not found" });
        }

        // Only super admins can delete their own account
        const role = currentUser.role || "";
        const normalizedRole = role.toLowerCase().replace(/[\s-]/g, "_");
        const isSuperAdmin =
          normalizedRole === "super_admin" ||
          role.toLowerCase() === "super admin" ||
          role.toLowerCase() === "super-admin" ||
          /super.*admin/i.test(role);

        if (!isSuperAdmin) {
          return res
            .status(403)
            .json({ error: "Forbidden: Super Admin access required" });
        }

        // Get companyId from current user
        if (!currentUser.companyId) {
          return res
            .status(400)
            .json({ error: "User is not associated with a company" });
        }

        // Delete company and all related data
        const result = await storage.deleteCompanyAndAllData(
          currentUser.companyId,
        );

        console.log(
          `[SYSTEM] Super admin ${currentUserId} deleted their own account and company ${currentUser.companyId}`,
        );
        console.log(`[SYSTEM] Deletion summary:`, result.deletedCounts);

        // Destroy the session after successful deletion
        req.logout((err: any) => {
          if (err) {
            console.error("Error logging out after account deletion:", err);
          }
        });

        res.json({
          success: true,
          message:
            "Your super admin account and all related data have been deleted successfully. You will be logged out.",
          deletedCounts: result.deletedCounts,
        });
      } catch (error: any) {
        console.error("Error deleting super admin account:", error);
        res.status(500).json({
          error: error.message || "Failed to delete super admin account",
        });
      }
    },
  );

  // User Account Management Routes (for users whose super admin has been removed)
  app.get(
    "/api/user/can-delete-account",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const userId = req.user.claims.sub;
        const currentUser = await storage.getUser(userId);

        // If user has no companyId, it means the company was dissolved by super admin
        if (!currentUser || !currentUser.companyId) {
          return res.json({
            canDelete: true,
            reason:
              "The company has been dissolved by the Super Admin. You can delete your account.",
          });
        }

        // Check if company has a super admin
        const hasSuperAdmin = await storage.companyHasSuperAdmin(
          currentUser.companyId,
        );

        // User can delete their account only if company has no super admin
        const canDelete = !hasSuperAdmin;

        res.json({
          canDelete,
          reason: canDelete
            ? "Your company's super admin account has been removed. You can delete your account."
            : "Your company still has a super admin account. Only the super admin can delete accounts.",
        });
      } catch (error: any) {
        console.error("Error checking if user can delete account:", error);
        res.status(500).json({
          error: error.message || "Failed to check account deletion status",
        });
      }
    },
  );

  app.delete(
    "/api/user/delete-own-account",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const userId = req.user.claims.sub;
        const currentUser = await storage.getUser(userId);

        if (!currentUser) {
          return res.status(403).json({ error: "Forbidden: User not found" });
        }

        // If user has no companyId, allow deletion (company was dissolved)
        if (!currentUser.companyId) {
          // Allow deletion - company was dissolved by super admin
          const result = await storage.deleteUserOwnAccount(userId);

          console.log(
            `[SYSTEM] User ${userId} deleted their own account (company was dissolved)`,
          );
          console.log(`[SYSTEM] Deletion summary:`, result.deletedCounts);

          // Destroy the session after successful deletion
          req.logout((err: any) => {
            if (err) {
              console.error("Error logging out after account deletion:", err);
            }
          });

          return res.json({
            success: true,
            message:
              "Your account has been deleted successfully. You will be logged out.",
            deletedCounts: result.deletedCounts,
          });
        }

        // Verify that company has no super admin (safety check)
        const hasSuperAdmin = await storage.companyHasSuperAdmin(
          currentUser.companyId,
        );
        if (hasSuperAdmin) {
          return res.status(403).json({
            error:
              "Cannot delete account: Your company still has a super admin account",
          });
        }

        // Delete user's own account
        const result = await storage.deleteUserOwnAccount(userId);

        console.log(`[SYSTEM] User ${userId} deleted their own account`);
        console.log(`[SYSTEM] Deletion summary:`, result.deletedCounts);

        // Destroy the session after successful deletion
        req.logout((err: any) => {
          if (err) {
            console.error("Error logging out after account deletion:", err);
          }
        });

        res.json({
          success: true,
          message:
            "Your account has been deleted successfully. You will be logged out.",
          deletedCounts: result.deletedCounts,
        });
      } catch (error: any) {
        console.error("Error deleting user account:", error);
        res
          .status(500)
          .json({ error: error.message || "Failed to delete account" });
      }
    },
  );

  // Biometric Device Management Routes
  app.get("/api/biometric-devices", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      const devices = await storage.getBiometricDevices(companyId);

      // Automatically check status for active devices if last check was more than 5 minutes ago
      // Increased from 2 minutes to reduce load and avoid blocking device list response
      const now = Date.now();
      const fiveMinutes = 5 * 60 * 1000;

      // Filter devices that need status check (only check a subset to avoid blocking)
      const devicesNeedingCheck = devices
        .filter((device: any) => {
          if (!device.isActive || !device.ipAddress) return false;
          const lastSeenAt = device.lastSeenAt
            ? new Date(device.lastSeenAt).getTime()
            : 0;
          const timeSinceLastCheck = now - lastSeenAt;
          // Only check if last check was more than 5 minutes ago or never checked
          return timeSinceLastCheck > fiveMinutes || !device.lastSeenAt;
        })
        .slice(0, 5); // Limit to 5 devices per request to avoid blocking

      // Run checks in background (don't wait for them)
      if (devicesNeedingCheck.length > 0) {
        // Don't await - let this run in background
        Promise.all(
          devicesNeedingCheck.map(async (device: any) => {
            try {
              // Use lightweight connectivity check (faster than full testConnection)
              const { checkDeviceConnectivity } =
                await import("./utils/network-check");
              const connectivityCheck = await checkDeviceConnectivity(
                device.ipAddress,
                device.port || 4370,
                2000, // 2 second timeout for quick check (reduced from 3s)
              );

              // Update status based on connectivity check
              await storage.updateBiometricDevice(device.id, {
                isOnline: connectivityCheck.isReachable,
                lastSeenAt: connectivityCheck.isReachable
                  ? new Date()
                  : device.lastSeenAt,
                connectionStatus: connectivityCheck.isReachable
                  ? "connected"
                  : "disconnected",
              });
            } catch (e) {
              // Silently fail - don't block device list response
              console.debug(
                `Failed to check status for device ${device.id}:`,
                e,
              );
            }
          }),
        ).catch((e) => {
          // Ignore errors - this is background work
          console.debug(`Some device status checks failed:`, e);
        });
      }

      // Refresh devices after status checks (get latest status)
      const refreshedDevices = await storage.getBiometricDevices(companyId);

      // Ensure all devices have the new optional fields with defaults
      // This handles existing devices that don't have the new fields
      const devicesWithDefaults = refreshedDevices.map((device: any) => {
        return {
          ...device,
          domainName: device.domainName || undefined,
          branch: device.branch || undefined,
          passcode: device.passcode || undefined,
          passcodeEnabled:
            device.passcodeEnabled !== undefined
              ? device.passcodeEnabled
              : false,
        };
      });
      res.json(devicesWithDefaults);
    } catch (error: any) {
      console.error("Error fetching biometric devices:", error);
      console.error("Error stack:", error.stack);
      res
        .status(500)
        .json({ error: error.message || "Failed to fetch devices" });
    }
  });

  app.get(
    "/api/biometric-devices/:id",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        const id = parseInt(req.params.id);
        const device = await storage.getBiometricDevice(id, companyId);
        if (!device) {
          return res.status(404).json({ error: "Device not found" });
        }
        // Verify device belongs to company
        if (companyId && device.companyId !== companyId) {
          return res.status(403).json({
            error: "Access denied",
            errorCode: "DEVICE_IP_RESTRICTED",
            message: "Device does not belong to your company",
            requiresOverride: false,
          });
        }
        res.json(device);
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  app.post("/api/biometric-devices", isAuthenticated, async (req: any, res) => {
    try {
      console.log("POST /api/biometric-devices - Request received");
      console.log("Request body:", JSON.stringify(req.body, null, 2));

      // Clean up the request body - handle optional fields
      const body = { ...req.body };

      // If DHCP is enabled, IP address is optional
      if (body.dhcpEnabled && (!body.ipAddress || body.ipAddress === "")) {
        body.ipAddress = undefined;
      }

      // Remove empty strings
      Object.keys(body).forEach((key) => {
        if (body[key] === "" || body[key] === null) {
          delete body[key];
        }
      });

      console.log("Cleaned body:", JSON.stringify(body, null, 2));

      let validated;
      try {
        validated = insertBiometricDeviceSchema.parse(body);
        console.log("Validation passed");
      } catch (validationError: any) {
        console.error("Validation error:", validationError);
        console.error(
          "Validation error details:",
          JSON.stringify(validationError.errors || validationError, null, 2),
        );
        return res.status(400).json({
          error: validationError.message || "Validation failed",
          details: validationError.errors || validationError.issues,
        });
      }

      // Get companyId from authenticated user
      const companyId = req.user?.companyId;
      if (!companyId) {
        return res
          .status(400)
          .json({ error: "User must be associated with a company" });
      }

      const device = await storage.createBiometricDevice({
        ...validated,
        companyId,
      });
      console.log("Device created successfully:", device.id);
      res.json(device);
    } catch (error: any) {
      console.error("Error creating biometric device:", error);
      console.error("Error stack:", error.stack);
      res.status(400).json({
        error: error.message || "Failed to create device",
        details: error.stack,
      });
    }
  });

  app.patch(
    "/api/biometric-devices/:id",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const id = parseInt(req.params.id);

        // Clean up the request body - handle optional fields
        const body = { ...req.body };

        // Get companyId from authenticated user
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(400)
            .json({ error: "User must be associated with a company" });
        }

        // Ensure companyId is set (for devices that might be missing it)
        body.companyId = companyId;

        // If DHCP is enabled, IP address is optional
        if (body.dhcpEnabled && (!body.ipAddress || body.ipAddress === "")) {
          body.ipAddress = undefined;
        }

        // Remove empty strings
        Object.keys(body).forEach((key) => {
          if (body[key] === "" || body[key] === null) {
            delete body[key];
          }
        });

        const validated = insertBiometricDeviceSchema.partial().parse(body);
        const device = await storage.updateBiometricDevice(id, validated);
        res.json(device);
      } catch (error: any) {
        console.error("Error updating biometric device:", error);
        res
          .status(400)
          .json({ error: error.message || "Failed to update device" });
      }
    },
  );

  app.delete(
    "/api/biometric-devices/:id",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(400)
            .json({ error: "User must be associated with a company" });
        }

        const id = parseInt(req.params.id);

        // Verify device belongs to company before deleting
        const device = await storage.getBiometricDevice(id, companyId);
        if (!device) {
          return res.status(404).json({ error: "Device not found" });
        }
        if (device.companyId !== companyId) {
          return res.status(403).json({
            error: "Access denied",
            errorCode: "DEVICE_IP_RESTRICTED",
            message: "Device does not belong to your company",
            requiresOverride: false,
          });
        }

        await storage.deleteBiometricDevice(id);
        res.json({ success: true });
      } catch (error: any) {
        res.status(400).json({ error: error.message });
      }
    },
  );

  // Network diagnostic endpoint
  app.get("/api/network/diagnose", isAuthenticated, async (req: any, res) => {
    try {
      const { checkDeviceConnectivity, getServerNetworkInfo } =
        await import("./utils/network-check");
      const networkInfo = getServerNetworkInfo();

      // Get all devices and check their connectivity
      const devices = await storage.getBiometricDevices();
      const deviceChecks = await Promise.all(
        devices.map(async (device) => {
          const check = await checkDeviceConnectivity(
            device.ipAddress,
            device.port || 4370,
            5000,
          );
          return {
            deviceId: device.id,
            deviceName: device.deviceName,
            ipAddress: device.ipAddress,
            port: device.port || 4370,
            ...check,
          };
        }),
      );

      res.json({
        serverInfo: networkInfo,
        devices: deviceChecks,
        timestamp: new Date().toISOString(),
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Test device connection
  app.post(
    "/api/biometric-devices/:id/test-connection",
    isAuthenticated,
    requireDeviceAccess("test-connection"),
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(400)
            .json({ error: "User must be associated with a company" });
        }

        const id = parseInt(req.params.id);
        const device =
          req.deviceAccessContext?.device ||
          (await storage.getBiometricDevice(id, companyId));
        if (!device) {
          return res.status(404).json({ error: "Device not found" });
        }

        // Set a maximum timeout for the entire request (20 seconds)
        const timeoutPromise = new Promise((_, reject) => {
          setTimeout(() => reject(new Error("Request timeout")), 20000);
        });

        // Test connection with timeout
        const result = (await Promise.race([
          testBiometricConnection(device),
          timeoutPromise,
        ])) as any;

        // Update device status based on connection result
        await storage.updateBiometricDevice(id, {
          isOnline: result.success,
          lastSeenAt: result.success ? new Date() : device.lastSeenAt,
          connectionStatus: result.success ? "connected" : "disconnected",
          firmwareVersion:
            result.deviceInfo?.firmwareVersion || device.firmwareVersion,
          serialNumber: result.deviceInfo?.serialNumber || device.serialNumber,
        });

        res.json(result);
      } catch (error: any) {
        // Handle timeout specifically
        if (error.message === "Request timeout") {
          return res.status(504).json({
            success: false,
            error:
              "Connection test timed out. The device may be unreachable from this server.",
            message:
              "For cloud deployments, configure the device to use PUSH mode instead of direct connection.",
          });
        }
        res.status(500).json({
          success: false,
          error: error.message || "Connection test failed",
          message:
            "Unable to connect to device. Check device IP address and network connectivity.",
        });
      }
    },
  );

  // Sync users from device
  app.post(
    "/api/biometric-devices/:id/sync-users",
    isAuthenticated,
    requireDeviceAccess("sync-users"),
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(400)
            .json({ error: "User must be associated with a company" });
        }

        const id = parseInt(req.params.id);

        // Device ownership and access already validated by requireDeviceAccess middleware
        const device =
          req.deviceAccessContext?.device ||
          (await storage.getBiometricDevice(id, companyId));
        if (!device) {
          return res.status(404).json({ error: "Device not found" });
        }

        // Use clientIP from middleware context (already validated by requireDeviceAccess)
        const clientIP = req.deviceAccessContext?.clientIP;
        if (!clientIP) {
          return res.status(500).json({
            success: false,
            error: "Client IP not available",
            message: "Internal error: Client IP could not be determined.",
          });
        }

        // NOTE: Legacy biometricDeviceService.syncUsers() no longer exists.
        // Implement a best-effort user sync using the existing ZKTeco service.
        // This keeps the endpoint functional and type-safe.
        zktecoService.updateDeviceConfig(
          (device as any).ipAddress,
          (device as any).port,
          (device as any).deviceModel || (device as any).deviceType,
        );

        const employees = await storage.getEmployees(companyId);
        let success = 0;
        let failed = 0;
        const errors: string[] = [];

        for (const emp of employees) {
          try {
            const userId = String(
              (emp as any).biometricId || (emp as any).employeeId || emp.id,
            );
            const name =
              `${emp.firstName || ""} ${emp.lastName || ""}`.trim() ||
              `Employee ${emp.id}`;
            const ok = await zktecoService.addUserToDevice(userId, name);
            if (ok) success++;
            else failed++;
          } catch (e: any) {
            failed++;
            errors.push(e?.message || String(e));
          }
        }

        res.json({
          success: true,
          deviceId: id,
          companyId,
          clientIP,
          recordsProcessed: success + failed,
          recordsCreated: success,
          recordsUpdated: 0,
          recordsFailed: failed,
          errors,
        });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Sync attendance logs from device
  // CRITICAL: This is a SYSTEM action (server-trusted), not a USER action
  // It must work for scheduled sync, manual sync, and punch ingestion
  // Authentication is still required for audit, but access control uses SYSTEM trust
  app.post(
    "/api/biometric-devices/:id/sync-attendance",
    isAuthenticated,
    async (req: any, res) => {
      let syncPromise: Promise<any> | null = null;
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(400)
            .json({ error: "User must be associated with a company" });
        }

        const id = parseInt(req.params.id);
        const device = await storage.getBiometricDevice(id, companyId);
        if (!device) {
          return res.status(404).json({ error: "Device not found" });
        }

        if (device.companyId !== companyId) {
          return res.status(403).json({
            error: "Access denied",
            errorCode: "DEVICE_ACCESS_DENIED",
            message: "Device does not belong to your company",
          });
        }

        // SYSTEM action: Use system-level trust (bypasses IP and role validation)
        // This allows sync to work regardless of user IP or role
        const { validateBiometricAccess } =
          await import("./services/biometric-access-guard");
        const accessResult = await validateBiometricAccess(
          req,
          device,
          "ATTENDANCE_SYNC",
          { source: "SYSTEM" },
        );

        if (!accessResult.allowed) {
          return res.status(403).json({
            error: "Access denied",
            errorCode: accessResult.errorCode,
            message: accessResult.message,
          });
        }

        // Extract client IP for logging (not for validation in SYSTEM mode)
        const clientIP = extractClientIP(req);

        // Set a maximum timeout for sync (60 seconds - sync can take longer)
        const timeoutPromise = new Promise((_, reject) => {
          setTimeout(() => reject(new Error("Sync timeout")), 60000);
        });

        syncPromise = syncAttendanceLogs(id, {
          forceBackfill: true,
          source: "manual",
          requestSourceIp: clientIP || null,
        });

        // Manual button trigger (source: "manual")
        // Manual sync MUST perform a historical backfill (forceBackfill: true)
        const result = (await Promise.race([
          syncPromise,
          timeoutPromise,
        ])) as any;

        const mongoose = await import("mongoose");
        const BiometricDeviceModel = mongoose.model("BiometricDevice");

        // Return result from syncAttendanceLogs
        // Success = device reachable + logs fetched (even if all logs were skipped)
        if (result.success) {
          await BiometricDeviceModel.updateOne(
            { id, companyId },
            {
              $set: {
                lastSyncAt: new Date(),
                lastSyncStatus: "success",
                lastSyncError: null,
              },
            },
          ).catch(() => {});
          const recordsProcessed = result.created + result.skipped;
          return res.status(200).json({
            success: true,
            recordsProcessed,
            recordsCreated: result.created,
            recordsUpdated: 0, // Append-only, no updates
            recordsSkipped: result.skipped,
            recordsFailed: 0,
            errors: [],
            message:
              recordsProcessed > 0
                ? `Sync completed: ${result.created} record(s) created, ${result.skipped} skipped`
                : "Sync completed: No logs available from device",
          });
        }

        // Only return error if sync actually failed (device unreachable, connection failed, etc.)
        await BiometricDeviceModel.updateOne(
          { id, companyId },
          {
            $set: {
              lastSyncStatus: "failed",
              lastSyncError: result.error || "Device connection failed",
            },
          },
        ).catch(() => {});
        return res.status(400).json({
          success: false,
          recordsProcessed: 0,
          recordsCreated: 0,
          recordsUpdated: 0,
          recordsSkipped: 0,
          recordsFailed: 0,
          errors: [
            result.error ||
              "Device connection failed or device not found. Check device connectivity and configuration.",
          ],
          message:
            result.error ||
            "Device connection failed or device not found. Check device connectivity and configuration.",
        });
      } catch (error: any) {
        // Handle timeout specifically
        if (error.message === "Sync timeout") {
          syncPromise?.catch((syncError: unknown) => {
            console.warn(
              "[SYNC] Background sync failed after timeout:",
              syncError,
            );
          });
          return res.status(202).json({
            success: true,
            queued: true,
            recordsProcessed: 0,
            recordsCreated: 0,
            recordsUpdated: 0,
            recordsSkipped: 0,
            recordsFailed: 0,
            message:
              "Sync is still running in the background. Please refresh attendance in a minute.",
          });
        }
        res.status(500).json({
          success: false,
          error: error.message || "Sync failed",
          message:
            "Unable to sync attendance from device. Check device connectivity and configuration.",
        });
      }
    },
  );

  // Get device sync logs
  app.get(
    "/api/biometric-devices/:id/sync-logs",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        const id = parseInt(req.params.id);

        // Verify device belongs to company
        const device = await storage.getBiometricDevice(id, companyId);
        if (!device) {
          return res.status(404).json({ error: "Device not found" });
        }
        if (companyId && device.companyId !== companyId) {
          return res.status(403).json({
            error: "Access denied",
            errorCode: "DEVICE_IP_RESTRICTED",
            message: "Device does not belong to your company",
            requiresOverride: false,
          });
        }

        const limit = parseInt(req.query.limit as string) || 100;
        const logs = await storage.getDeviceSyncLogs(id, limit, companyId);
        res.json(logs);
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Download raw biometric logs as CSV
  app.get(
    "/api/biometric-devices/:id/logs/download/csv",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        const id = parseInt(req.params.id);

        // Verify device belongs to company
        const device = await storage.getBiometricDevice(id, companyId);
        if (!device) {
          return res.status(404).json({ error: "Device not found" });
        }
        if (companyId && device.companyId !== companyId) {
          return res.status(403).json({ error: "Access denied" });
        }

        // Get all biometric logs for this device
        const mongoose = await import("mongoose");
        const db = mongoose.default.connection.db;
        if (!db) {
          return res.status(500).json({ error: "Database not connected" });
        }

        const logs = await db
          .collection("biometric_logs")
          .find({
            companyId,
            deviceId: device.deviceId,
          })
          .sort({ punchTimeUTC: -1 })
          .toArray();

        // Generate CSV
        const csvRows = [
          [
            "Biometric ID",
            "Punch Time (UTC)",
            "Type",
            "Device ID",
            "Work Date",
            "Created At",
          ].join(","),
        ];

        for (const log of logs) {
          csvRows.push(
            [
              log.biometricId || "",
              log.punchTimeUTC ? new Date(log.punchTimeUTC).toISOString() : "",
              log.punchType || "",
              log.deviceId || "",
              log.workDate || "",
              log.createdAt ? new Date(log.createdAt).toISOString() : "",
            ]
              .map((val) => `"${String(val).replace(/"/g, '""')}"`)
              .join(","),
          );
        }

        const csvContent = csvRows.join("\n");
        const filename = `biometric-logs-${device.deviceName.replace(/[^a-zA-Z0-9]/g, "-")}-${new Date().toISOString().split("T")[0]}.csv`;

        res.setHeader("Content-Type", "text/csv");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="${filename}"`,
        );
        res.send(csvContent);
      } catch (error: any) {
        console.error("Error downloading logs CSV:", error);
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Download raw biometric logs as PDF
  app.get(
    "/api/biometric-devices/:id/logs/download/pdf",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        const id = parseInt(req.params.id);

        // Verify device belongs to company
        const device = await storage.getBiometricDevice(id, companyId);
        if (!device) {
          return res.status(404).json({ error: "Device not found" });
        }
        if (companyId && device.companyId !== companyId) {
          return res.status(403).json({ error: "Access denied" });
        }

        // Get all biometric logs for this device
        const mongoose = await import("mongoose");
        const db = mongoose.default.connection.db;
        if (!db) {
          return res.status(500).json({ error: "Database not connected" });
        }

        const logs = await db
          .collection("biometric_logs")
          .find({
            companyId,
            deviceId: device.deviceId,
          })
          .sort({ punchTimeUTC: -1 })
          .toArray();

        // Generate PDF using jsPDF
        const { jsPDF } = await import("jspdf");
        const autoTable = (await import("jspdf-autotable")).default;

        const doc = new jsPDF({ orientation: "landscape" });

        // Title
        doc.setFontSize(16);
        doc.text(`Biometric Logs - ${device.deviceName}`, 14, 15);
        doc.setFontSize(10);
        doc.text(`Generated: ${new Date().toLocaleString()}`, 14, 22);
        doc.text(
          `Device Model: ${device.deviceModel || "N/A"} | IP: ${device.ipAddress || "N/A"}`,
          14,
          28,
        );
        doc.text(`Total Records: ${logs.length}`, 14, 34);

        // Table data
        const tableData = logs.map((log) => [
          log.biometricId || "",
          log.punchTimeUTC ? new Date(log.punchTimeUTC).toLocaleString() : "",
          log.workDate || "",
          log.punchType || "",
          log.createdAt ? new Date(log.createdAt).toLocaleString() : "",
        ]);

        // Add table
        autoTable(doc, {
          head: [
            ["Biometric ID", "Punch Time", "Work Date", "Type", "Created At"],
          ],
          body: tableData,
          startY: 40,
          styles: { fontSize: 8 },
          headStyles: { fillColor: [66, 66, 66] },
        });

        const filename = `biometric-logs-${device.deviceName.replace(/[^a-zA-Z0-9]/g, "-")}-${new Date().toISOString().split("T")[0]}.pdf`;

        res.setHeader("Content-Type", "application/pdf");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="${filename}"`,
        );
        res.send(Buffer.from(doc.output("arraybuffer")));
      } catch (error: any) {
        console.error("Error downloading logs PDF:", error);
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Upload biometric logs from CSV (for data migration when replacing devices)
  app.post(
    "/api/biometric-devices/:id/logs/upload",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        const id = parseInt(req.params.id);

        if (!companyId) {
          return res
            .status(400)
            .json({ error: "User must be associated with a company" });
        }

        // Verify device belongs to company
        const device = await storage.getBiometricDevice(id, companyId);
        if (!device) {
          return res.status(404).json({ error: "Device not found" });
        }
        if (device.companyId !== companyId) {
          return res.status(403).json({ error: "Access denied" });
        }

        const { logs } = req.body;

        if (!Array.isArray(logs) || logs.length === 0) {
          return res.status(400).json({
            error: "No logs provided. Expected array of log objects.",
          });
        }

        // Validate and ingest logs through unified pipeline
        const { ingestPunchBatch } =
          await import("./services/unified-punch-ingestion");
        const { runReconciliation } =
          await import("./services/attendance-reconciliation");
        type IngestPunchInput = Parameters<typeof ingestPunchBatch>[0][number];

        const errors: string[] = [];
        const punchInputs: IngestPunchInput[] = [];

        for (let i = 0; i < logs.length; i++) {
          const log = logs[i];
          const deviceUserIdRaw =
            log.deviceUserId ??
            log.biometricId ??
            log.biometric_id ??
            log.userId ??
            log.UserID ??
            log.pin ??
            log.uid;
          const punchTimeRaw =
            log.punchTimeUTC ??
            log.punchTime ??
            log.timestamp ??
            log.time ??
            log.LogTime;
          const directionRaw =
            log.direction ?? log.punchType ?? log.type ?? log.Type;

          if (!deviceUserIdRaw) {
            errors.push(`Row ${i + 1}: Missing deviceUserId/biometricId`);
            continue;
          }
          if (!punchTimeRaw) {
            errors.push(`Row ${i + 1}: Missing punch time`);
            continue;
          }
          const direction = String(directionRaw || "").toUpperCase();
          if (!direction || (direction !== "IN" && direction !== "OUT")) {
            errors.push(`Row ${i + 1}: Invalid direction (must be IN or OUT)`);
            continue;
          }

          const punchTimeUTC = new Date(punchTimeRaw);
          if (isNaN(punchTimeUTC.getTime())) {
            errors.push(`Row ${i + 1}: Invalid punch time '${punchTimeRaw}'`);
            continue;
          }

          const deviceId = String(log.deviceId || device.deviceId);
          const deviceUserId = String(deviceUserIdRaw);

          punchInputs.push({
            companyId,
            deviceId,
            deviceUserId,
            punchTimeUTC,
            source: "pull",
            activitySource: "csv_upload",
            rawPayload: log,
          });
        }

        if (punchInputs.length === 0) {
          return res.status(400).json({
            error: "No valid logs to import",
            errors: errors.slice(0, 10),
          });
        }

        const result = await ingestPunchBatch(punchInputs);

        // Optional reconciliation after import
        await runReconciliation(companyId, 7, true).catch(
          (reconcileError: any) => {
            console.warn(
              "[CSV IMPORT] Reconciliation failed:",
              reconcileError?.message || reconcileError,
            );
          },
        );

        res.json({
          success: true,
          imported: result.successful,
          duplicates: result.duplicates,
          failed: result.failed,
          total: result.total,
          skipped: logs.length - punchInputs.length,
          errors: errors.length > 0 ? errors.slice(0, 10) : undefined,
        });
      } catch (error: any) {
        console.error("Error uploading logs:", error);
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Check device status
  app.get(
    "/api/biometric-devices/:id/status",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(400)
            .json({ error: "User must be associated with a company" });
        }

        const id = parseInt(req.params.id);

        // Verify device belongs to company
        const device = await storage.getBiometricDevice(id, companyId);
        if (!device) {
          return res.status(404).json({ error: "Device not found" });
        }
        if (device.companyId !== companyId) {
          return res.status(403).json({
            error: "Access denied",
            errorCode: "DEVICE_IP_RESTRICTED",
            message: "Device does not belong to your company",
            requiresOverride: false,
          });
        }

        // NOTE: Legacy biometricDeviceService.checkDeviceStatus() no longer exists.
        // Use the same connection test used elsewhere.
        const result = await testBiometricConnection(device);
        res.json({
          isOnline: !!result?.success,
          message: result?.message,
        });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Security routes
  app.get("/api/sessions", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const sessions = await storage.getUserSessions(userId);
      res.json(sessions);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.delete(
    "/api/sessions/:sessionId",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const { sessionId } = req.params;
        await storage.deleteSession(sessionId);
        res.json({ success: true });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Object Storage routes - for protected file uploading (company logo)
  // Simple local file storage solution (replaces cloud storage)

  // Import multer (CommonJS module, needs special handling in ESM)
  const multerModule = await import("multer");
  const multer = multerModule.default || multerModule;

  // Create uploads directory if it doesn't exist
  const uploadsDir = path.resolve(import.meta.dirname, "..", "uploads");
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }

  // Configure multer for file uploads
  const multerStorage = multer.diskStorage({
    destination: (req, file, cb) => {
      cb(null, uploadsDir);
    },
    filename: (req, file, cb) => {
      const uniqueSuffix = `${Date.now()}-${crypto.randomUUID()}`;
      const ext = path.extname(file.originalname);
      cb(null, `logo-${uniqueSuffix}${ext}`);
    },
  });

  const upload = multer({
    storage: multerStorage,
    limits: {
      fileSize: 5 * 1024 * 1024, // 5MB limit
    },
    fileFilter: (req, file, cb) => {
      const allowedTypes = /jpeg|jpg|png|gif|svg|webp/;
      const extname = allowedTypes.test(
        path.extname(file.originalname).toLowerCase(),
      );
      const mimetype = allowedTypes.test(file.mimetype);

      if (mimetype && extname) {
        return cb(null, true);
      } else {
        cb(
          new Error(
            "Only image files are allowed (jpeg, jpg, png, gif, svg, webp)",
          ),
        );
      }
    },
  });

  // Configure multer for employee/user photos (different filename prefix)
  const photoStorage = multer.diskStorage({
    destination: (req, file, cb) => {
      cb(null, uploadsDir);
    },
    filename: (req, file, cb) => {
      const uniqueSuffix = `${Date.now()}-${crypto.randomUUID()}`;
      const ext = path.extname(file.originalname);
      cb(null, `photo-${uniqueSuffix}${ext}`);
    },
  });

  const photoUpload = multer({
    storage: photoStorage,
    limits: {
      fileSize: 5 * 1024 * 1024, // 5MB limit
    },
    fileFilter: (req, file, cb) => {
      const allowedTypes = /jpeg|jpg|png|gif|webp/;
      const extname = allowedTypes.test(
        path.extname(file.originalname).toLowerCase(),
      );
      const mimetype = allowedTypes.test(file.mimetype);

      if (mimetype && extname) {
        return cb(null, true);
      } else {
        cb(
          new Error("Only image files are allowed (jpeg, jpg, png, gif, webp)"),
        );
      }
    },
  });

  // Endpoint to upload employee/user photos
  app.post(
    "/api/photos/upload",
    isAuthenticated,
    (req: any, res: any, next: any) => {
      photoUpload.single("file")(req, res, (err: any) => {
        if (err) {
          console.error("Multer error:", err);
          return res
            .status(400)
            .json({ error: err.message || "File upload failed" });
        }
        next();
      });
    },
    async (req: any, res) => {
      try {
        if (!req.file) {
          return res.status(400).json({ error: "No file uploaded" });
        }

        const filePath = `/uploads/${req.file.filename}`;
        res.status(200).json({ filePath, url: filePath });
      } catch (error: any) {
        console.error("Error uploading photo:", error);
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Endpoint to upload company logo directly
  app.post(
    "/api/objects/upload",
    isAuthenticated,
    (req: any, res: any, next: any) => {
      upload.single("file")(req, res, (err: any) => {
        if (err) {
          console.error("Multer error:", err);
          return res
            .status(400)
            .json({ error: err.message || "File upload failed" });
        }
        next();
      });
    },
    async (req: any, res) => {
      try {
        if (!req.file) {
          return res.status(400).json({ error: "No file uploaded" });
        }

        const filePath = `/uploads/${req.file.filename}`;
        const objectPath = filePath;

        // Update company settings with the logo path
        const settings = await storage.getCompanySettings();
        if (settings) {
          await storage.upsertCompanySettings({
            ...settings,
            logoUrl: objectPath,
          });
        } else {
          // Create new settings with just the logo
          await storage.upsertCompanySettings({
            companyName: "My Company",
            logoUrl: objectPath,
          });
        }

        res.status(200).json({ objectPath, uploadURL: objectPath });
      } catch (error: any) {
        console.error("Error uploading file:", error);
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Endpoint to update company logo after upload (for backward compatibility)
  app.put(
    "/api/settings/company/logo",
    isAuthenticated,
    async (req: any, res) => {
      try {
        if (!req.body.logoURL) {
          return res.status(400).json({ error: "logoURL is required" });
        }

        // If logoURL is already a local path, use it directly
        let objectPath = req.body.logoURL;

        // If it's a full URL from cloud storage, extract the path
        if (objectPath.startsWith("http")) {
          // For cloud storage URLs, we'd need to download and save locally
          // For now, just use the path as-is
          const urlParts = new URL(objectPath);
          objectPath = urlParts.pathname;
        }

        // Update company settings with the logo path
        const settings = await storage.getCompanySettings();
        if (settings) {
          await storage.upsertCompanySettings({
            ...settings,
            logoUrl: objectPath,
          });
        } else {
          // Create new settings with just the logo
          await storage.upsertCompanySettings({
            companyName: "My Company",
            logoUrl: objectPath,
          });
        }

        res.status(200).json({ objectPath });
      } catch (error: any) {
        console.error("Error setting company logo:", error);
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Endpoint to serve protected objects (with ACL check)
  // For local file storage, we serve files directly from uploads directory
  app.get("/objects/:objectPath(*)", isAuthenticated, async (req: any, res) => {
    try {
      const rawPath = req.params.objectPath || "";
      const objectPath = decodeURIComponent(rawPath);

      // Remove leading slash if present
      const cleanPath = objectPath.startsWith("/")
        ? objectPath.slice(1)
        : objectPath;

      // Construct full file path
      const filePath = path.join(uploadsDir, cleanPath);

      // Security check: ensure the file is within the uploads directory
      const resolvedPath = path.resolve(filePath);
      const resolvedUploadsDir = path.resolve(uploadsDir);
      if (!resolvedPath.startsWith(resolvedUploadsDir)) {
        return res.sendStatus(403); // Forbidden - path traversal attempt
      }

      // Check if file exists
      if (!fs.existsSync(filePath)) {
        return res.sendStatus(404);
      }

      // Send the file
      res.sendFile(filePath);
    } catch (error) {
      console.error("Error serving object:", error);
      if (!res.headersSent) {
        return res.sendStatus(500);
      }
    }
  });

  // ========== ADMIN DEVICE MAPPING ENDPOINTS ==========

  // Get unmapped device users
  app.get(
    "/api/admin/device-mapping/unmapped",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(403)
            .json({ error: "User not associated with a company" });
        }

        // Check admin role
        const normalizedRole = req.user?.role
          ?.toLowerCase()
          .replace(/[\s-]/g, "_");
        if (normalizedRole !== "admin" && normalizedRole !== "super_admin") {
          return res.status(403).json({ error: "Admin access required" });
        }

        const { getUnmappedDeviceUsersFromRawLogs } =
          await import("./services/unified-punch-ingestion");
        const employees = await storage.getEmployees(companyId);
        const mappedIdentifiers = new Set(
          employees
            .filter((e: any) => e.status === "active")
            .flatMap((e: any) => [
              String(e.employeeId || "").trim(),
              String(e.biometricId || "").trim(),
            ])
            .filter(Boolean),
        );

        const rawUnmapped = await getUnmappedDeviceUsersFromRawLogs(companyId, {
          limit: 200,
        });
        const unresolved = rawUnmapped.filter(
          (row) => !mappedIdentifiers.has(String(row.deviceUserId).trim()),
        );

        res.json({
          unmapped: unresolved.map((u: any) => ({
            biometricId: u.deviceUserId,
            deviceIds: u.deviceIds,
            firstSeen: u.firstSeen,
            lastSeen: u.lastSeen,
            occurrences: u.occurrences,
            reason: "NO_EMPLOYEE_MAPPING",
          })),
          total: unresolved.length,
          warning:
            unresolved.length > 0
              ? `${unresolved.length} device users are still unmapped. Ingestion will reject their punches.`
              : null,
        });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Get mapping conflicts (duplicate biometricIds)
  app.get(
    "/api/admin/device-mapping/conflicts",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(403)
            .json({ error: "User not associated with a company" });
        }

        const normalizedRole = req.user?.role
          ?.toLowerCase()
          .replace(/[\s-]/g, "_");
        if (normalizedRole !== "admin" && normalizedRole !== "super_admin") {
          return res.status(403).json({ error: "Admin access required" });
        }

        // Find employees with the same biometricId (should be unique)
        const mongoose = await import("mongoose");
        const EmployeeModel = mongoose.model("Employee");

        const conflicts = await EmployeeModel.aggregate([
          { $match: { companyId, biometricId: { $nin: [null, ""] } } },
          {
            $group: {
              _id: "$biometricId",
              employees: {
                $push: {
                  id: "$id",
                  firstName: "$firstName",
                  lastName: "$lastName",
                  employeeId: "$employeeId",
                },
              },
              count: { $sum: 1 },
            },
          },
          { $match: { count: { $gt: 1 } } },
          { $sort: { count: -1 } },
        ]);

        res.json({
          conflicts: conflicts.map((c: any) => ({
            biometricId: c._id,
            employees: c.employees,
            count: c.count,
          })),
          total: conflicts.length,
        });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Update employee biometricId mapping
  app.post(
    "/api/admin/device-mapping/:employeeId",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(403)
            .json({ error: "User not associated with a company" });
        }

        const normalizedRole = req.user?.role
          ?.toLowerCase()
          .replace(/[\s-]/g, "_");
        if (normalizedRole !== "admin" && normalizedRole !== "super_admin") {
          return res.status(403).json({ error: "Admin access required" });
        }

        const employeeId = parseInt(req.params.employeeId, 10);
        if (isNaN(employeeId)) {
          return res.status(400).json({ error: "Invalid employeeId" });
        }

        const { biometricId } = req.body;
        if (typeof biometricId !== "string") {
          return res
            .status(400)
            .json({ error: "biometricId must be a string" });
        }

        // Check if this biometricId is already used by another employee
        if (biometricId.trim()) {
          const existing = await storage.findEmployeeByBiometricId(
            biometricId.trim(),
          );
          if (existing && existing.id !== employeeId) {
            return res.status(409).json({
              error: "biometricId already assigned to another employee",
              conflictingEmployee: {
                id: existing.id,
                name: `${existing.firstName || ""} ${existing.lastName || ""}`.trim(),
              },
            });
          }
        }

        // Update the employee's biometricId
        await storage.updateEmployee(employeeId, {
          biometricId: biometricId.trim(),
        });

        // Remove from unmapped logs if exists
        if (biometricId.trim()) {
          const mongoose = await import("mongoose");
          const DeviceUnmappedLogModel = mongoose.model("DeviceUnmappedLog");
          await DeviceUnmappedLogModel.deleteMany({
            companyId,
            biometricId: biometricId.trim(),
          });
        }

        res.json({
          success: true,
          employeeId,
          biometricId: biometricId.trim(),
        });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Get mapping statistics
  app.get(
    "/api/admin/device-mapping/stats",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(403)
            .json({ error: "User not associated with a company" });
        }

        const employees = await storage.getEmployees(companyId);

        const totalEmployees = employees.length;
        const mappedEmployees = employees.filter(
          (e: any) => e.biometricId && e.biometricId.trim(),
        ).length;
        const unmappedEmployees = totalEmployees - mappedEmployees;

        // Get raw log stats
        const { getRawLogStats } =
          await import("./services/unified-punch-ingestion");
        const rawLogStats = await getRawLogStats(companyId);
        const { getUnmappedDeviceUsersFromRawLogs } =
          await import("./services/unified-punch-ingestion");
        const unresolvedUnmapped = await getUnmappedDeviceUsersFromRawLogs(
          companyId,
          { limit: 20 },
        );

        res.json({
          mapping: {
            totalEmployees,
            mappedEmployees,
            unmappedEmployees,
            mappingPercentage:
              totalEmployees > 0
                ? Math.round((mappedEmployees / totalEmployees) * 100)
                : 0,
          },
          rawLogs: rawLogStats,
          warnings: {
            unmappedDeviceUsers: unresolvedUnmapped.length,
            topUnmappedDeviceUsers: unresolvedUnmapped,
          },
        });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  app.post(
    "/api/admin/device-mapping/reprocess",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(403)
            .json({ error: "User not associated with a company" });
        }

        const normalizedRole = req.user?.role
          ?.toLowerCase()
          .replace(/[\s-]/g, "_");
        if (normalizedRole !== "admin" && normalizedRole !== "super_admin") {
          return res.status(403).json({ error: "Admin access required" });
        }

        const { startDate, endDate, deviceId } = req.body || {};
        const start = startDate
          ? new Date(`${String(startDate)}T00:00:00.000Z`)
          : new Date("2026-02-14T00:00:00.000Z");
        const end = endDate
          ? new Date(`${String(endDate)}T23:59:59.999Z`)
          : new Date("2026-02-16T23:59:59.999Z");
        if (
          Number.isNaN(start.getTime()) ||
          Number.isNaN(end.getTime()) ||
          start > end
        ) {
          return res.status(400).json({ error: "Invalid date range" });
        }

        const {
          reprocessNoEmployeeMappingRange,
          getUnmappedDeviceUsersFromRawLogs,
          getRawLogStats,
        } = await import("./services/unified-punch-ingestion");

        const result = await reprocessNoEmployeeMappingRange(
          companyId,
          start,
          end,
          {
            deviceId: deviceId ? String(deviceId) : undefined,
          },
        );

        const remaining = await getUnmappedDeviceUsersFromRawLogs(companyId, {
          startDate: start,
          endDate: end,
          limit: 200,
        });
        const rawLogStats = await getRawLogStats(companyId);

        res.json({
          success: true,
          range: {
            startDate: start.toISOString(),
            endDate: end.toISOString(),
          },
          reprocess: {
            total: result.total,
            successful: result.successful,
            failed: result.failed,
            duplicates: result.duplicates,
          },
          remainingNoEmployeeMappingInRange: remaining.length,
          rawLogStats,
        });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // ============================================================================
  // RECONCILIATION ENDPOINTS
  // ============================================================================

  // Get recent reconciliation reports
  app.get(
    "/api/admin/reconciliation/reports",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(403)
            .json({ error: "User not associated with a company" });
        }

        const { getRecentReconciliationReports } =
          await import("./services/attendance-reconciliation");
        const limit = parseInt(req.query.limit as string) || 10;
        const reports = await getRecentReconciliationReports(companyId, limit);

        res.json({ reports });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Get mismatch summary for dashboard
  app.get(
    "/api/admin/reconciliation/summary",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(403)
            .json({ error: "User not associated with a company" });
        }

        const { getMismatchSummary } =
          await import("./services/attendance-reconciliation");
        const summary = await getMismatchSummary(companyId);

        res.json(summary);
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Manually trigger reconciliation (admin only)
  app.post(
    "/api/admin/reconciliation/run",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        const userId = req.user?.id;

        if (!companyId || !userId) {
          return res
            .status(403)
            .json({ error: "User not associated with a company" });
        }

        // Check admin access
        const isAdmin = await hasAdminAccess(userId);
        if (!isAdmin) {
          return res.status(403).json({ error: "Admin access required" });
        }

        const { daysBack = 7, autoFix = false } = req.body;

        const { runReconciliation } =
          await import("./services/attendance-reconciliation");
        const report = await runReconciliation(companyId, daysBack, autoFix);

        res.json({
          message: "Reconciliation completed",
          report,
        });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Reprocess raw logs for a specific device (admin only)
  app.post(
    "/api/admin/reprocess/device/:id",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        const userId = req.user?.id;
        if (!companyId || !userId) {
          return res
            .status(403)
            .json({ error: "User not associated with a company" });
        }

        const isAdmin = await hasAdminAccess(userId);
        if (!isAdmin) {
          return res.status(403).json({ error: "Admin access required" });
        }

        const deviceId = parseInt(req.params.id, 10);
        if (Number.isNaN(deviceId)) {
          return res.status(400).json({ error: "Invalid device id" });
        }

        const device = await storage.getBiometricDevice(deviceId, companyId);
        if (!device) {
          return res.status(404).json({ error: "Device not found" });
        }

        const { reprocessRawLogs } =
          await import("./services/unified-punch-ingestion");
        const result = await reprocessRawLogs(companyId, {
          deviceId: String(device.deviceId || deviceId),
        });

        res.json({
          success: true,
          deviceId,
          total: result.total,
          successful: result.successful,
          failed: result.failed,
          duplicates: result.duplicates,
        });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Rebuild attendance views from raw logs (admin only)
  app.post(
    "/api/admin/attendance/rebuild",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        const userId = req.user?.id;
        if (!companyId || !userId) {
          return res
            .status(403)
            .json({ error: "User not associated with a company" });
        }

        const isAdmin = await hasAdminAccess(userId);
        if (!isAdmin) {
          return res.status(403).json({ error: "Admin access required" });
        }

        const deviceId = req.body?.deviceId
          ? String(req.body.deviceId)
          : undefined;
        const { rebuildAttendanceFromRawLogs } =
          await import("./services/unified-punch-ingestion");

        const result = await rebuildAttendanceFromRawLogs(companyId, {
          deviceId,
        });

        res.json({
          success: true,
          deviceId: deviceId || null,
          total: result.total,
          successful: result.successful,
          failed: result.failed,
          duplicates: result.duplicates,
        });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Reprocess recent raw logs (admin only)
  app.post(
    "/api/admin/attendance/reprocess",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        const userId = req.user?.id;
        if (!companyId || !userId) {
          return res
            .status(403)
            .json({ error: "User not associated with a company" });
        }

        const isAdmin = await hasAdminAccess(userId);
        if (!isAdmin) {
          return res.status(403).json({ error: "Admin access required" });
        }

        const daysBackRaw = req.body?.daysBack;
        const deviceId = req.body?.deviceId
          ? String(req.body.deviceId)
          : undefined;
        const daysBack = Number.isFinite(daysBackRaw)
          ? Math.max(1, Math.min(90, Number(daysBackRaw)))
          : 7;

        const { reprocessLastNDays } =
          await import("./services/unified-punch-ingestion");
        const result = await reprocessLastNDays(companyId, daysBack, {
          deviceId,
        });

        res.json({
          success: true,
          deviceId: deviceId || null,
          daysBack,
          total: result.total,
          successful: result.successful,
          failed: result.failed,
          duplicates: result.duplicates,
        });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Deduplicate attendance days (admin only)
  // Merges multiple records that share the same employee+calendar-date (in company timezone)
  app.post(
    "/api/admin/attendance/dedup",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        const userId = req.user?.id;
        if (!companyId || !userId) {
          return res
            .status(403)
            .json({ error: "User not associated with a company" });
        }

        const isAdmin = await hasAdminAccess(userId);
        if (!isAdmin) {
          return res.status(403).json({ error: "Admin access required" });
        }

        const { AttendanceDayModel } =
          await import("./models/attendance-engine");
        const { formatInTimeZone, fromZonedTime } = await import("date-fns-tz");

        const settings = await storage.getCompanySettings(companyId);
        const tz = settings?.timezone || "UTC";

        // Load all attendance days for this company
        const allDays = await AttendanceDayModel.find({ companyId }).lean();

        // Group by employeeId + calendar date in company timezone
        const groups = new Map<string, any[]>();
        for (const day of allDays) {
          const calendarDate = formatInTimeZone(
            new Date(day.workDate),
            tz,
            "yyyy-MM-dd",
          );
          const key = `${day.employeeId}-${calendarDate}`;
          if (!groups.has(key)) groups.set(key, []);
          groups.get(key)!.push(day);
        }

        let deletedCount = 0;
        let normalizedCount = 0;
        let duplicateGroupsFixed = 0;

        for (const [key, records] of groups.entries()) {
          if (records.length <= 1) continue;

          // Sort: prefer records with clockOut, then by updatedAt desc (most recent)
          records.sort((a, b) => {
            const aComplete = a.clockOut ? 1 : 0;
            const bComplete = b.clockOut ? 1 : 0;
            if (bComplete !== aComplete) return bComplete - aComplete;
            return (
              new Date(b.updatedAt ?? 0).getTime() -
              new Date(a.updatedAt ?? 0).getTime()
            );
          });

          const [best, ...rest] = records;

          // Delete all but the best record
          const idsToDelete = rest.map((r: any) => r._id);
          await AttendanceDayModel.deleteMany({ _id: { $in: idsToDelete } });
          deletedCount += idsToDelete.length;
          duplicateGroupsFixed++;

          // Normalize the best record's workDate to timezone-aware midnight
          // Derive calendar date from the group key (format: "employeeId-YYYY-MM-DD")
          const calendarDateStr = key.substring(key.indexOf("-") + 1);
          const normalizedWorkDate = fromZonedTime(
            `${calendarDateStr}T00:00:00`,
            tz,
          );

          const bestWorkDateMs = new Date(best.workDate).getTime();
          if (Math.abs(bestWorkDateMs - normalizedWorkDate.getTime()) > 1000) {
            // workDate differs by more than 1 second — normalize it
            await AttendanceDayModel.updateOne(
              { _id: best._id },
              { $set: { workDate: normalizedWorkDate, updatedAt: new Date() } },
            );
            normalizedCount++;
          }
        }

        res.json({
          success: true,
          duplicateGroupsFixed,
          recordsDeleted: deletedCount,
          workDatesNormalized: normalizedCount,
        });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  app.post(
    "/api/admin/attendance/fix-timezone-offset",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) return res.status(403).json({ error: "Unauthorized" });

        // 1. Identify raw records with the MST offset
        const mongoose = await import("mongoose");
        const AttendanceDayModel = mongoose.model("AttendanceDay");

        const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;

        // Find logs specifically from the "bad" timezone
        const affectedLogs = await RawAttendanceLogModel.find({
          companyId,
          "rawPayload.recordTime": { $regex: /GMT-0700/ },
          employeeId: { $ne: null },
        }).lean();

        if (affectedLogs.length === 0) {
          return res.json({
            success: true,
            message: "No records found with GMT-7 offset.",
          });
        }

        // 2. Group by employee and date to minimize DB calls
        const updates = new Map<string, { employeeId: number; date: string }>();
        affectedLogs.forEach((log) => {
          const dateStr = new Date(log.punchTimeUTC)
            .toISOString()
            .split("T")[0];
          const key = `${log.employeeId}_${dateStr}`;
          updates.set(key, {
            employeeId: log.employeeId as number,
            date: dateStr,
          });
        });

        let modifiedCount = 0;

        // 3. Apply the +12 hour shift
        for (const [_, info] of updates) {
          const start = new Date(`${info.date}T00:00:00.000Z`);
          const end = new Date(`${info.date}T23:59:59.999Z`);

          const result = await AttendanceDayModel.updateMany(
            {
              companyId,
              employeeId: info.employeeId,
              clockIn: { $gte: start, $lte: end },
              isLocked: false,
              "flags.tzFixed": { $ne: true }, // Avoid double-correcting
            },
            [
              {
                $set: {
                  clockIn: { $add: ["$clockIn", TWELVE_HOURS_MS] },
                  clockOut: {
                    $cond: [
                      { $gt: ["$clockOut", null] },
                      { $add: ["$clockOut", TWELVE_HOURS_MS] },
                      "$clockOut",
                    ],
                  },
                  lastPunchAt: {
                    $cond: [
                      { $gt: ["$clockOut", null] },
                      { $add: ["$clockOut", TWELVE_HOURS_MS] },
                      { $add: ["$clockIn", TWELVE_HOURS_MS] },
                    ],
                  },
                  "flags.tzFixed": true,
                  "flags.originalTZ": "MST",
                  updatedAt: new Date(),
                },
              },
            ],
          );
          modifiedCount += result.modifiedCount;
        }

        res.json({
          success: true,
          message: `Correction complete. Fixed ${modifiedCount} daily records.`,
          affectedRawLogs: affectedLogs,
          daysUpdated: updates.size,
        });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // ============================================================================
  // EMPLOYEE SCHEMA MIGRATION
  // ============================================================================

  // Normalizes old-format employee documents to the current schema:
  //   - Adds hireDate, overtimeHourlyRate, overtimeEligible, isExemptEmployee where missing
  //   - Uppercases salaryType ("monthly" → "MONTHLY")
  //   - Removes legacy bitrix24Id field
  // Idempotent — safe to run multiple times.
  app.post(
    "/api/admin/employees/migrate-schema",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        const userId = req.user?.id;
        if (!companyId || !userId) {
          return res
            .status(403)
            .json({ error: "User not associated with a company" });
        }

        const isAdmin = await hasAdminAccess(userId);
        if (!isAdmin) {
          return res.status(403).json({ error: "Admin access required" });
        }

        const mongoose = await import("mongoose");
        const EmployeeModel = mongoose.model("Employee");

        // 1. Set missing fields and normalize salaryType to UPPERCASE in one pass.
        //    Aggregation pipeline update ($set with $ifNull / $toUpper) — no document
        //    round-trips needed; MongoDB only marks a document modified if a value changes.
        const setResult = await EmployeeModel.updateMany({ companyId }, [
          {
            $set: {
              hireDate: { $ifNull: ["$hireDate", null] },
              overtimeHourlyRate: { $ifNull: ["$overtimeHourlyRate", null] },
              overtimeEligible: { $ifNull: ["$overtimeEligible", false] },
              isExemptEmployee: { $ifNull: ["$isExemptEmployee", false] },
              salaryType: {
                $toUpper: { $ifNull: ["$salaryType", "MONTHLY"] },
              },
              updatedAt: "$$NOW",
            },
          },
        ] as any);

        // 2. Remove legacy bitrix24Id only from documents that still have it.
        const unsetResult = await EmployeeModel.updateMany(
          { companyId, bitrix24Id: { $exists: true } },
          { $unset: { bitrix24Id: "" } },
        );

        res.json({
          success: true,
          documentsUpdated: setResult.modifiedCount,
          bitrix24IdRemoved: unsetResult.modifiedCount,
        });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // ============================================================================
  // REJECTION DASHBOARD & ALERTS ENDPOINTS
  // ============================================================================

  // Get rejected punches
  app.get("/api/admin/rejections", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      if (!companyId) {
        return res
          .status(403)
          .json({ error: "User not associated with a company" });
      }

      const { getRejectedPunches } =
        await import("./services/punch-rejection-dashboard");

      const hoursBack = parseInt(req.query.hoursBack as string) || 24;
      const limit = parseInt(req.query.limit as string) || 100;
      const reason = req.query.reason as string | undefined;

      const rejections = await getRejectedPunches(companyId, {
        hoursBack,
        limit,
        reason,
      });

      res.json({ rejections });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Get rejection statistics
  app.get(
    "/api/admin/rejections/stats",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(403)
            .json({ error: "User not associated with a company" });
        }

        const { getRejectionStats } =
          await import("./services/punch-rejection-dashboard");

        const hoursBack = parseInt(req.query.hoursBack as string) || 24;
        const stats = await getRejectionStats(companyId, hoursBack);

        res.json(stats);
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Get recent alerts
  app.get("/api/admin/alerts", isAuthenticated, async (req: any, res) => {
    try {
      const companyId = req.user?.companyId;
      if (!companyId) {
        return res
          .status(403)
          .json({ error: "User not associated with a company" });
      }

      const { getRecentAlerts } =
        await import("./services/punch-rejection-dashboard");

      const limit = parseInt(req.query.limit as string) || 50;
      const alerts = await getRecentAlerts(companyId, limit);

      res.json({ alerts });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Acknowledge an alert
  app.post(
    "/api/admin/alerts/:alertId/acknowledge",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const companyId = req.user?.companyId;
        if (!companyId) {
          return res
            .status(403)
            .json({ error: "User not associated with a company" });
        }

        const { alertId } = req.params;
        const { acknowledgeAlert } =
          await import("./services/punch-rejection-dashboard");

        const success = await acknowledgeAlert(alertId);

        if (success) {
          res.json({ success: true, message: "Alert acknowledged" });
        } else {
          res.status(404).json({ error: "Alert not found" });
        }
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Invitation acceptance endpoint (public, no auth required)
  app.get("/api/invitations/:token", async (req: any, res) => {
    try {
      const { token } = req.params;
      const user = await storage.getUserByInvitationToken(token);

      if (!user) {
        return res.status(404).json({ error: "Invalid invitation token" });
      }

      if (user.invitationAccepted) {
        return res
          .status(400)
          .json({ error: "Invitation has already been accepted" });
      }

      if (
        user.invitationExpires &&
        new Date(user.invitationExpires) < new Date()
      ) {
        return res.status(400).json({ error: "Invitation has expired" });
      }

      // Return user info (without sensitive data) for the acceptance form
      res.json({
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        expiresAt: user.invitationExpires,
      });
    } catch (error: any) {
      console.error("Error fetching invitation:", error);
      res
        .status(500)
        .json({ error: error.message || "Failed to fetch invitation" });
    }
  });

  app.post("/api/invitations/:token/accept", async (req: any, res) => {
    try {
      const { token } = req.params;
      const { password } = req.body;

      if (!password || password.length < 8) {
        return res.status(400).json({
          error: "Password is required and must be at least 8 characters",
        });
      }

      const user = await storage.acceptInvitation(token, password);

      // Create session for the new user (include companyId for multi-tenancy)
      const userSession = {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        companyId: user.companyId, // Include companyId in session for multi-tenancy
        expires_at: Date.now() + 7 * 24 * 60 * 60 * 1000, // 7 days from now
      };

      req.login(userSession, (err: any) => {
        if (err) {
          console.error("Login error:", err);
          return res.status(500).json({ error: "Failed to create session" });
        }

        // Remove password from response
        const { password: _, ...userWithoutPassword } = user;
        res.json({
          message: "Invitation accepted successfully",
          user: userWithoutPassword,
        });
      });
    } catch (error: any) {
      console.error("Error accepting invitation:", error);
      res
        .status(400)
        .json({ error: error.message || "Failed to accept invitation" });
    }
  });

  // Optional: allow users to decline an invitation (marks status as declined)
  app.post("/api/invitations/:token/decline", async (req: any, res) => {
    try {
      const { token } = req.params;
      const user = await storage.getUserByInvitationToken(token);
      if (!user) {
        return res.status(404).json({ error: "Invalid invitation token" });
      }

      if (user.invitationAccepted) {
        return res
          .status(400)
          .json({ error: "Invitation has already been accepted" });
      }

      // Mark invitation as declined by clearing token and expiry
      const updated = await storage.updateUser(user.id, {
        invitationToken: undefined,
        invitationExpires: undefined,
        invitationAccepted: false,
      } as any);

      res.json({
        message: "Invitation declined successfully",
        user: decorateUserWithInvitation(updated),
      });
    } catch (error: any) {
      console.error("Error declining invitation:", error);
      res
        .status(400)
        .json({ error: error.message || "Failed to decline invitation" });
    }
  });

  // Test email endpoint (for testing email service connection)
  app.post("/api/test-email", async (req: any, res) => {
    try {
      const { email } = req.body;
      const testEmail = email || "test@example.com";

      console.log("Sending test email to:", testEmail);

      await emailService.sendEmail({
        to: testEmail,
        subject: "Test Email from StaffSynth",
        html: `
          <!DOCTYPE html>
          <html>
            <head>
              <meta charset="utf-8">
              <meta name="viewport" content="width=device-width, initial-scale=1.0">
              <title>Test Email</title>
            </head>
            <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
              <div style="background: linear-gradient(135deg, #1e3a5f 0%, #3b82f6 100%); padding: 30px; text-align: center; border-radius: 8px 8px 0 0;">
                <h1 style="color: white; margin: 0;">StaffSynth</h1>
              </div>
              <div style="background: #ffffff; padding: 30px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 8px 8px;">
                <h2 style="color: #1e3a5f; margin-top: 0;">Test Email</h2>
                <p>This is a test email to verify that your email service configuration is working correctly.</p>
                <p>If you received this email, your email service is properly configured! ✅</p>
                <p style="color: #6b7280; font-size: 12px; margin-top: 30px;">
                  Sent at: ${new Date().toLocaleString()}
                </p>
              </div>
            </body>
          </html>
        `,
        text: `Test Email from StaffSynth\n\nThis is a test email to verify that your email service configuration is working correctly.\n\nIf you received this email, your email service is properly configured!\n\nSent at: ${new Date().toLocaleString()}`,
      });

      res.json({
        success: true,
        message: "Test email sent successfully! Check your inbox.",
        email: testEmail,
      });
    } catch (error: any) {
      console.error("Error sending test email:", error);
      res.status(500).json({
        success: false,
        error: error.message || "Failed to send test email",
        message: "Check your SMTP configuration in .env file",
      });
    }
  });

  // ============================================================================
  // LEAVE POLICY MANAGEMENT (Admin Only)
  // ============================================================================

  // Get all leave policies for company
  app.get("/api/leave-policies", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.id || req.user?.claims?.sub;
      if (!(await hasAdminAccess(userId))) {
        return res.status(403).json({ error: "Admin access required" });
      }
      const companyId = req.user?.companyId;
      if (!companyId)
        return res.status(400).json({ error: "No company associated" });

      const policies = await storage.getLeavePolicies(companyId);
      res.json(policies);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Create leave policy
  app.post("/api/leave-policies", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.id || req.user?.claims?.sub;
      if (!(await hasAdminAccess(userId))) {
        return res.status(403).json({ error: "Admin access required" });
      }
      const companyId = req.user?.companyId;
      if (!companyId)
        return res.status(400).json({ error: "No company associated" });

      const {
        name,
        leaveTypeId,
        methodType,
        accrualFrequency,
        accrualRate,
        maxDaysPerYear,
        accrualCap,
        carryOverType,
        carryOverValue,
        carryOverCap,
        proRataEnabled,
        allowNegativeBalance,
        negativeBalanceLimit,
        isActive,
      } = req.body;

      if (!name || !leaveTypeId || !methodType) {
        return res
          .status(400)
          .json({ error: "name, leaveTypeId, and methodType are required" });
      }

      const policy = await storage.createLeavePolicy({
        companyId,
        name,
        leaveTypeId,
        methodType,
        accrualFrequency,
        accrualRate,
        maxDaysPerYear,
        accrualCap,
        carryOverType,
        carryOverValue,
        carryOverCap,
        proRataEnabled,
        allowNegativeBalance,
        negativeBalanceLimit,
        isActive: isActive !== undefined ? isActive : true,
      });

      // Audit log
      await storage.createLeaveSettingsAuditLog({
        companyId,
        action: "create",
        entityType: "leave_policy",
        entityId: policy.id,
        after: policy,
        changedBy: userId,
      });

      res.status(201).json(policy);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Update leave policy
  app.patch(
    "/api/leave-policies/:id",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const userId = req.user?.id || req.user?.claims?.sub;
        if (!(await hasAdminAccess(userId))) {
          return res.status(403).json({ error: "Admin access required" });
        }
        const companyId = req.user?.companyId;
        if (!companyId)
          return res.status(400).json({ error: "No company associated" });

        const id = parseInt(req.params.id, 10);
        const before = await storage.getLeavePolicy(id, companyId);

        const updated = await storage.updateLeavePolicy(
          id,
          companyId,
          req.body,
        );

        // Audit log
        await storage.createLeaveSettingsAuditLog({
          companyId,
          action: "update",
          entityType: "leave_policy",
          entityId: id,
          before,
          after: updated,
          changedBy: userId,
        });

        res.json(updated);
      } catch (error: any) {
        res.status(400).json({ error: error.message });
      }
    },
  );

  // Delete leave policy
  app.delete(
    "/api/leave-policies/:id",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const userId = req.user?.id || req.user?.claims?.sub;
        if (!(await hasAdminAccess(userId))) {
          return res.status(403).json({ error: "Admin access required" });
        }
        const companyId = req.user?.companyId;
        if (!companyId)
          return res.status(400).json({ error: "No company associated" });

        const id = parseInt(req.params.id, 10);
        const before = await storage.getLeavePolicy(id, companyId);
        await storage.deleteLeavePolicy(id, companyId);

        // Audit log
        await storage.createLeaveSettingsAuditLog({
          companyId,
          action: "delete",
          entityType: "leave_policy",
          entityId: id,
          before,
          changedBy: userId,
        });

        res.json({ success: true });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Get leave settings audit log
  app.get(
    "/api/leave-settings-audit",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const userId = req.user?.id || req.user?.claims?.sub;
        if (!(await hasAdminAccess(userId))) {
          return res.status(403).json({ error: "Admin access required" });
        }
        const companyId = req.user?.companyId;
        if (!companyId)
          return res.status(400).json({ error: "No company associated" });

        const { entityType, entityId, action } = req.query;
        const logs = await storage.getLeaveSettingsAuditLogs(companyId, {
          entityType: entityType as string,
          entityId: entityId ? parseInt(entityId as string, 10) : undefined,
          action: action as string,
        });
        res.json(logs);
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // ============================================================================
  // ADMIN LEAVE REQUEST MANAGEMENT
  // ============================================================================

  // Get all leave requests for the company (admin)
  app.get(
    "/api/admin/leave-requests",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const userId = req.user?.id || req.user?.claims?.sub;
        if (!(await hasAdminAccess(userId))) {
          return res.status(403).json({ error: "Admin access required" });
        }
        const companyId = req.user?.companyId;
        if (!companyId)
          return res.status(400).json({ error: "No company associated" });

        const { status, employeeId, startDate, endDate } = req.query;
        let leaves = await storage.getEmployeeLeaves(
          companyId,
          employeeId ? parseInt(employeeId as string, 10) : undefined,
          startDate ? new Date(startDate as string) : undefined,
          endDate ? new Date(endDate as string) : undefined,
        );

        if (status) {
          leaves = leaves.filter((l: any) => l.status === status);
        }

        // Enrich with employee names
        const enriched = await Promise.all(
          leaves.map(async (leave: any) => {
            const employee = await storage.getEmployee(
              leave.employeeId,
              companyId,
            );
            return {
              ...leave,
              employeeName: employee
                ? `${employee.firstName || ""} ${employee.lastName || ""}`.trim()
                : `Employee #${leave.employeeId}`,
            };
          }),
        );

        res.json(enriched);
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Approve/Reject leave request (admin)
  app.patch(
    "/api/admin/leave-requests/:id/status",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const userId = req.user?.id || req.user?.claims?.sub;
        if (!(await hasAdminAccess(userId))) {
          return res.status(403).json({ error: "Admin access required" });
        }
        const companyId = req.user?.companyId;
        if (!companyId)
          return res.status(400).json({ error: "No company associated" });

        const id = parseInt(req.params.id, 10);
        const { status, rejectedReason } = req.body;

        if (!["approved", "rejected"].includes(status)) {
          return res
            .status(400)
            .json({ error: "Status must be 'approved' or 'rejected'" });
        }

        // Get current leave request
        const existingLeaves = await storage.getEmployeeLeaves(companyId);
        const existing = existingLeaves.find((l: any) => l.id === id);
        if (!existing) {
          return res.status(404).json({ error: "Leave request not found" });
        }

        if (existing.status !== "pending") {
          return res.status(400).json({
            error: `Cannot change status from '${existing.status}' to '${status}'`,
          });
        }

        const updateData: any = {
          status,
          approvedBy: userId,
          approvedAt: new Date(),
        };

        if (status === "rejected" && rejectedReason) {
          updateData.rejectedReason = rejectedReason;
        }

        // If approving, deduct from balance
        if (status === "approved" && existing.leaveTypeId) {
          const { leaveBalanceService } =
            await import("./services/leave-balance-service");
          const dayCalc = await leaveBalanceService.calculateWorkingDays(
            new Date(existing.startDate),
            new Date(existing.endDate),
            companyId,
            existing.halfDayType ? true : false,
          );
          updateData.totalDays = dayCalc.workingDays;

          await leaveBalanceService.deductBalance(
            existing.employeeId,
            companyId,
            existing.leaveTypeId,
            dayCalc.workingDays,
            new Date(existing.startDate).getFullYear(),
          );
        }

        const updated = await storage.updateEmployeeLeave(
          id,
          companyId,
          updateData,
        );

        res.json(updated);
      } catch (error: any) {
        res.status(400).json({ error: error.message });
      }
    },
  );

  // Admin: Get leave balances for all employees or filtered
  app.get(
    "/api/admin/leave-balances",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const userId = req.user?.id || req.user?.claims?.sub;
        if (!(await hasAdminAccess(userId))) {
          return res.status(403).json({ error: "Admin access required" });
        }
        const companyId = req.user?.companyId;
        if (!companyId)
          return res.status(400).json({ error: "No company associated" });

        const { employeeId, leaveTypeId, year } = req.query;
        const balances = await storage.getLeaveBalances(companyId, {
          employeeId: employeeId
            ? parseInt(employeeId as string, 10)
            : undefined,
          leaveTypeId: leaveTypeId
            ? parseInt(leaveTypeId as string, 10)
            : undefined,
          year: year ? parseInt(year as string, 10) : new Date().getFullYear(),
        });

        res.json(balances);
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Admin: Adjust leave balance manually
  app.post(
    "/api/admin/leave-balances/adjust",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const userId = req.user?.id || req.user?.claims?.sub;
        if (!(await hasAdminAccess(userId))) {
          return res.status(403).json({ error: "Admin access required" });
        }
        const companyId = req.user?.companyId;
        if (!companyId)
          return res.status(400).json({ error: "No company associated" });

        const { employeeId, leaveTypeId, year, adjustment, reason } = req.body;
        if (!employeeId || !leaveTypeId || adjustment === undefined) {
          return res.status(400).json({
            error: "employeeId, leaveTypeId, and adjustment are required",
          });
        }

        const targetYear = year || new Date().getFullYear();
        const balance = await storage.getLeaveBalanceForEmployee(
          employeeId,
          companyId,
          leaveTypeId,
          targetYear,
        );

        let updated;
        if (balance) {
          updated = await storage.updateLeaveBalance(balance.id, companyId, {
            adjustment: (balance.adjustment || 0) + adjustment,
          });
        } else {
          updated = await storage.createLeaveBalance({
            employeeId,
            companyId,
            leaveTypeId,
            year: targetYear,
            totalAccrued: 0,
            frontLoadedAmount: 0,
            used: 0,
            carriedOver: 0,
            forfeited: 0,
            adjustment: adjustment,
            lastAccrualDate: null,
          });
        }

        // Audit log
        await storage.createLeaveSettingsAuditLog({
          companyId,
          action: "adjust_balance",
          entityType: "leave_balance",
          entityId: updated.id,
          before: balance || null,
          after: updated,
          changedBy: userId,
          notes:
            reason ||
            `Manual adjustment: ${adjustment > 0 ? "+" : ""}${adjustment} days`,
        });

        res.json(updated);
      } catch (error: any) {
        res.status(400).json({ error: error.message });
      }
    },
  );

  // ============================================================================
  // EMPLOYEE SELF-SERVICE ROUTES (/api/my/*)
  // ============================================================================

  // Helper: Get employee ID from authenticated user
  async function getEmployeeIdForUser(
    req: any,
  ): Promise<{ employeeId: number; companyId: string } | null> {
    const user = await storage.getUser(req.user?.id || req.user?.claims?.sub);
    if (!user || !user.companyId) return null;

    // If user has a linked employeeId
    if (user.employeeId) {
      return { employeeId: user.employeeId, companyId: user.companyId };
    }

    // Try to find employee by email match
    const employees = await storage.getEmployees(user.companyId);
    const match = employees.find(
      (e: any) =>
        e.email &&
        user.email &&
        e.email.toLowerCase() === user.email.toLowerCase(),
    );
    if (match) {
      return { employeeId: match.id, companyId: user.companyId };
    }

    return null;
  }

  // Get my profile (employee view)
  app.get("/api/my/profile", isAuthenticated, async (req: any, res) => {
    try {
      const link = await getEmployeeIdForUser(req);
      if (!link)
        return res
          .status(404)
          .json({ error: "No employee profile linked to your account" });

      const employee = await storage.getEmployee(
        link.employeeId,
        link.companyId,
      );
      if (!employee)
        return res.status(404).json({ error: "Employee not found" });

      // Return sanitized employee profile (no sensitive admin fields)
      res.json({
        id: employee.id,
        employeeId: (employee as any).employeeId,
        firstName: employee.firstName,
        lastName: employee.lastName,
        email: (employee as any).email,
        department: (employee as any).department,
        designation: (employee as any).designation,
        hireDate: (employee as any).hireDate,
        companyId: employee.companyId,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Get my attendance records
  app.get("/api/my/attendance", isAuthenticated, async (req: any, res) => {
    try {
      const link = await getEmployeeIdForUser(req);
      if (!link)
        return res.status(403).json({ error: "No employee profile linked" });

      const { startDate, endDate, month, year } = req.query;

      let start: Date, end: Date;
      if (startDate && endDate) {
        start = new Date(startDate as string);
        end = new Date(endDate as string);
      } else if (month && year) {
        const m = parseInt(month as string, 10) - 1;
        const y = parseInt(year as string, 10);
        start = new Date(y, m, 1);
        end = new Date(y, m + 1, 0); // Last day of month
      } else {
        // Default: current month
        const now = new Date();
        start = new Date(now.getFullYear(), now.getMonth(), 1);
        end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      }

      const attendanceDays = await storage.getAttendanceDays(
        link.companyId,
        link.employeeId,
        start,
        end,
      );

      res.json(attendanceDays);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Get my leave balance summary
  app.get("/api/my/leave-balance", isAuthenticated, async (req: any, res) => {
    try {
      const link = await getEmployeeIdForUser(req);
      if (!link)
        return res.status(403).json({ error: "No employee profile linked" });

      const year = req.query.year
        ? parseInt(req.query.year as string, 10)
        : new Date().getFullYear();

      const { leaveBalanceService } =
        await import("./services/leave-balance-service");
      const summary = await leaveBalanceService.getEmployeeBalanceSummary(
        link.employeeId,
        link.companyId,
        year,
      );

      res.json(summary);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Get my leave requests
  app.get("/api/my/leave-requests", isAuthenticated, async (req: any, res) => {
    try {
      const link = await getEmployeeIdForUser(req);
      if (!link)
        return res.status(403).json({ error: "No employee profile linked" });

      const { status, year } = req.query;
      let startDate: Date | undefined;
      let endDate: Date | undefined;

      if (year) {
        const y = parseInt(year as string, 10);
        startDate = new Date(y, 0, 1);
        endDate = new Date(y, 11, 31);
      }

      let leaves = await storage.getEmployeeLeaves(
        link.companyId,
        link.employeeId,
        startDate,
        endDate,
      );

      if (status) {
        leaves = leaves.filter((l: any) => l.status === status);
      }

      res.json(leaves);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Submit a new leave request (employee)
  app.post("/api/my/leave-requests", isAuthenticated, async (req: any, res) => {
    try {
      const link = await getEmployeeIdForUser(req);
      if (!link)
        return res.status(403).json({ error: "No employee profile linked" });

      const userId = req.user?.id || req.user?.claims?.sub;
      const { leaveTypeId, startDate, endDate, halfDayType, notes } = req.body;

      if (!leaveTypeId || !startDate || !endDate) {
        return res
          .status(400)
          .json({ error: "leaveTypeId, startDate, and endDate are required" });
      }

      const start = new Date(startDate);
      const end = new Date(endDate);

      if (start > end) {
        return res
          .status(400)
          .json({ error: "Start date must be before end date" });
      }

      // Check balance
      const { leaveBalanceService } =
        await import("./services/leave-balance-service");
      const balanceCheck = await leaveBalanceService.checkBalance(
        link.employeeId,
        link.companyId,
        leaveTypeId,
        start,
        end,
        !!halfDayType,
      );

      if (!balanceCheck.hasBalance) {
        return res.status(400).json({
          error: "Insufficient leave balance",
          available: balanceCheck.available,
          requested: balanceCheck.requested,
          shortfall: balanceCheck.shortfall,
        });
      }

      // Calculate working days
      const dayCalc = await leaveBalanceService.calculateWorkingDays(
        start,
        end,
        link.companyId,
        !!halfDayType,
      );

      // Check if leave type requires approval
      const leaveTypes = await storage.getLeaveTypes(link.companyId);
      const leaveType = leaveTypes.find((lt: any) => lt.id === leaveTypeId);
      const requiresApproval = leaveType?.requiresApproval !== false;

      const leave = await storage.createEmployeeLeave({
        employeeId: link.employeeId,
        companyId: link.companyId,
        startDate: start,
        endDate: end,
        type: "leave",
        status: requiresApproval ? "pending" : "approved",
        leaveTypeId,
        requestedBy: userId,
        halfDayType: halfDayType || null,
        totalDays: dayCalc.workingDays,
        notes: notes || null,
      });

      // If auto-approved (no approval needed), deduct balance immediately
      if (!requiresApproval) {
        await leaveBalanceService.deductBalance(
          link.employeeId,
          link.companyId,
          leaveTypeId,
          dayCalc.workingDays,
          start.getFullYear(),
        );
      }

      res.status(201).json(leave);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Cancel my leave request (only if pending)
  app.delete(
    "/api/my/leave-requests/:id",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const link = await getEmployeeIdForUser(req);
        if (!link)
          return res.status(403).json({ error: "No employee profile linked" });

        const id = parseInt(req.params.id, 10);

        // Get the leave to verify ownership
        const leaves = await storage.getEmployeeLeaves(
          link.companyId,
          link.employeeId,
        );
        const leave = leaves.find((l: any) => l.id === id);

        if (!leave) {
          return res.status(404).json({ error: "Leave request not found" });
        }

        if (leave.status !== "pending") {
          return res
            .status(400)
            .json({ error: "Can only cancel pending leave requests" });
        }

        await storage.deleteEmployeeLeave(id, link.companyId);
        res.json({ success: true });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Get my payroll history
  app.get("/api/my/payroll", isAuthenticated, async (req: any, res) => {
    try {
      const link = await getEmployeeIdForUser(req);
      if (!link)
        return res.status(403).json({ error: "No employee profile linked" });

      const { year } = req.query;

      // Get payroll entries for this employee
      const payrollEntries = await storage.getPayrollEntriesByEmployee(
        link.employeeId,
        link.companyId,
      );

      if (payrollEntries && payrollEntries.length > 0) {
        let filtered = payrollEntries;
        if (year) {
          const y = parseInt(year as string, 10);
          filtered = payrollEntries.filter((entry: any) => {
            const entryDate = new Date(entry.createdAt || entry.calculatedAt);
            return entryDate.getFullYear() === y;
          });
        }

        // Enrich with period info
        const enriched = await Promise.all(
          filtered.map(async (entry: any) => {
            const period = await storage.getPayrollPeriod(
              entry.payrollPeriodId,
              link.companyId,
            );
            return {
              id: entry.id,
              periodStart: period?.periodStart,
              periodEnd: period?.periodEnd,
              periodStatus: period?.status,
              baseSalary: entry.baseSalary,
              grossPay: entry.grossPay,
              netPay: entry.netPay,
              regularPay: entry.regularPay,
              overtimePay: entry.overtimePay,
              absentDeduction: entry.absentDeduction,
              loanDeduction: entry.loanDeduction,
              taxDeduction: entry.taxDeduction,
              medicalAllowance: entry.medicalAllowance,
              transportationAllowance: entry.transportationAllowance,
              currency: entry.currency,
              status: entry.status,
              calculatedAt: entry.calculatedAt,
              paidAt: entry.paidAt,
            };
          }),
        );

        return res.json(enriched);
      }

      // Fallback: try legacy payroll records
      const records = await (storage as any).getPayrollRecords?.(
        link.companyId,
      );
      if (records) {
        const myRecords = records.filter(
          (r: any) => r.employeeId === link.employeeId,
        );
        return res.json(myRecords);
      }

      res.json([]);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Generate salary slip PDF
  app.get(
    "/api/my/salary-slip/:entryId/pdf",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const link = await getEmployeeIdForUser(req);
        if (!link)
          return res.status(403).json({ error: "No employee profile linked" });

        const entryId = parseInt(req.params.entryId, 10);

        // Get payroll entry - verify it belongs to this employee
        const payrollEntries = await storage.getPayrollEntriesByEmployee(
          link.employeeId,
          link.companyId,
        );
        const entry = payrollEntries?.find((e: any) => e.id === entryId);

        if (!entry) {
          return res.status(404).json({ error: "Salary slip not found" });
        }

        // Get employee and company info
        const employee = await storage.getEmployee(
          link.employeeId,
          link.companyId,
        );
        const companySettings = await storage.getCompanySettings(
          link.companyId,
        );
        const period = await storage.getPayrollPeriod(
          entry.payrollPeriodId,
          link.companyId,
        );

        // Generate PDF
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const { generateSalarySlipPDF } = require("./services/salary-slip-pdf");
        const pdfBuffer = await generateSalarySlipPDF({
          employee: employee as any,
          entry,
          period,
          companySettings,
          companyId: link.companyId,
        });

        res.setHeader("Content-Type", "application/pdf");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="salary-slip-${entryId}.pdf"`,
        );
        res.send(pdfBuffer);
      } catch (error: any) {
        console.error("Error generating salary slip PDF:", error);
        res.status(500).json({ error: error.message });
      }
    },
  );

  // Get my leave types (available leave types)
  app.get("/api/my/leave-types", isAuthenticated, async (req: any, res) => {
    try {
      const link = await getEmployeeIdForUser(req);
      if (!link)
        return res.status(403).json({ error: "No employee profile linked" });

      const leaveTypes = await storage.getLeaveTypes(link.companyId);
      // Only return active leave types
      const active = leaveTypes.filter((lt: any) => lt.isActive !== false);
      res.json(active);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  const httpServer = createServer(app);
  return httpServer;
}
