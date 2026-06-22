import { Response, NextFunction } from 'express';
import { DeviceService } from './device.service';
import { AuthRequest } from '../../src/middlewares/auth.middleware';
import { zkService } from '../../src/services/zk.service';
import logger from '../../src/common/logger';

const deviceService = new DeviceService();

export class DeviceController {
  async create(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId; // From tenantIsolationMiddleware
      const device = await deviceService.create(req.body, tenantId!);
      res.status(201).json(device);
    } catch (error) {
      next(error);
    }
  }

  async getAll(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId;
      const devices = await deviceService.getAll(tenantId!);
      res.json(devices);
    } catch (error) {
      next(error);
    }
  }

async syncDeviceLogs(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const id = req.params.id as string;

    if(!req.user?.id) {
      throw new Error("Only tenant admins can trigger device sync.");
    }
    // Trigger the sync in the background
    // We don't 'await' this so the user gets an immediate response
    zkService.fetchAttendance(id).catch((err:any) => {
      logger.error(`Background sync failed for device ${id}:`, err);
    });

    res.json({ 
      success: true, 
      message: "Sync started in background. Check back in a few moments." 
    });
  } catch (error) {
    next(error);
  }
}

async resyncDevice(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    
    if (!req.tenantId) {
      throw new Error("Unauthorized: Only admins can resync devices.");
    }

    // Since deleting and fetching can take time, we'll run it in the background
    deviceService.clearAndResync(req.tenantId as string).catch((err) => {
      logger.error(`Resync failed for device `, err);
    });

    res.json({
      success: true,
      message: "Existing records deleted. Resync started in background."
    });
  } catch (error) {
    next(error);
  }
}

}

