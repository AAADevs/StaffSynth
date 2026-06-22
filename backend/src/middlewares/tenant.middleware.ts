// src/middlewares/tenant.middleware.ts
import { Response, NextFunction } from 'express';

export const tenantIsolationMiddleware = (req: any, res: Response, next: NextFunction) => {
  // Check if authMiddleware actually succeeded
  if (!req.user || !req.user.tenantId) {
    return res.status(403).json({ 
      success: false, 
      message: "Access denied. Tenant context missing." 
    });
  }

  // Attach tenantId directly to req for easy access in controllers
  req.tenantId = req.user.tenantId;
  
  next();
};
