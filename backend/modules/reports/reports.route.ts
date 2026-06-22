import { Router } from 'express';
import { ReportsController } from './reports.controller';

const router = Router();
const reportsController = new ReportsController();

// GET /api/reports/hr-stats
router.get('/hr-stats', (req, res, next) => reportsController.getStats(req, res, next));
// router.get('/attendance-stats', (req, res, next) => reportsController.(req, res, next));
router.get('/payroll-summary', (req, res, next) => reportsController.getPayrollSummary(req, res, next));

export default router;
