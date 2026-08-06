import { Router } from "express";
import { UserController } from "../user/user.controller";
import { CompatController } from "./compat.controller";
import { authMiddleware } from "../../src/middlewares/auth.middleware";
import { tenantIsolationMiddleware } from "../../src/middlewares/tenant.middleware";
import { validateRequest } from "../../src/middlewares/validation.middleware";
import {
  registerSchema,
  loginSchema,
  verifySignupOtpSchema,
  forgotPasswordSchema,
  verifyResetOtpSchema,
  resetPasswordSchema,
  resendAuthOtpSchema,
  changePasswordSchema,
  myAnnouncementsQuerySchema,
  myDirectoryQuerySchema,
  myHolidayQuerySchema,
  myProfileUpdateSchema,
  myTaskCreateSchema,
  myTaskUpdateSchema,
  idParamSchema,
} from "../../src/common/validation";
import { RoleController } from "../role/role.controller";
import { requireAnyPermission, requirePermission, requireSystemRole } from "../../src/middlewares/rbac.middleware";
import { SubscriptionPlanController } from "../subscription-plans/subscription-plan.controller";
import { Role } from "@prisma/client";
import { SubscriptionController } from "../subscriptions/subscription.controller";
import { OnboardingController } from "../onboarding/onboarding.controller";
import { upload, documentUpload } from "../../src/middlewares/upload.middleware";

const router = Router();
const userController = new UserController();
const compat = new CompatController();
const roleController = new RoleController();
const subscriptionPlanController = new SubscriptionPlanController();
const subscriptionController = new SubscriptionController();
const onboardingController = new OnboardingController();

router.post("/auth/signin", validateRequest(loginSchema), (req, res, next) =>
  userController.login(req, res, next),
);
router.post("/auth/signup", validateRequest(registerSchema), (req, res, next) =>
  userController.register(req, res, next),
);
router.post(
  "/auth/verify-signup-otp",
  validateRequest(verifySignupOtpSchema),
  (req, res, next) => userController.verifySignupOtp(req, res, next),
);
router.post(
  "/auth/forgot-password",
  validateRequest(forgotPasswordSchema),
  (req, res, next) => userController.forgotPassword(req, res, next),
);
router.post(
  "/auth/verify-reset-otp",
  validateRequest(verifyResetOtpSchema),
  (req, res, next) => userController.verifyResetOtp(req, res, next),
);
router.post(
  "/auth/reset-password",
  validateRequest(resetPasswordSchema),
  (req, res, next) => userController.resetPassword(req, res, next),
);
router.post(
  "/auth/resend-otp",
  validateRequest(resendAuthOtpSchema),
  (req, res, next) => userController.resendAuthOtp(req, res, next),
);
router.get("/logout", (req, res, next) => userController.logout(req, res, next));
router.post(
  "/auth/change-password",
  authMiddleware,
  tenantIsolationMiddleware,
  validateRequest(changePasswordSchema),
  (req, res, next) => userController.changePassword(req as any, res, next),
);

// Public subscription plan catalog
router.get("/subscription-plans", (req, res, next) =>
  subscriptionPlanController.getAll(req, res, next),
);
router.get("/subscription-plans/default", (req, res, next) =>
  subscriptionPlanController.getDefault(req, res, next),
);
router.get("/subscription-plans/slug/:slug", (req, res, next) =>
  subscriptionPlanController.getBySlug(req, res, next),
);
router.get("/subscription-plans/:id", (req, res, next) =>
  subscriptionPlanController.getById(req, res, next),
);

router.use(authMiddleware);
router.use(tenantIsolationMiddleware);

router.get("/auth/user", (req, res, next) => compat.getAuthUser(req, res, next));
router.get("/stats", requirePermission("dashboard", "view"), (req, res, next) => compat.getStats(req, res, next));
router.get("/settings/timezone", (req, res, next) => compat.getCompanyTimezone(req, res, next));
router.get("/settings/company", requirePermission("settings", "view"), (req, res, next) => compat.getCompanySettings(req, res, next));
router.put("/settings/company", requirePermission("settings", "edit"), (req, res, next) => compat.updateCompanySettings(req, res, next));
router.put("/settings/company/logo", requirePermission("settings", "edit"), (req, res, next) => compat.updateCompanyLogo(req, res, next));

