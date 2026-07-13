import { Router } from 'express';
import { LeaveController } from './leave.controller';
import { requirePermission } from '../../src/middlewares/rbac.middleware';
import { startLeaveAccrualScheduler } from './leave-accrual.scheduler';

const router = Router();
const leaveController = new LeaveController();

startLeaveAccrualScheduler();

// Preview countable leave days for a date range
router.get('/preview-days', (req, res, next) => leaveController.previewDays(req, res, next));

// Accrual sync
router.post('/accrual/sync', requirePermission("leaves", "edit"), (req, res, next) => leaveController.syncAccruals(req, res, next));

// Balance check
router.get('/balance', requirePermission("leaves", "view"), (req, res, next) => leaveController.getBalance(req, res, next));
router.get('/all-balances', requirePermission("leaves", "view"), (req, res, next) => leaveController.getAllBalances(req, res, next));
router.post('/balance/adjust', requirePermission("leaves", "edit"), (req, res, next) => leaveController.adjustBalance(req, res, next));

// Leave Applications
router.get('/applications', requirePermission("leaves", "view"), (req, res, next) => leaveController.getLeaveApplications(req, res, next));
router.post('/apply', requirePermission("leaves", "create"), (req, res, next) => leaveController.apply(req, res, next));
router.patch('/application/:id/status', requirePermission("leaves", "edit"), (req, res, next) => leaveController.updateStatus(req, res, next));

// Policies
router.get('/policy', requirePermission("leaves", "view"), (req, res, next) => leaveController.getLeavePolicy(req, res, next));
router.post('/policy', requirePermission("leaves", "edit"), (req, res, next) => leaveController.createPolicy(req, res, next));


// --- Employee Self-Service Routes ---
// Note: We use /my prefix to clearly distinguish from Admin routes
// router.get('/my/balance', (req, res, next) => leaveController.getMyBalance(req, res, next));
// router.get('/my/applications', (req, res, next) => leaveController.getMyApplications(req, res, next));
// router.post('/my/apply', (req, res, next) => leaveController.apply(req, res, next)); // Reuse apply
// router.get('/my/policies', (req, res, next) => leaveController.getLeavePolicy(req, res, next)); // Reuse policies
export default router;
