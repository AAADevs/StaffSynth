// modules/payroll/payroll.route.ts
import { Router } from 'express';
import { PayrollController } from './payroll.controller';
import { requireAnyPermission, requirePermission } from '../../src/middlewares/rbac.middleware';

const router = Router();
const controller = new PayrollController();

/** Approve period or hold salary — approve permission, or edit/manage for full payroll operators */
const canApprovePayroll = requireAnyPermission([
  { resource: "payroll", action: "approve" },
  { resource: "payroll", action: "edit" },
]);

// Period-based MVP payroll flow
router.get('/periods', requirePermission("payroll", "view"), (req, res, next) => controller.listPeriods(req, res, next));
router.post('/periods', requirePermission("payroll", "create"), (req, res, next) => controller.createPeriod(req, res, next));
router.delete('/periods/:id', requirePermission("payroll", "delete"), (req, res, next) => controller.deletePeriod(req, res, next));
router.patch('/periods/:id/activate', requirePermission("payroll", "edit"), (req, res, next) => controller.activatePeriod(req, res, next));
router.patch('/periods/:id/close', requirePermission("payroll", "edit"), (req, res, next) => controller.closePeriod(req, res, next));
router.post('/periods/:id/calculate', requirePermission("payroll", "edit"), (req, res, next) => controller.calculatePeriod(req, res, next));
router.get('/periods/:id/entries', requirePermission("payroll", "view"), (req, res, next) => controller.getPeriodEntries(req, res, next));
router.patch('/periods/:id/approve', canApprovePayroll, (req, res, next) => controller.approvePeriod(req, res, next));
router.patch('/periods/:id/lock', requirePermission("payroll", "edit"), (req, res, next) => controller.lockPeriod(req, res, next));
router.get('/periods/:id/payment-export', requirePermission("payroll", "view"), (req, res, next) => controller.exportPaymentFile(req, res, next));

router.get('/view/:year/:month', requirePermission("payroll", "view"), (req, res, next) => controller.getPayrollByMonth(req, res, next));
router.patch('/entries/:id', requirePermission("payroll", "edit"), (req, res, next) => controller.updateEntry(req, res, next));
router.patch('/entries/:id/hold', canApprovePayroll, (req, res, next) => controller.setEntryHold(req, res, next));
router.get('/entries/:id/snapshot', requirePermission("payroll", "view"), (req, res, next) => controller.getEntrySnapshot(req, res, next));
router.get('/payslips/:id/pdf', requirePermission("payroll", "view"), (req, res, next) => controller.getPayslipPdf(req, res, next));

// Payroll overrides are intentionally stubbed for MVP so the drawer can load.
router.get('/override-requests/entry/:id', requirePermission("payroll", "view"), (req, res, next) => controller.listOverrideRequests(req, res, next));
router.post('/override-requests', requirePermission("payroll", "edit"), (req, res, next) => controller.createOverrideRequest(req, res, next));
router.post('/override-requests/:id/approve', requirePermission("payroll", "edit"), (req, res, next) => controller.createOverrideRequest(req, res, next));
router.post('/override-requests/:id/reject', requirePermission("payroll", "edit"), (req, res, next) => controller.createOverrideRequest(req, res, next));

// GET /api/payroll/draft?startDate=2025-11-30&endDate=2025-12-31
router.get('/draft', requirePermission("payroll", "view"), (req, res, next) => controller.getDraft(req, res, next));

// POST /api/payroll/save
router.post('/save', requirePermission("payroll", "edit"), (req, res, next) => controller.saveRecord(req, res, next));

// GET /api/payroll/employee
router.get('/employee', requirePermission("payroll", "view"), (req, res, next) => controller.getPayrollByEmployee(req, res, next));

export default router;
