import { Router } from "express";
import { AssetController } from "./asset.controller";
import { requirePermission } from "../../src/middlewares/rbac.middleware";
import { validateRequest } from "../../src/middlewares/validation.middleware";
import { createAssetSchema, employeeIdParamSchema } from "../../src/common/validation";

const router = Router();
const assetController = new AssetController();

router.get("/", requirePermission("employees", "view"), (req, res, next) =>
  assetController.list(req, res, next),
);

router.post(
  "/",
  requirePermission("employees", "create"),
  validateRequest(createAssetSchema),
  (req, res, next) => assetController.create(req, res, next),
);

router.get(
  "/employee/:employeeId",
  requirePermission("employees", "view"),
  validateRequest(employeeIdParamSchema, "params"),
  (req, res, next) => assetController.listEmployeeAssignments(req, res, next),
);

export default router;