// File uploads (legacy front paths)
router.post(
  "/photos/upload",
  requireAnyPermission([
    { resource: "employees", action: "create" },
    { resource: "employees", action: "edit" },
    { resource: "settings", action: "edit" },
  ]),
  upload.single("file"),
  (req, res, next) => compat.uploadPhoto(req, res, next),
);
router.post(
  "/documents/upload",
  requireAnyPermission([
    { resource: "employees", action: "create" },
    { resource: "employees", action: "edit" },
  ]),
  documentUpload.single("document"),
  (req, res, next) => compat.uploadDocument(req, res, next),
);
router.post("/objects/upload", requirePermission("settings", "edit"), upload.single("file"), (req, res, next) =>
  compat.uploadObject(req, res, next),
);

// Subscriptions
router.get("/subscription/status", (req, res, next) =>
  subscriptionController.getMyStatus(req, res, next),
);
router.post("/subscription/checkout", requirePermission("settings", "manage"), (req, res, next) =>
  subscriptionController.createCheckout(req, res, next),
);
router.post("/subscription/confirm-checkout", requirePermission("settings", "manage"), (req, res, next) =>
  subscriptionController.confirmCheckout(req, res, next),
);
router.post("/subscription/change-plan", requirePermission("settings", "manage"), (req, res, next) =>
  subscriptionController.changePlan(req, res, next),
);
router.post("/subscription/update-seats", requirePermission("settings", "manage"), (req, res, next) =>
  subscriptionController.updateSeats(req, res, next),
);
router.post("/subscription/cancel", requirePermission("settings", "manage"), (req, res, next) =>
  subscriptionController.cancelMySubscription(req, res, next),
);
router.post("/subscription/auto-renew", requirePermission("settings", "manage"), (req, res, next) =>
  subscriptionController.setAutoRenew(req, res, next),
);
router.post("/subscriptions", requireSystemRole(Role.SUPER_ADMIN), (req, res, next) =>
  subscriptionController.create(req, res, next),
);
router.get("/subscriptions/company/:companyId", requirePermission("settings", "view"), (req, res, next) =>
  subscriptionController.getByCompany(req, res, next),
);
router.get("/subscriptions/company/:companyId/all", requirePermission("settings", "view"), (req, res, next) =>
  subscriptionController.getAllByCompany(req, res, next),
);
router.get("/subscriptions/company/:companyId/status", requirePermission("settings", "view"), (req, res, next) =>
  subscriptionController.getCompanyStatus(req, res, next),
);
router.patch("/subscriptions/:id", requirePermission("settings", "manage"), (req, res, next) =>
  subscriptionController.update(req, res, next),
);
router.post("/subscriptions/:id/cancel", requirePermission("settings", "manage"), (req, res, next) =>
  subscriptionController.cancel(req, res, next),
);
router.post("/subscription-plans", requireSystemRole(Role.SUPER_ADMIN), (req, res, next) =>
  subscriptionPlanController.create(req, res, next),
);
router.patch("/subscription-plans/:id", requireSystemRole(Role.SUPER_ADMIN), (req, res, next) =>
  subscriptionPlanController.update(req, res, next),
);
router.delete("/subscription-plans/:id", requireSystemRole(Role.SUPER_ADMIN), (req, res, next) =>
  subscriptionPlanController.delete(req, res, next),
);
router.post("/subscription-plans/initialize", requireSystemRole(Role.SUPER_ADMIN), (req, res, next) =>
  subscriptionPlanController.initialize(req, res, next),
);

// Onboarding wizard
router.get("/onboarding/status", requirePermission("settings", "view"), (req, res, next) =>
  onboardingController.getStatus(req, res, next),
);
router.put("/onboarding/step/:stepNum", requirePermission("settings", "edit"), (req, res, next) =>
  onboardingController.saveStep(req, res, next),
);
router.post("/onboarding/complete", requirePermission("settings", "edit"), (req, res, next) =>
  onboardingController.complete(req, res, next),
);
router.get("/onboarding/holiday-presets", (req, res, next) =>
  onboardingController.getHolidayPresets(req, res, next),
);

