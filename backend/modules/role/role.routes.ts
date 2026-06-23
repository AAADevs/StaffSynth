import { Router } from "express";
import { RoleController } from "./role.controller";
import { requireAnyPermission, requirePermission } from "../../src/middlewares/rbac.middleware";

const router = Router();
const controller = new RoleController();

// This handles GET /api/roles/permissions (mapped as /api/permissions in app.ts)
router.get("/permissions", requirePermission("permissions", "view"), (req: any, res: any, next: any) => controller.listAllAvailablePermissions(req, res, next));

router.get("/", requirePermission("roles", "view"), (req, res, next) => controller.getAll(req, res, next));
router.post("/", requirePermission("roles", "create"), (req, res, next) => controller.create(req, res, next));
router.patch("/:id", requirePermission("roles", "edit"), (req: any, res: any, next: any) => controller.update(req, res, next));
router.post("/assign", requirePermission("users", "edit"), (req, res, next) => controller.assign(req, res, next));
router.delete("/:id", requirePermission("roles", "delete"), (req: any, res: any, next: any) => controller.delete(req, res, next));

// Role specific
router.get("/:id/permissions", requireAnyPermission([{ resource: "roles", action: "view" }, { resource: "permissions", action: "view" }]), (req: any, res: any, next: any) => controller.getPermissionsByRole(req, res, next));
router.put("/:id/permissions", requireAnyPermission([{ resource: "roles", action: "edit" }, { resource: "permissions", action: "edit" }]), (req: any, res: any, next: any) => controller.updateRolePermissions(req, res, next));

export default router;
