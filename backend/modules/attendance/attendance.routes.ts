import { Router } from 'express';
import { AttendanceController } from './attendance.controller';
import { validateRequest } from '../../src/middlewares/validation.middleware';
import {
  bulkAttendanceUpdateSchema,
  idParamSchema,
  manualAttendanceDeleteSchema,
  upsertAttendanceSchema,
} from '../../src/common/validation';

const router = Router();
const attendanceController = new AttendanceController();

// Read endpoints (specific paths before /:id)
router.get('/activity-logs', (req, res, next) => attendanceController.getActivityLogs(req, res, next));
router.get('/events', (req, res, next) => attendanceController.getEvents(req, res, next));
router.get('/summary', (req, res, next) => attendanceController.getSummary(req, res, next));
router.get('/list', (req, res, next) => attendanceController.getList(req, res, next));
router.get('/range', (req, res, next) => attendanceController.getRange(req, res, next));
router.get('/report/pdf', (req, res, next) => attendanceController.getReportPdf(req, res, next));
router.get('/active', (req, res, next) => attendanceController.getActive(req, res, next));
router.get('/recent', (req, res, next) => attendanceController.getRecent(req, res, next));
router.get('/audits', (req, res, next) => attendanceController.getAudits(req, res, next));
router.get('/reconcile', (req, res, next) => attendanceController.reconcile(req, res, next));
router.get('/override-requests', (req, res, next) => attendanceController.listOverrideRequests(req, res, next));
router.get('/override-requests/:id', (req, res, next) => attendanceController.getOverrideRequest(req, res, next));
router.post('/override-requests/:id/approve', (req, res, next) => attendanceController.approveOverrideRequest(req, res, next));
router.post('/override-requests/:id/reject', (req, res, next) => attendanceController.rejectOverrideRequest(req, res, next));
router.get('/employee/:id', validateRequest(idParamSchema, "params"), (req, res, next) => attendanceController.getAttendanceByEmployee(req, res, next));
router.get('/heatmap', (req, res, next) => attendanceController.getHeatmap(req, res, next));
router.get('/', (req, res, next) => attendanceController.getAll(req, res, next));

// Write endpoints
router.post('/', validateRequest(upsertAttendanceSchema), (req, res, next) => attendanceController.create(req, res, next));
router.post('/upsert', validateRequest(upsertAttendanceSchema), (req, res, next) => attendanceController.upsert(req, res, next));
router.post('/bulk-update', validateRequest(bulkAttendanceUpdateSchema), (req, res, next) => attendanceController.bulkUpdate(req, res, next));
router.post('/bulk', validateRequest(bulkAttendanceUpdateSchema), (req, res, next) => attendanceController.bulkUpdate(req, res, next));
router.post('/override', (req, res, next) => attendanceController.createOverride(req, res, next));
router.post('/finalize', (req, res, next) => attendanceController.finalize(req, res, next));
router.post('/repair', (req, res, next) => attendanceController.repair(req, res, next));
router.post('/repair-history', (req, res, next) => attendanceController.repairHistory(req as any, res, next));
router.post('/:id/clock-out', (req, res, next) => attendanceController.clockOut(req, res, next));
router.post('/:id/override-request', (req, res, next) => attendanceController.createOverrideRequest(req, res, next));
router.put('/override/:id', (req, res, next) => attendanceController.updateOverride(req, res, next));
router.put('/:id', (req, res, next) => attendanceController.update(req, res, next));
router.delete('/clear-all', (req, res, next) => attendanceController.clearAll(req, res, next));
router.delete('/override/:id', (req, res, next) => attendanceController.deleteOverride(req, res, next));
router.delete('/:id', validateRequest(manualAttendanceDeleteSchema), (req, res, next) => attendanceController.delete(req, res, next));

export default router;