router.get("/company-holidays", requirePermission("settings", "view"), (req, res, next) => compat.getCompanyHolidays(req, res, next));
router.post("/company-holidays", requirePermission("settings", "create"), (req, res, next) => compat.createCompanyHoliday(req, res, next));
router.put("/company-holidays/:id", requirePermission("settings", "edit"), (req, res, next) => compat.updateCompanyHoliday(req, res, next));
router.delete("/company-holidays/:id", requirePermission("settings", "delete"), (req, res, next) => compat.deleteCompanyHoliday(req, res, next));
router.get("/biometric-devices", requirePermission("biometric_devices", "view"), (req, res, next) => compat.getBiometricDevices(req, res, next));
router.post("/biometric-devices", requirePermission("biometric_devices", "create"), (req, res, next) => compat.createBiometricDevice(req, res, next));
router.patch("/biometric-devices/:id", requirePermission("biometric_devices", "edit"), (req, res, next) => compat.updateBiometricDevice(req, res, next));
router.delete("/biometric-devices/:id", requirePermission("biometric_devices", "delete"), (req, res, next) => compat.deleteBiometricDevice(req, res, next));
router.post("/biometric-devices/:id/test-connection", requirePermission("biometric_devices", "manage"), (req, res, next) =>
  compat.testDeviceConnection(req, res, next),
);
router.get("/biometric-devices/:id/status", requirePermission("biometric_devices", "view"), (req, res, next) =>
  compat.getBiometricDeviceStatus(req, res, next),
);
router.get("/biometric-devices/:id/sync-logs", requirePermission("biometric_devices", "view"), (req, res, next) =>
  compat.getDeviceSyncLogs(req, res, next),
);
router.get("/biometric-devices/:id/logs/download/csv", requirePermission("biometric_devices", "view"), (req, res, next) =>
  compat.downloadDeviceLogsCsv(req, res, next),
);
router.get("/biometric-devices/:id/logs/download/pdf", requirePermission("biometric_devices", "view"), (req, res, next) =>
  compat.downloadDeviceLogsCsv(req, res, next),
);
router.post("/biometric-devices/:id/logs/upload", requirePermission("biometric_devices", "manage"), (req, res, next) =>
  compat.uploadDeviceLogs(req, res, next),
);
router.post("/biometric-devices/:id/sync-attendance", requirePermission("biometric_devices", "manage"), (req, res, next) =>
  compat.syncDeviceAttendance(req, res, next),
);

router.get("/user/permissions", (req, res, next) => compat.getUserPermissions(req, res, next));

// Legacy permission paths (frontend uses /api/permissions, not /api/roles/permissions)
router.get("/permissions", requirePermission("permissions", "view"), (req, res, next) => roleController.listAllAvailablePermissions(req, res, next));
router.post("/permissions/initialize", requireSystemRole(Role.SUPER_ADMIN), (req, res, next) =>
  roleController.initializePermissions(req, res, next),
);

router.get("/users", requirePermission("users", "view"), (req, res, next) => compat.getUsers(req, res, next));
router.post("/users", requirePermission("users", "create"), (req, res, next) => userController.createMember(req, res, next));
router.get("/users/:id/roles", requireAnyPermission([{ resource: "users", action: "view" }, { resource: "roles", action: "view" }]), (req, res, next) => userController.getUserRoles(req, res, next));
router.patch("/users/:id", requirePermission("users", "edit"), (req, res, next) => userController.updateUser(req, res, next));
router.delete("/users/:id/role", requirePermission("users", "edit"), (req, res, next) => userController.removeUserRole(req, res, next));
router.delete("/users/:id", requirePermission("users", "delete"), (req, res, next) => userController.deleteUser(req, res, next));
router.post("/users/:id/invite", requirePermission("users", "edit"), (req, res, next) => userController.sendInvitation(req, res, next));
router.put("/users/:id/roles", requirePermission("users", "edit"), (req, res, next) => {
  const roleIds = req.body.roleIds;
  const roleId = Array.isArray(roleIds)
    ? roleIds.length > 0
      ? String(roleIds[0])
      : null
    : (req.body.roleId ?? null);
  req.body = { userId: req.params.id, roleId };
  roleController.assign(req, res, next);
});

