// modules/payroll/payroll.route.ts
import { Router } from 'express';
import { PayrollController } from './payroll.controller';

const router = Router();
const controller = new PayrollController();

// GET /api/payroll/draft?startDate=2025-11-30&endDate=2025-12-31
router.get('/draft', (req, res, next) => controller.getDraft(req, res, next));

// POST /api/payroll/save
router.post('/save', (req, res, next) => controller.saveRecord(req, res, next));

// GET /api/payroll/employee
router.get('/employee', (req, res, next) => controller.getPayrollByEmployee(req, res, next));

export default router;
