import { Router } from 'express';
import { TenantSettingController } from './tenant.controller';
import { HolidayController } from '../holiday/holiday.controller';
import { validateRequest } from '../../src/middlewares/validation.middleware';
import { updateTenantSettingSchema } from '../../src/common/validation';
import { upload } from '../../src/middlewares/upload.middleware';
import { authMiddleware } from '../../src/middlewares/auth.middleware'; // Import your auth middleware

const router = Router();
const tenantSettingController = new TenantSettingController();
const holidayController = new HolidayController();

// Apply authMiddleware to all routes in this router if they all require a logged-in tenant
router.use(authMiddleware); 

// Settings
router.get('/settings', (req, res, next) => tenantSettingController.getSettings(req, res, next));
router.put('/settings', validateRequest(updateTenantSettingSchema), (req, res, next) => tenantSettingController.updateSettings(req, res, next));

/**
 * Image Upload Route
 * ORDER MATTERS: 
 * 1. authMiddleware (sets req.tenantId)
 * 2. upload.single (uses req.tenantId for folder path)
 * 3. controller (uses req.tenantId for DB update)
 */
router.post(
  '/settings/upload-logo', 
  upload.single('logo'), 
  (req, res, next) => tenantSettingController.uploadLogo(req, res, next)
);

// Holidays
router.get('/holidays', (req, res, next) => holidayController.getAll(req, res, next));
router.post('/holidays', (req, res, next) => holidayController.create(req, res, next));
router.put('/holidays/:id', (req, res, next) => holidayController.update(req, res, next));
router.delete('/holidays/:id', (req, res, next) => holidayController.delete(req, res, next));

export default router;