router.get("/employees", requirePermission("employees", "view"), (req, res, next) => compat.getEmployees(req, res, next));
router.post("/employees/sync-from-device", requirePermission("employees", "edit"), (req, res, next) =>
  compat.syncEmployeesFromDevice(req, res, next),
);
router.get("/reports", requirePermission("reports", "view"), (req, res, next) => compat.getReports(req, res, next));

router.get("/my/profile", (req, res, next) => compat.getMyProfile(req, res, next));
router.patch("/my/profile", validateRequest(myProfileUpdateSchema), (req, res, next) =>
  compat.updateMyProfile(req, res, next),
);
router.get("/employee/profile", (req, res, next) => compat.getMyProfile(req, res, next));
router.patch("/employee/profile", validateRequest(myProfileUpdateSchema), (req, res, next) =>
  compat.updateMyProfile(req, res, next),
);
router.get("/my/attendance", (req, res, next) => compat.getMyAttendance(req, res, next));
router.get("/my/holidays", validateRequest(myHolidayQuerySchema, "query"), (req, res, next) =>
  compat.getMyHolidays(req, res, next),
);
router.get("/my/directory", validateRequest(myDirectoryQuerySchema, "query"), (req, res, next) =>
  compat.getMyDirectory(req, res, next),
);
router.get("/my/org-chart", (req, res, next) => compat.getMyOrgChart(req, res, next));
router.get("/my/announcements", validateRequest(myAnnouncementsQuerySchema, "query"), (req, res, next) =>
  compat.getMyAnnouncements(req, res, next),
);
router.get("/my/tasks", (req, res, next) => compat.getMyTasks(req, res, next));
router.post("/my/tasks", validateRequest(myTaskCreateSchema), (req, res, next) =>
  compat.createMyTask(req, res, next),
);
router.patch(
  "/my/tasks/:id",
  validateRequest(idParamSchema, "params"),
  validateRequest(myTaskUpdateSchema),
  (req, res, next) => compat.updateMyTask(req, res, next),
);
router.delete("/my/tasks/:id", validateRequest(idParamSchema, "params"), (req, res, next) =>
  compat.deleteMyTask(req, res, next),
);
router.get("/my/payroll", (req, res, next) => compat.getMyPayroll(req, res, next));
router.get("/my/payslips", (req, res, next) => compat.getMyPayroll(req, res, next));
router.get("/my/payslips/:id/pdf", (req, res, next) =>
  compat.getMySalarySlipPdf(req, res, next),
);
router.get("/my/salary-slip/:id/pdf", (req, res, next) =>
  compat.getMySalarySlipPdf(req, res, next),
);
router.get("/my/leave-types", (req, res, next) => compat.getMyLeaveTypes(req, res, next));
router.get("/my/leave-balance", (req, res, next) =>
  compat.getMyLeaveBalance(req, res, next),
);
router.get("/my/leave-requests", (req, res, next) =>
  compat.getMyLeaveRequests(req, res, next),
);
router.post("/my/leave-requests", (req, res, next) =>
  compat.createMyLeaveRequest(req, res, next),
);
router.delete("/my/leave-requests/:id", (req, res, next) =>
  compat.cancelMyLeaveRequest(req, res, next),
);
router.get("/my/team/today-status", (req, res, next) =>
  compat.getMyTeamTodayStatus(req, res, next),
);
router.get("/my/team/leave-requests", (req, res, next) =>
  compat.getMyTeamLeaveRequests(req, res, next),
);
router.patch("/my/team/leave-requests/:id/status", (req, res, next) =>
  compat.updateMyTeamLeaveRequestStatus(req, res, next),
);
router.get("/admin/leave-requests", requirePermission("leaves", "view"), (req, res, next) =>
  compat.getAdminLeaveRequests(req, res, next),
);
router.patch("/admin/leave-requests/:id/status", requirePermission("leaves", "edit"), (req, res, next) =>
  compat.updateAdminLeaveRequestStatus(req, res, next),
);

