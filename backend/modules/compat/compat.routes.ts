import { Router } from "express";
import { UserController } from "../user/user.controller";
import { CompatController } from "./compat.controller";
import { authMiddleware } from "../../src/middlewares/auth.middleware";
import { tenantIsolationMiddleware } from "../../src/middlewares/tenant.middleware";
import { validateRequest } from "../../src/middlewares/validation.middleware";
import { registerSchema, loginSchema } from "../../src/common/validation";
import { RoleController } from "../role/role.controller";
import { SubscriptionPlanController } from "../subscription-plans/subscription-plan.controller";
import { SubscriptionController } from "../subscriptions/subscription.controller";
import { OnboardingController } from "../onboarding/onboarding.controller";
import { WhatsAppController } from "../whatsapp/whatsapp.controller";
import { upload } from "../../src/middlewares/upload.middleware";

const router = Router();
const userController = new UserController();
const compat = new CompatController();
const roleController = new RoleController();
const subscriptionPlanController = new SubscriptionPlanController();
const subscriptionController = new SubscriptionController();
const onboardingController = new OnboardingController();
const whatsappController = new WhatsAppController();

router.post("/auth/signin", validateRequest(loginSchema), (req, res, next) =>
  userController.login(req, res, next),
);
router.post("/auth/signup", validateRequest(registerSchema), (req, res, next) =>
  userController.register(req, res, next),
);
router.get("/logout", (req, res, next) => userController.logout(req, res, next));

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
router.get("/stats", (req, res, next) => compat.getStats(req, res, next));
router.get("/settings/company", (req, res, next) => compat.getCompanySettings(req, res, next));
router.put("/settings/company", (req, res, next) => compat.updateCompanySettings(req, res, next));
router.put("/settings/company/logo", (req, res, next) => compat.updateCompanyLogo(req, res, next));

// File uploads (legacy front paths)
router.post("/photos/upload", upload.single("file"), (req, res, next) =>
  compat.uploadPhoto(req, res, next),
);
router.post("/objects/upload", upload.single("file"), (req, res, next) =>
  compat.uploadObject(req, res, next),
);

// Subscriptions
router.get("/subscription/status", (req, res, next) =>
  subscriptionController.getMyStatus(req, res, next),
);
router.post("/subscription/change-plan", (req, res, next) =>
  subscriptionController.changePlan(req, res, next),
);
router.post("/subscriptions", (req, res, next) =>
  subscriptionController.create(req, res, next),
);
router.get("/subscriptions/company/:companyId", (req, res, next) =>
  subscriptionController.getByCompany(req, res, next),
);
router.get("/subscriptions/company/:companyId/all", (req, res, next) =>
  subscriptionController.getAllByCompany(req, res, next),
);
router.get("/subscriptions/company/:companyId/status", (req, res, next) =>
  subscriptionController.getCompanyStatus(req, res, next),
);
router.patch("/subscriptions/:id", (req, res, next) =>
  subscriptionController.update(req, res, next),
);
router.post("/subscriptions/:id/cancel", (req, res, next) =>
  subscriptionController.cancel(req, res, next),
);
router.post("/subscription-plans", (req, res, next) =>
  subscriptionPlanController.create(req, res, next),
);
router.patch("/subscription-plans/:id", (req, res, next) =>
  subscriptionPlanController.update(req, res, next),
);
router.delete("/subscription-plans/:id", (req, res, next) =>
  subscriptionPlanController.delete(req, res, next),
);
router.post("/subscription-plans/initialize", (req, res, next) =>
  subscriptionPlanController.initialize(req, res, next),
);

// Onboarding wizard
router.get("/onboarding/status", (req, res, next) =>
  onboardingController.getStatus(req, res, next),
);
router.put("/onboarding/step/:stepNum", (req, res, next) =>
  onboardingController.saveStep(req, res, next),
);
router.post("/onboarding/complete", (req, res, next) =>
  onboardingController.complete(req, res, next),
);
router.get("/onboarding/holiday-presets", (req, res, next) =>
  onboardingController.getHolidayPresets(req, res, next),
);

