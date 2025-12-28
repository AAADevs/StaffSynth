import { Request, Response, NextFunction } from 'express';
import { storage } from '../storage';
import { BiometricDeviceService } from '../services/biometric-device-service';

/**
 * Middleware to enforce role-based remote device access
 * 
 * Rules:
 * - Office IP access: Always allowed
 * - Remote access: Only for admin/super_admin if allowRemoteAdminAccess=true
 * - All remote actions are logged
 * - Blocks if allowRemoteAdminAccess=false for remote requests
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
      const userEmail = req.user?.email || "unknown";

      const device = await storage.getBiometricDevice(deviceId, companyId);
      if (!device) {
        res.status(404).json({ error: "Device not found" });
        return;
      }

      if (device.companyId !== companyId) {
        res.status(403).json({ error: "Device does not belong to your company" });
        return;
      }

      const clientIP = BiometricDeviceService.extractClientIP(req);
      if (!clientIP) {
        res.status(400).json({ error: "Could not determine request source IP" });
        return;
      }

      const companySettings = await storage.getCompanySettings(companyId);
      const allowedStaticIps = companySettings?.allowedStaticIps || [];
      const deviceIP = (device as any).ipAddress;

      let isRemote = true;
      let isOfficeIP = false;

      const normalizeIP = (ip: string): string => {
        const ipOnly = ip.split(':')[0];
        return ipOnly.replace(/^::ffff:/, '');
      };

      if (deviceIP) {
        const normalizedClientIP = normalizeIP(clientIP);
        const normalizedDeviceIP = normalizeIP(deviceIP);
        isOfficeIP = normalizedClientIP === normalizedDeviceIP;
        isRemote = !isOfficeIP;
      }

      if (!isOfficeIP && allowedStaticIps.length > 0) {
        const normalizedClientIP = normalizeIP(clientIP);
        const isAllowedStaticIP = allowedStaticIps.some((allowedIP: string) => {
          const normalizedAllowedIP = normalizeIP(allowedIP);
          return normalizedAllowedIP === normalizedClientIP;
        });
        if (isAllowedStaticIP) {
          isOfficeIP = true;
          isRemote = false;
        }
      }

      let allowed = false;
      let reason: string | null = null;

      if (isOfficeIP) {
        allowed = true;
        reason = "Office IP access";
      } else {
        if (!(device as any).allowRemoteAdminAccess) {
          allowed = false;
          reason = "Remote admin access is disabled for this device";
        } else {
          const normalizedRole = userRole.toLowerCase().replace(/[\s-]/g, "_");
          const isAdmin = normalizedRole === "admin" || normalizedRole === "super_admin";
          if (isAdmin) {
            allowed = true;
            reason = "Remote admin access granted";
          } else {
            allowed = false;
            reason = "Remote access requires admin or super_admin role";
          }
        }
      }

      const userAgent = req.headers['user-agent'] || null;
      const requestId = req.headers['x-request-id'] || null;

      await storage.createAdminDeviceAuditLog({
        deviceId,
        companyId,
        action,
        accessedBy: userId,
        ipAddress: clientIP,
        isRemote,
        allowed,
        reason: allowed ? null : reason,
        userAgent: typeof userAgent === 'string' ? userAgent : null,
        requestId: typeof requestId === 'string' ? requestId : null,
      });

      if (!allowed) {
        res.status(403).json({
          error: "Access denied",
          message: reason,
          isRemote: true,
          allowRemoteAdminAccess: (device as any).allowRemoteAdminAccess || false,
        });
        return;
      }

      if (isRemote && allowed) {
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

