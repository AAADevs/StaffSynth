import express from 'express';
import swaggerUi from 'swagger-ui-express';
import { specs } from './src/common/swagger';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import { EmployeeController } from './modules/employee/employee.controller';
import { ShiftController } from './modules/shift/shift.controller';
import { UserController } from './modules/user/user.controller';
import { DepartmentController } from './modules/department/department.controller';
import { AttendanceController } from './modules/attendance/attendance.controller';
import { SubscriptionController } from './modules/subscriptions/subscription.controller';
import { authMiddleware } from './src/middlewares/auth.middleware';
import { tenantIsolationMiddleware } from './src/middlewares/tenant.middleware';
import { requirePermission } from './src/middlewares/rbac.middleware';
import { errorHandler } from './src/middlewares/error.middleware';
import { validateRequest } from './src/middlewares/validation.middleware';
import { registerSchema, loginSchema, verifySignupOtpSchema, forgotPasswordSchema, verifyResetOtpSchema, resetPasswordSchema, resendAuthOtpSchema, createEmployeeSchema, updateEmployeeSchema, createShiftSchema, createDepartmentSchema, updateDepartmentSchema, deleteDepartmentSchema, createDeviceSchema, deleteShiftSchema, deleteEmployeeSchema, assignReportingManagerSchema, updateTenantSettingSchema, idParamSchema, offboardEmployeeSchema, emailOffboardExportSchema } from './src/common/validation';
import leaveRoutes     from './modules/leave/leave.route'; 
import tenantRoutes    from './modules/tenant/tenant.route';
import reportRoutes    from './modules/reports/reports.route';
import payrllRoutes    from './modules/payroll/payroll.route';
import userRoutes      from './modules/user/user.routes';
import deviceRoutes    from './modules/device/device.route'
import roleRoutes      from './modules/role/role.routes'
import attendanceRoutes from './modules/attendance/attendance.routes'
import assetRoutes from './modules/assets/asset.route';
import documentRoutes from './modules/documents/document.route';
import employeeDocumentRoutes from './modules/documents/document.employee.route';
import compatRoutes from './modules/compat/compat.routes';
import path from 'path';


const app = express();
const apiRouter = express.Router();
const subscriptionController = new SubscriptionController();

app.use(cookieParser()); 
app.use(cors({
  origin: [
    'http://localhost:5173',
    'http://localhost:3000',
    'http://127.0.0.1:5173',
    'http://127.0.0.1:3000',
    process.env.VITE_FRONTEND_URL,
  ].filter(Boolean) as string[],
  credentials: true,
}));

// Paddle webhooks need the raw body for signature verification
app.post(
  '/api/webhooks/paddle',
  express.raw({ type: 'application/json' }),
  (req, res, next) => {
    (req as express.Request & { rawBody?: Buffer }).rawBody = req.body as Buffer;
    subscriptionController.paddleWebhook(req, res, next);
  },
);

// Large JSON payloads (e.g. bulk biometric CSV import — thousands of rows)
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ limit: "50mb", extended: true }));

// --- Swagger Setup ---
const swaggerOptions = {
  swaggerOptions: { persistAuthorization: true },
};
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(specs, swaggerOptions));
app.use('/uploads', express.static(path.join(process.cwd(), 'uploads')));

// --- Controllers ---
const employeeController = new EmployeeController();
const shiftController = new ShiftController();
const userController = new UserController();
const departmentController = new DepartmentController();
const attendanceController = new AttendanceController();

// --- Public API Routes ---
apiRouter.post('/auth/register', validateRequest(registerSchema), (req, res, next) => userController.register(req, res, next));
apiRouter.post('/auth/login', validateRequest(loginSchema), (req, res, next) => userController.login(req, res, next));
apiRouter.post('/auth/verify-signup-otp', validateRequest(verifySignupOtpSchema), (req, res, next) => userController.verifySignupOtp(req, res, next));
apiRouter.post('/auth/forgot-password', validateRequest(forgotPasswordSchema), (req, res, next) => userController.forgotPassword(req, res, next));
apiRouter.post('/auth/verify-reset-otp', validateRequest(verifyResetOtpSchema), (req, res, next) => userController.verifyResetOtp(req, res, next));
apiRouter.post('/auth/reset-password', validateRequest(resetPasswordSchema), (req, res, next) => userController.resetPassword(req, res, next));
apiRouter.post('/auth/resend-otp', validateRequest(resendAuthOtpSchema), (req, res, next) => userController.resendAuthOtp(req, res, next));
apiRouter.post('/logout', (req, res, next) => userController.logout(req, res, next));
apiRouter.get('/invitations/:token', (req, res, next) => userController.verifyInvitation(req, res, next));

// Public ZKTeco push webhook (device token auth — no session)
apiRouter.post("/attendance/push/zkteco", (req, res, next) => {
  const attendanceController = new AttendanceController();
  attendanceController.pushZkteco(req, res, next);
});

// Legacy front-end API aliases (staffsynth-front client paths)
apiRouter.use(compatRoutes);

// --- Protected API Routes (Apply Middlewares to Router) ---
apiRouter.use(authMiddleware);
apiRouter.use(tenantIsolationMiddleware);