router.get("/leave-types", requirePermission("leaves", "view"), (req, res, next) => compat.getLeaveTypes(req, res, next));
router.post("/leave-types", requirePermission("leaves", "create"), (req, res, next) => compat.createLeaveType(req, res, next));
router.patch("/leave-types/:id", requirePermission("leaves", "edit"), (req, res, next) => compat.updateLeaveType(req, res, next));
router.delete("/leave-types/:id", requirePermission("leaves", "delete"), (req, res, next) => compat.deleteLeaveType(req, res, next));

router.get("/leave-policies", requirePermission("leaves", "view"), (req, res, next) =>
  compat.getLeavePolicies(req, res, next),
);
router.post("/leave-policies", requirePermission("leaves", "edit"), (req, res, next) =>
  compat.createLeavePolicy(req, res, next),
);
router.patch("/leave-policies/:id", requirePermission("leaves", "edit"), (req, res, next) =>
  compat.updateLeavePolicy(req, res, next),
);
router.delete("/leave-policies/:id", requirePermission("leaves", "delete"), (req, res, next) =>
  compat.deleteLeavePolicy(req, res, next),
);
router.get("/admin/leave-balances", requirePermission("leaves", "view"), (req, res, next) =>
  compat.getAdminLeaveBalances(req, res, next),
);
router.post("/admin/leave-balances/adjust", requirePermission("leaves", "edit"), (req, res, next) =>
  compat.adjustAdminLeaveBalance(req, res, next),
);
router.get("/leave-settings-audit", requirePermission("leaves", "view"), (req, res) =>
  compat.getLeaveSettingsAudit(req, res),
);

router.get("/system/super-admins/current", requireSystemRole(Role.SUPER_ADMIN), (req, res, next) =>
  compat.getCurrentSuperAdmin(req, res, next),
);
router.get("/system/online-users", requireSystemRole(Role.SUPER_ADMIN), (req, res, next) =>
  compat.getOnlineUsers(req, res, next),
);
router.delete("/system/super-admins/current", requireSystemRole(Role.SUPER_ADMIN), (req, res, next) =>
  compat.deleteCurrentSuperAdmin(req, res, next),
);

router.get("/employee-loans", requirePermission("payroll", "view"), (req, res, next) => compat.getEmployeeLoans(req, res, next));
router.post("/employee-loans", requirePermission("payroll", "create"), (req, res, next) => compat.createEmployeeLoan(req, res, next));
router.patch("/employee-loans/:id", requirePermission("payroll", "edit"), (req, res, next) => compat.updateEmployeeLoan(req, res, next));
router.patch("/employee-loans/:id/archive", requirePermission("payroll", "edit"), (req, res, next) => compat.archiveEmployeeLoan(req, res, next));
router.patch("/employee-loans/:id/restore", requirePermission("payroll", "edit"), (req, res, next) => compat.restoreEmployeeLoan(req, res, next));
router.delete("/employee-loans/:id", requirePermission("payroll", "delete"), (req, res, next) => compat.deleteEmployeeLoan(req, res, next));

// Notifications
router.get("/notifications/unread-count", (req, res, next) =>
  compat.getNotificationUnreadCount(req, res, next),
);
router.get("/notifications", (req, res, next) =>
  compat.getNotifications(req, res, next),
);
router.get("/notifications/stream", (req, res, next) =>
  compat.streamNotifications(req, res, next),
);
router.post("/notifications/read", (req, res, next) =>
  compat.markNotificationsRead(req, res, next),
);
router.post("/notifications/read-all", (req, res, next) =>
  compat.markAllNotificationsRead(req, res, next),
);
router.delete("/notifications", (req, res, next) =>
  compat.clearNotifications(req, res, next),
);
router.delete("/notifications/all", (req, res, next) =>
  compat.clearAllNotifications(req, res, next),
);

