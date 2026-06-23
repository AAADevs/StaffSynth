// modules/device/device.route.ts
import { Router } from "express";
import { DeviceController } from "./device.controller";
import { CompatController } from "../compat/compat.controller";
import { validateRequest } from "../../src/middlewares/validation.middleware";
import { createDeviceSchema, idParamSchema } from "../../src/common/validation";
import { requirePermission } from "../../src/middlewares/rbac.middleware";

const router = Router();
const deviceController = new DeviceController();
const compatController = new CompatController();

/**
 * @route   POST /api/devices
 * @desc    Create a new biometric device
 */
router.post(
  "/",
  requirePermission("biometric_devices", "create"),
  (req, res, next) => deviceController.create(req, res, next)
);

/**
 * @route   GET /api/devices
 * @desc    Get all devices for the tenant
 */
router.get(
  "/",
  requirePermission("biometric_devices", "view"),
  (req, res, next) => deviceController.getAll(req, res, next)
);

/**
 * @route   POST /api/devices/:id/sync
 * @desc    Manually trigger log synchronization for a specific device
 */
router.post(
  "/:id/sync",
  requirePermission("biometric_devices", "manage"),
  validateRequest(idParamSchema, "params"),
  (req, res, next) => deviceController.syncDeviceLogs(req, res, next)
);


router.post(
  "/resync",
  requirePermission("biometric_devices", "manage"),
  (req, res, next) => deviceController.resyncDevice(req, res, next)
);

/** Bulk CSV log import (alias for /api/biometric-devices/:id/logs/upload) */
router.post("/:id/logs/upload", requirePermission("biometric_devices", "manage"), (req, res, next) =>
  compatController.uploadDeviceLogs(req, res, next),
);

export default router;
