import { Router } from 'express';
import { AttendanceController } from './attendance.controller';
import { validateRequest } from '../../src/middlewares/validation.middleware';
import {
  bulkAttendanceUpdateSchema,
  idParamSchema,
  manualAttendanceDeleteSchema,
  upsertAttendanceSchema,
} from '../../src/common/validation';
import { requirePermission } from '../../src/middlewares/rbac.middleware';

const router = Router();
const attendanceController = new AttendanceController();

// Read endpoints (specific paths before /:id)
router.get('/activity-logs', requirePermission("attendance", "view"), (req, res, next) => attendanceController.getActivityLogs(req, res, next));
router.get('/events', requirePermission("attendance", "view"), (req, res, next) => attendanceController.getEvents(req, res, next));
router.get('/summary', requirePermission("attendance", "view"), (req, res, next) => attendanceController.getSummary(req, res, next));
router.get('/list', requirePermission("attendance", "view"), (req, res, next) => attendanceController.getList(req, res, next));
router.get('/range', requirePermission("attendance", "view"), (req, res, next) => attendanceController.getRange(req, res, next));
router.get('/report/pdf', requirePermission("attendance", "view"), (req, res, next) => attendanceController.getReportPdf(req, res, next));
router.get('/active', requirePermission("attendance", "view"), (req, res, next) => attendanceController.getActive(req, res, next));
router.get('/recent', requirePermission("attendance", "view"), (req, res, next) => attendanceController.getRecent(req, res, next));
router.get('/audits', requirePermission("attendance", "view"), (req, res, next) => attendanceController.getAudits(req, res, next));
router.get('/reconcile', requirePermission("attendance", "manage"), (req, res, next) => attendanceController.reconcile(req, res, next));
router.get('/override-requests', requirePermission("attendance", "view"), (req, res, next) => attendanceController.listOverrideRequests(req, res, next));
router.get('/override-requests/:id', requirePermission("attendance", "view"), (req, res, next) => attendanceController.getOverrideRequest(req, res, next));
router.post('/override-requests/:id/approve', requirePermission("attendance", "edit"), (req, res, next) => attendanceController.approveOverrideRequest(req, res, next));
router.post('/override-requests/:id/reject', requirePermission("attendance", "edit"), (req, res, next) => attendanceController.rejectOverrideRequest(req, res, next));
router.get('/employee/:id', requirePermission("attendance", "view"), validateRequest(idParamSchema, "params"), (req, res, next) => attendanceController.getAttendanceByEmployee(req, res, next));
router.get('/heatmap', requirePermission("attendance", "view"), (req, res, next) => attendanceController.getHeatmap(req, res, next));
router.get('/', requirePermission("attendance", "view"), (req, res, next) => attendanceController.getAll(req, res, next));

// Write endpoints
router.post('/', requirePermission("attendance", "create"), validateRequest(upsertAttendanceSchema), (req, res, next) => attendanceController.create(req, res, next));
router.post('/upsert', requirePermission("attendance", "edit"), validateRequest(upsertAttendanceSchema), (req, res, next) => attendanceController.upsert(req, res, next));
router.post('/bulk-update', requirePermission("attendance", "edit"), validateRequest(bulkAttendanceUpdateSchema), (req, res, next) => attendanceController.bulkUpdate(req, res, next));
router.post('/bulk', requirePermission("attendance", "edit"), validateRequest(bulkAttendanceUpdateSchema), (req, res, next) => attendanceController.bulkUpdate(req, res, next));
router.post('/override', requirePermission("attendance", "edit"), (req, res, next) => attendanceController.createOverride(req, res, next));
router.post('/finalize', requirePermission("attendance", "manage"), (req, res, next) => attendanceController.finalize(req, res, next));
router.post('/repair', requirePermission("attendance", "manage"), (req, res, next) => attendanceController.repair(req, res, next));
router.post('/repair-history', requirePermission("attendance", "manage"), (req, res, next) => attendanceController.repairHistory(req as any, res, next));
router.post('/:id/clock-out', requirePermission("attendance", "edit"), (req, res, next) => attendanceController.clockOut(req, res, next));
router.post('/:id/override-request', requirePermission("attendance", "create"), (req, res, next) => attendanceController.createOverrideRequest(req, res, next));
router.put('/override/:id', requirePermission("attendance", "edit"), (req, res, next) => attendanceController.updateOverride(req, res, next));
router.put('/:id', requirePermission("attendance", "edit"), (req, res, next) => attendanceController.update(req, res, next));
router.delete('/clear-all', requirePermission("attendance", "manage"), (req, res, next) => attendanceController.clearAll(req, res, next));
router.delete('/override/:id', requirePermission("attendance", "delete"), (req, res, next) => attendanceController.deleteOverride(req, res, next));
router.delete('/:id', requirePermission("attendance", "delete"), validateRequest(manualAttendanceDeleteSchema), (req, res, next) => attendanceController.delete(req, res, next));

export default router;
