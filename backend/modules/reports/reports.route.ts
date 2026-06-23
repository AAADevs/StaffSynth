import { Router } from 'express';
import { ReportsController } from './reports.controller';
import { requirePermission } from '../../src/middlewares/rbac.middleware';

const router = Router();
const reportsController = new ReportsController();

// GET /api/reports/hr-stats
router.get('/hr-stats', requirePermission("reports", "view"), (req, res, next) => reportsController.getStats(req, res, next));
// router.get('/attendance-stats', (req, res, next) => reportsController.(req, res, next));
router.get('/payroll-summary', requirePermission("reports", "view"), (req, res, next) => reportsController.getPayrollSummary(req, res, next));

export default router;
