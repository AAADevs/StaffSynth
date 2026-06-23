// modules/payroll/payroll.route.ts
import { Router } from 'express';
import { PayrollController } from './payroll.controller';
import { requirePermission } from '../../src/middlewares/rbac.middleware';

const router = Router();
const controller = new PayrollController();

// GET /api/payroll/draft?startDate=2025-11-30&endDate=2025-12-31
router.get('/draft', requirePermission("payroll", "view"), (req, res, next) => controller.getDraft(req, res, next));

// POST /api/payroll/save
router.post('/save', requirePermission("payroll", "edit"), (req, res, next) => controller.saveRecord(req, res, next));

// GET /api/payroll/employee
router.get('/employee', requirePermission("payroll", "view"), (req, res, next) => controller.getPayrollByEmployee(req, res, next));

export default router;