router.post("/device/sync-month", requirePermission("biometric_devices", "manage"), (req, res, next) => compat.syncMonth(req, res, next));
router.get("/device/status", requirePermission("biometric_devices", "view"), (req, res, next) => compat.getDeviceStatus(req, res, next));
router.get("/device/diagnostics", requirePermission("biometric_devices", "view"), (req, res, next) => compat.getDeviceDiagnostics(req, res, next));
router.get("/device/employee-sync-status", requirePermission("biometric_devices", "view"), (req, res, next) =>
  compat.getEmployeeSyncStatus(req, res, next),
);
router.post("/device/user/add", requirePermission("biometric_devices", "edit"), (req, res, next) => compat.addDeviceUser(req, res, next));
router.post("/device/user/remove", requirePermission("biometric_devices", "edit"), (req, res, next) => compat.removeDeviceUser(req, res, next));
router.post("/device/sync-users-from-logs", requirePermission("biometric_devices", "manage"), (req, res, next) =>
  compat.syncUsersFromLogs(req, res, next),
);

router.get("/admin/reconciliation/reports", requirePermission("attendance", "manage"), (req, res, next) =>
  compat.getReconciliationReports(req, res, next),
);
router.post("/admin/reconciliation/run", requirePermission("attendance", "manage"), (req, res, next) =>
  compat.runReconciliation(req, res, next),
);
router.post("/admin/employees/reconcile-archives", requirePermission("employees", "manage"), (req, res, next) =>
  compat.reconcileEmployeeArchives(req, res, next),
);
router.get("/admin/reconciliation/summary", requirePermission("attendance", "manage"), (req, res, next) =>
  compat.getReconciliationSummary(req, res, next),
);
router.post("/admin/attendance/rebuild", requirePermission("attendance", "manage"), (req, res, next) =>
  compat.rebuildAttendance(req, res, next),
);
router.post("/admin/attendance/reprocess", requirePermission("attendance", "manage"), (req, res, next) =>
  compat.reprocessAttendance(req, res, next),
);
router.post("/admin/attendance/dedup", requirePermission("attendance", "manage"), (req, res, next) => compat.dedupAttendance(req, res, next));
router.post("/admin/attendance/fix-timezone-offset", requirePermission("attendance", "manage"), (req, res, next) =>
  compat.fixTimezoneOffset(req, res, next),
);
router.post("/admin/attendance/repair-device-timestamps", requirePermission("attendance", "manage"), (req, res, next) =>
  compat.repairDeviceWallClockTimestamps(req, res, next),
);
router.get("/admin/device-mapping/unmapped", requirePermission("biometric_devices", "view"), (req, res, next) =>
  compat.getUnmappedDeviceUsers(req, res, next),
);
router.get("/admin/device-mapping/conflicts", requirePermission("biometric_devices", "view"), (req, res, next) =>
  compat.getMappingConflicts(req, res, next),
);
router.post("/admin/device-mapping/:employeeId", requirePermission("biometric_devices", "edit"), (req, res, next) =>
  compat.mapDeviceUser(req, res, next),
);
router.get("/admin/device-mapping/stats", requirePermission("biometric_devices", "view"), (req, res, next) =>
  compat.getDeviceMappingStats(req, res, next),
);
router.post("/admin/device-mapping/reprocess", requirePermission("biometric_devices", "manage"), (req, res, next) =>
  compat.reprocessDeviceMapping(req, res, next),
);
router.post("/admin/reprocess/device/:id", requirePermission("biometric_devices", "manage"), (req, res, next) =>
  compat.reprocessDevice(req, res, next),
);
router.get("/admin/rejections", requirePermission("attendance", "view"), (req, res, next) => compat.getRejections(req, res, next));
router.get("/admin/rejections/stats", requirePermission("attendance", "view"), (req, res, next) =>
  compat.getRejectionStats(req, res, next),
);
router.get("/admin/alerts", requirePermission("attendance", "view"), (req, res, next) => compat.getAlerts(req, res, next));
router.post("/admin/alerts/:alertId/acknowledge", requirePermission("attendance", "edit"), (req, res, next) =>
  compat.acknowledgeAlert(req, res, next),
);
router.post("/admin/auto-close-sessions", requirePermission("attendance", "manage"), (req, res, next) =>
  compat.autoCloseSessions(req, res, next),
);
router.post("/admin/inactivity-check", requirePermission("attendance", "manage"), (req, res, next) =>
  compat.inactivityCheck(req, res, next),
);

export default router;
