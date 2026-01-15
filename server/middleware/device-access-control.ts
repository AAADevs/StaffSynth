import { Request, Response, NextFunction } from 'express';
import { storage } from '../storage';
import { validateBiometricAccess } from '../services/biometric-access-guard';

/**
 * Middleware to enforce role-based remote device access with IP override support
 * 
 * Uses centralized validateBiometricAccess guard for consistent security
 */
export function requireDeviceAccess(action: string) {
  return async (req: any, res: Response, next: NextFunction): Promise<void> => {
    try {
      const deviceId = parseInt(req.params.id, 10);
      if (isNaN(deviceId)) {
        res.status(400).json({ error: "Invalid device ID" });
        return;
      }

      const companyId = req.user?.companyId;
      if (!companyId) {
        res.status(403).json({ error: "User must be associated with a company" });
        return;
      }

      const userId = req.user?.claims?.sub || req.user?.id || "unknown";
      const userRole = req.user?.role || "unknown";

      const device = await storage.getBiometricDevice(deviceId, companyId);
      if (!device) {
        res.status(404).json({ error: "Device not found" });
        return;
      }

      if (device.companyId !== companyId) {
        res.status(403).json({ 
          error: "Access denied",
          errorCode: "DEVICE_IP_RESTRICTED",
          message: "Device does not belong to your company",
          requiresOverride: false
        });
        return;
      }

      // USER actions: Apply full user-based validation (IP, role, override)
      const accessResult = await validateBiometricAccess(req, device, action, { source: "USER" });

      if (!accessResult.allowed) {
        const statusCode = accessResult.errorCode === "COMPANY_REQUIRED" || accessResult.errorCode === "IP_UNKNOWN" ? 400 : 403;
        res.status(statusCode).json({
          error: "Access denied",
          errorCode: accessResult.errorCode,
          message: accessResult.message,
          requiresOverride: accessResult.requiresOverride || false,
        });
        return;
      }

      // Extract client IP from request, handling Cloudflare and proxy headers
      let clientIP: string | null = null;
      const cfIP = req.headers['cf-connecting-ip'];
      if (cfIP && typeof cfIP === 'string') {
        clientIP = cfIP;
      } else {
        const xForwardedFor = req.headers['x-forwarded-for'];
        if (xForwardedFor) {
          const ips = typeof xForwardedFor === 'string' ? xForwardedFor.split(',') : xForwardedFor;
          const firstIP = typeof ips[0] === 'string' ? ips[0].trim() : null;
          if (firstIP) {
            clientIP = firstIP;
          }
        }
        if (!clientIP && req.ip) {
          clientIP = req.ip;
        }
        if (!clientIP) {
          const remoteAddress = req.connection?.remoteAddress || req.socket?.remoteAddress;
          if (remoteAddress) {
            clientIP = remoteAddress;
          }
        }
      }
      const deviceIP = (device as any).ipAddress;
      const normalizeIP = (ip: string): string => {
        const ipOnly = ip.split(':')[0];
        return ipOnly.replace(/^::ffff:/, '');
      };
      const normalizedClientIP = normalizeIP(clientIP || '');
      const normalizedDeviceIP = normalizeIP(deviceIP || '');
      const isOfficeIP = normalizedClientIP === normalizedDeviceIP;
      const isRemote = !isOfficeIP;

      if (isRemote) {
        await storage.updateBiometricDevice(deviceId, {
          lastRemoteAccessAt: new Date(),
          lastRemoteAccessBy: userId,
        } as any);
      }

      req.deviceAccessContext = {
        device,
        isRemote,
        isOfficeIP,
        clientIP,
      };

      next();
    } catch (error: any) {
      console.error(`[DeviceAccessControl] Error in requireDeviceAccess(${action}):`, error);
      res.status(500).json({ error: "Internal server error during access control check" });
    }
  };
}

