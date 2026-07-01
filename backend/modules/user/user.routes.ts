import { Router } from 'express';
import { UserController } from './user.controller';
import { authMiddleware } from '../../src/middlewares/auth.middleware';
import { tenantIsolationMiddleware } from '../../src/middlewares/tenant.middleware';
import { validateRequest } from '../../src/middlewares/validation.middleware';
import { registerSchema, loginSchema, createUserSchema } from '../../src/common/validation';
import { requireAnyPermission, requirePermission } from '../../src/middlewares/rbac.middleware';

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
router.patch("/:id", requirePermission("users", "edit"), (req, res, next) => userController.updateUser(req, res, next));

// Get current logged-in user profile
router.get('/', (req, res, next) => userController.getUser(req, res, next));

// Get all users for the current tenant
router.get('/all', requirePermission("users", "view"), (req, res, next) => userController.getUsers(req, res, next));

// Internal User Creation: Admin adding a Manager or User to their company
router.post('/', requirePermission("users", "create"), (req, res, next) => userController.createMember(req, res, next));

// modules/user/user.route.ts
router.post('/:id/invite', requirePermission("users", "edit"), (req, res, next) => userController.sendInvitation(req, res, next));
// app.ts or user.routes.ts

router.get("/:id/roles", requireAnyPermission([{ resource: "users", action: "view" }, { resource: "roles", action: "view" }]), (req, res, next) => userController.getUserRoles(req, res, next));
router.delete("/:id/role", requirePermission("users", "edit"), (req, res, next) => userController.removeUserRole(req, res, next));

router.delete("/:id", requirePermission("users", "delete"), userController.deleteUser);



export default router;