// Departments
apiRouter.post('/departments', requirePermission("departments", "create"), validateRequest(createDepartmentSchema), (req, res, next) => departmentController.create(req, res, next));
apiRouter.get('/departments', requirePermission("departments", "view"), (req, res, next) => departmentController.getAll(req, res, next));
apiRouter.patch('/departments/:id', requirePermission("departments", "edit"), validateRequest(updateDepartmentSchema), validateRequest(deleteDepartmentSchema, 'params'), (req, res, next) => departmentController.update(req, res, next));
apiRouter.delete('/departments/:id', requirePermission("departments", "delete"), validateRequest(deleteDepartmentSchema, 'params'), (req, res, next) => departmentController.delete(req, res, next));

// Employees
apiRouter.post('/employees', requirePermission("employees", "create"), validateRequest(createEmployeeSchema), (req, res, next) => employeeController.create(req, res, next));
apiRouter.get('/employees', requirePermission("employees", "view"), (req, res, next) => employeeController.getAll(req, res, next));
apiRouter.get('/employees/disabled', requirePermission("employees", "view"), (req, res, next) => employeeController.getDisabled(req, res, next));
apiRouter.get('/employees/me/reporting-manager', (req, res, next) => employeeController.getMyReportingManager(req, res, next));
apiRouter.get('/employees/me/direct-reports', (req, res, next) => employeeController.getMyDirectReports(req, res, next));
apiRouter.get('/employees/org-tree', requirePermission("employees", "manage"), (req, res, next) => employeeController.getOrgTree(req, res, next));
apiRouter.patch('/employees/:id/reporting-manager', requirePermission("employees", "edit"), validateRequest(deleteEmployeeSchema, 'params'), validateRequest(assignReportingManagerSchema), (req, res, next) => employeeController.assignReportingManager(req, res, next));
apiRouter.post('/employees/:id/offboard', requirePermission("employees", "edit"), validateRequest(deleteEmployeeSchema, 'params'), validateRequest(offboardEmployeeSchema), (req, res, next) => employeeController.offboard(req, res, next));
apiRouter.get('/employees/:id/offboard-export/attendance.csv', requirePermission("employees", "edit"), validateRequest(deleteEmployeeSchema, 'params'), (req, res, next) => employeeController.downloadOffboardAttendanceCsv(req, res, next));
apiRouter.get('/employees/:id/offboard-export/records.pdf', requirePermission("employees", "edit"), validateRequest(deleteEmployeeSchema, 'params'), (req, res, next) => employeeController.downloadOffboardRecordsPdf(req, res, next));
apiRouter.post('/employees/:id/offboard-export/email', requirePermission("employees", "edit"), validateRequest(deleteEmployeeSchema, 'params'), validateRequest(emailOffboardExportSchema), (req, res, next) => employeeController.emailOffboardExport(req, res, next));
apiRouter.post('/employees/:id/restore', requirePermission("employees", "edit"), validateRequest(deleteEmployeeSchema, 'params'), (req, res, next) => employeeController.restore(req, res, next));
apiRouter.delete('/employees/:id/permanent', requirePermission("employees", "delete"), validateRequest(deleteEmployeeSchema, 'params'), (req, res, next) => employeeController.permanentDelete(req, res, next));
apiRouter.patch('/employees/:id', requirePermission("employees", "edit"), validateRequest(updateEmployeeSchema), (req, res, next) => employeeController.update(req, res, next));
apiRouter.delete('/employees/:id', requirePermission("employees", "delete"), validateRequest(deleteEmployeeSchema, 'params'), (req, res, next) => employeeController.delete(req, res, next));

// Employee / onboarding / payroll documents (DocumentService — R2-backed)
apiRouter.use('/employees', employeeDocumentRoutes);

// Shifts
apiRouter.post('/shifts', requirePermission("shifts", "create"), validateRequest(createShiftSchema), (req, res, next) => shiftController.create(req, res, next));
apiRouter.get('/shifts', requirePermission("shifts", "view"), (req, res, next) => shiftController.getAll(req, res, next));
apiRouter.patch('/shifts/:id', requirePermission("shifts", "edit"), validateRequest(createShiftSchema), (req, res, next) => shiftController.update(req, res, next));
apiRouter.delete('/shifts/:id', requirePermission("shifts", "delete"), validateRequest(deleteShiftSchema, "params"), (req, res, next) => shiftController.delete(req, res, next));


//updated routes
apiRouter.use('/leaves',     leaveRoutes); 
apiRouter.use('/tenant',     tenantRoutes); 
apiRouter.use('/reports',    reportRoutes);
apiRouter.use('/payroll',    payrllRoutes);
apiRouter.use('/user',       userRoutes);
apiRouter.use('/devices',    deviceRoutes);
apiRouter.use('/roles',      roleRoutes);
apiRouter.use('/attendance', attendanceRoutes);
apiRouter.use('/assets',     assetRoutes);
apiRouter.use('/documents',  documentRoutes);

// modules/user/user.route.ts
// POST /api/users/setup-password
// app.post('/setup-password', async (req, res, next) => {
//   try {
//     const { token, password } = req.body;
//     await UserService.setupPassword(token, password);
//     res.json({ success: true, message: "Password updated successfully" });
//   } catch (error) {
//     res.status(400).json({ message: "Invalid or expired token" });
//   }
// });

// --- Mount Global API Prefix ---
app.use('/api', apiRouter);

// --- Serve React Frontend ---
const frontendPath = path.resolve(process.cwd(), "../dist/public");

app.use(express.static(frontendPath));

app.get(/.*/, (req, res) => {
  res.sendFile(path.join(frontendPath, "index.html"));
});

// --- Global Error Handler ---
app.use(errorHandler);

export default app;
