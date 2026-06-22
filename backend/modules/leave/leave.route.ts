import { Router } from 'express';
import { LeaveController } from './leave.controller';

const router = Router();
const leaveController = new LeaveController();

// Balance check
router.get('/balance', (req, res, next) => leaveController.getBalance(req, res, next));
router.get('/all-balances', (req, res, next) => leaveController.getAllBalances(req, res, next));
router.post('/balance/adjust', (req, res, next) => leaveController.adjustBalance(req, res, next));

// Leave Applications
router.get('/applications', (req, res, next) => leaveController.getLeaveApplications(req, res, next));
router.post('/apply', (req, res, next) => leaveController.apply(req, res, next));
router.patch('/application/:id/status', (req, res, next) => leaveController.updateStatus(req, res, next));

// Policies
router.get('/policy', (req, res, next) => leaveController.getLeavePolicy(req, res, next));
router.post('/policy', (req, res, next) => leaveController.createPolicy(req, res, next));


// --- Employee Self-Service Routes ---
// Note: We use /my prefix to clearly distinguish from Admin routes
// router.get('/my/balance', (req, res, next) => leaveController.getMyBalance(req, res, next));
// router.get('/my/applications', (req, res, next) => leaveController.getMyApplications(req, res, next));
// router.post('/my/apply', (req, res, next) => leaveController.apply(req, res, next)); // Reuse apply
// router.get('/my/policies', (req, res, next) => leaveController.getLeavePolicy(req, res, next)); // Reuse policies
export default router;