// WhatsApp integrations
router.get("/integrations/whatsapp", (req, res, next) =>
  whatsappController.getConfig(req, res, next),
);
router.post("/integrations/whatsapp", (req, res, next) =>
  whatsappController.upsertConfig(req, res, next),
);
router.put("/integrations/whatsapp", (req, res, next) =>
  whatsappController.upsertConfig(req, res, next),
);
router.delete("/integrations/whatsapp", (req, res, next) =>
  whatsappController.deleteConfig(req, res, next),
);
router.post("/integrations/whatsapp/test", (req, res, next) =>
  whatsappController.testConnection(req, res, next),
);
router.get("/integrations/whatsapp/logs", (req, res, next) =>
  whatsappController.getLogs(req, res, next),
);
router.get("/integrations/whatsapp/stats", (req, res, next) =>
  whatsappController.getStats(req, res, next),
);
router.get("/integrations/whatsapp/usage", (req, res, next) =>
  whatsappController.getUsage(req, res, next),
);
router.get("/integrations/whatsapp/token-status", (req, res, next) =>
  whatsappController.getTokenStatus(req, res, next),
);
router.post("/integrations/whatsapp/rotate-token", (req, res, next) =>
  whatsappController.rotateToken(req, res, next),
);
router.get("/integrations/whatsapp/audit-logs", (req, res, next) =>
  whatsappController.getAuditLogs(req, res, next),
);
router.get("/health/whatsapp", (req, res, next) =>
  whatsappController.getHealth(req, res, next),
);

router.get("/company-holidays", (req, res, next) => compat.getCompanyHolidays(req, res, next));
router.post("/company-holidays", (req, res, next) => compat.createCompanyHoliday(req, res, next));
router.put("/company-holidays/:id", (req, res, next) => compat.updateCompanyHoliday(req, res, next));
router.delete("/company-holidays/:id", (req, res, next) => compat.deleteCompanyHoliday(req, res, next));
router.get("/biometric-devices", (req, res, next) => compat.getBiometricDevices(req, res, next));
router.post("/biometric-devices", (req, res, next) => compat.createBiometricDevice(req, res, next));
router.patch("/biometric-devices/:id", (req, res, next) => compat.updateBiometricDevice(req, res, next));
router.delete("/biometric-devices/:id", (req, res, next) => compat.deleteBiometricDevice(req, res, next));
router.post("/biometric-devices/:id/test-connection", (req, res, next) =>
  compat.testDeviceConnection(req, res, next),
);
router.get("/biometric-devices/:id/status", (req, res, next) =>
  compat.getBiometricDeviceStatus(req, res, next),
);
router.get("/biometric-devices/:id/sync-logs", (req, res, next) =>
  compat.getDeviceSyncLogs(req, res, next),
);
router.get("/biometric-devices/:id/logs/download/csv", (req, res, next) =>
  compat.downloadDeviceLogsCsv(req, res, next),
);
router.get("/biometric-devices/:id/logs/download/pdf", (req, res, next) =>
  compat.downloadDeviceLogsCsv(req, res, next),
);
router.post("/biometric-devices/:id/logs/upload", (req, res, next) =>
  compat.uploadDeviceLogs(req, res, next),
);
router.post("/biometric-devices/:id/sync-attendance", (req, res, next) =>
  compat.syncDeviceAttendance(req, res, next),
);

router.get("/user/permissions", (req, res, next) => compat.getUserPermissions(req, res, next));

// Legacy permission paths (frontend uses /api/permissions, not /api/roles/permissions)
router.get("/permissions", (req, res, next) => roleController.listAllAvailablePermissions(req, res, next));
router.post("/permissions/initialize", (req, res, next) =>
  roleController.initializePermissions(req, res, next),
);

router.get("/users", (req, res, next) => compat.getUsers(req, res, next));
router.post("/users", (req, res, next) => userController.createMember(req, res, next));
router.get("/users/:id/roles", (req, res, next) => userController.getUserRoles(req, res, next));
router.patch("/users/:id", (req, res, next) => userController.updateUser(req, res, next));
router.delete("/users/:id", (req, res, next) => userController.deleteUser(req, res, next));
router.post("/users/:id/invite", (req, res, next) => userController.sendInvitation(req, res, next));
router.put("/users/:id/roles", (req, res, next) => {
  const roleIds = req.body.roleIds;
  const roleId = Array.isArray(roleIds)
    ? roleIds.length > 0
      ? String(roleIds[0])
      : null
    : (req.body.roleId ?? null);
  req.body = { userId: req.params.id, roleId };
  roleController.assign(req, res, next);
});

router.get("/employees", (req, res, next) => compat.getEmployees(req, res, next));
router.post("/employees/sync-from-device", (req, res, next) =>
  compat.syncEmployeesFromDevice(req, res, next),
);
router.get("/reports", (req, res, next) => compat.getReports(req, res, next));

