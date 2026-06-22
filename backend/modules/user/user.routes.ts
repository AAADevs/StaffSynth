import { Router } from 'express';
import { UserController } from './user.controller';
import { authMiddleware } from '../../src/middlewares/auth.middleware';
import { tenantIsolationMiddleware } from '../../src/middlewares/tenant.middleware';
import { validateRequest } from '../../src/middlewares/validation.middleware';
import { registerSchema, loginSchema, createUserSchema } from '../../src/common/validation';

const router = Router();
const userController = new UserController();

// --- Public Routes ---
// Public registration creates a NEW Tenant and an ADMIN User
router.post('/register', validateRequest(registerSchema), (req, res, next) => userController.register(req, res, next));
router.post('/login', validateRequest(loginSchema), (req, res, next) => userController.login(req, res, next));

// --- Protected Routes (Tenant-Specific) ---
// Apply middlewares to all routes below this line
router.use(authMiddleware);
router.use(tenantIsolationMiddleware);
router.patch("/:id", (req, res, next) => userController.updateUser(req, res, next));

// Get current logged-in user profile
router.get('/', (req, res, next) => userController.getUser(req, res, next));

// Get all users for the current tenant
router.get('/all', (req, res, next) => userController.getUsers(req, res, next));

// Internal User Creation: Admin adding a Manager or User to their company
router.post('/', (req, res, next) => userController.createMember(req, res, next));

// modules/user/user.route.ts
router.post('/:id/invite', (req, res, next) => userController.sendInvitation(req, res, next));
// app.ts or user.routes.ts

router.get("/:id/roles", (req, res, next) => userController.getUserRoles(req, res, next));

router.delete("/:id", authMiddleware, userController.deleteUser);



export default router;
