import { Router } from "express";
import { RoleController } from "./role.controller";

const router = Router();
const controller = new RoleController();

router.get("/", (req, res, next) => controller.getAll(req, res, next));
router.post("/", (req, res, next) => controller.create(req, res, next));
router.patch("/:id", (req: any, res: any, next: any) => controller.update(req, res, next));
router.post("/assign", (req, res, next) => controller.assign(req, res, next));
router.delete("/:id", (req: any, res: any, next: any) => controller.delete(req, res, next));

// This handles GET /api/roles/permissions (mapped as /api/permissions in app.ts)
router.get("/permissions", (req: any, res: any, next: any) => controller.listAllAvailablePermissions(req, res, next));

// Role specific
router.get("/:id/permissions", (req: any, res: any, next: any) => controller.getPermissionsByRole(req, res, next));
router.put("/:id/permissions", (req: any, res: any, next: any) => controller.updateRolePermissions(req, res, next));

export default router;