router.get("/my/attendance", (req, res, next) => compat.getMyAttendance(req, res, next));
router.get("/my/payroll", (req, res, next) => compat.getMyPayroll(req, res, next));
router.get("/my/salary-slip/:id/pdf", (req, res, next) =>
  compat.getMySalarySlipPdf(req, res, next),
);
router.get("/my/leave-types", (req, res, next) => compat.getMyLeaveTypes(req, res, next));

router.get("/leave-types", (req, res, next) => compat.getLeaveTypes(req, res, next));
router.post("/leave-types", (req, res, next) => compat.createLeaveType(req, res, next));
router.patch("/leave-types/:id", (req, res, next) => compat.updateLeaveType(req, res, next));
router.delete("/leave-types/:id", (req, res, next) => compat.deleteLeaveType(req, res, next));

router.get("/system/super-admins/current", (req, res, next) =>
  compat.getCurrentSuperAdmin(req, res, next),
);
router.delete("/system/super-admins/current", (req, res, next) =>
  compat.deleteCurrentSuperAdmin(req, res, next),
);

router.get("/employee-loans", (req, res, next) => compat.getEmployeeLoans(req, res, next));
router.post("/employee-loans", (req, res, next) => compat.createEmployeeLoan(req, res, next));
router.patch("/employee-loans/:id", (req, res, next) => compat.updateEmployeeLoan(req, res, next));
router.delete("/employee-loans/:id", (req, res, next) => compat.deleteEmployeeLoan(req, res, next));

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

router.post("/device/sync-month", (req, res, next) => compat.syncMonth(req, res, next));
router.get("/device/status", (req, res, next) => compat.getDeviceStatus(req, res, next));
router.get("/device/diagnostics", (req, res, next) => compat.getDeviceDiagnostics(req, res, next));
router.get("/device/employee-sync-status", (req, res, next) =>
  compat.getEmployeeSyncStatus(req, res, next),
);
router.post("/device/user/add", (req, res, next) => compat.addDeviceUser(req, res, next));
router.post("/device/user/remove", (req, res, next) => compat.removeDeviceUser(req, res, next));
router.post("/device/sync-users-from-logs", (req, res, next) =>
  compat.syncUsersFromLogs(req, res, next),
);

router.get("/admin/reconciliation/reports", (req, res, next) =>
  compat.getReconciliationReports(req, res, next),
);
router.post("/admin/reconciliation/run", (req, res, next) =>
  compat.runReconciliation(req, res, next),
);
router.post("/admin/employees/reconcile-archives", (req, res, next) =>
  compat.reconcileEmployeeArchives(req, res, next),
);
router.get("/admin/reconciliation/summary", (req, res, next) =>
  compat.getReconciliationSummary(req, res, next),
);
router.post("/admin/attendance/rebuild", (req, res, next) =>
  compat.rebuildAttendance(req, res, next),
);
router.post("/admin/attendance/reprocess", (req, res, next) =>
  compat.reprocessAttendance(req, res, next),
);
router.post("/admin/attendance/dedup", (req, res, next) => compat.dedupAttendance(req, res, next));
router.post("/admin/attendance/fix-timezone-offset", (req, res, next) =>
  compat.fixTimezoneOffset(req, res, next),
);
router.get("/admin/device-mapping/unmapped", (req, res, next) =>
  compat.getUnmappedDeviceUsers(req, res, next),
);
router.get("/admin/device-mapping/conflicts", (req, res, next) =>
  compat.getMappingConflicts(req, res, next),
);
router.post("/admin/device-mapping/:employeeId", (req, res, next) =>
  compat.mapDeviceUser(req, res, next),
);
router.get("/admin/device-mapping/stats", (req, res, next) =>
  compat.getDeviceMappingStats(req, res, next),
);
router.post("/admin/device-mapping/reprocess", (req, res, next) =>
  compat.reprocessDeviceMapping(req, res, next),
);
router.post("/admin/reprocess/device/:id", (req, res, next) =>
  compat.reprocessDevice(req, res, next),
);
router.get("/admin/rejections", (req, res, next) => compat.getRejections(req, res, next));
router.get("/admin/rejections/stats", (req, res, next) =>
  compat.getRejectionStats(req, res, next),
);
router.get("/admin/alerts", (req, res, next) => compat.getAlerts(req, res, next));
router.post("/admin/alerts/:alertId/acknowledge", (req, res, next) =>
  compat.acknowledgeAlert(req, res, next),
);
router.post("/admin/auto-close-sessions", (req, res, next) =>
  compat.autoCloseSessions(req, res, next),
);
router.post("/admin/inactivity-check", (req, res, next) =>
  compat.inactivityCheck(req, res, next),
);

export default router;
