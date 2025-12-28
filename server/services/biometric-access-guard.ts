import { Request } from 'express';
import { storage } from '../storage';
import { BiometricDeviceService } from './biometric-device-service';

export interface BiometricAccessResult {
  allowed: boolean;
  errorCode?: string;
  message: string;
  requiresOverride?: boolean;
  isRemote?: boolean;
  isOfficeIP?: boolean;
}

/**
 * Centralized guard for biometric device access with role-based IP override
 * 
 * Rules:
 * 1. Default: Request IP must match device IP (strict mode)
 * 2. Super Admin: Always allowed from any IP (auto-logged)
 * 3. Admin: Allowed from any IP if overrideReason provided (logged with reason)
 * 4. Employee: Always denied (403)
 * 
 * This guard is called BEFORE access is granted and logs all overrides.
 */
export async function validateBiometricAccess(
  req: any,
  device: any,
  action: string
): Promise<BiometricAccessResult> {
  const companyId = req.user?.companyId;
  if (!companyId) {
    return {
      allowed: false,
      errorCode: "COMPANY_REQUIRED",
      message: "User must be associated with a company",
    };
  }

  const userId = req.user?.claims?.sub || req.user?.id || "unknown";
  const userRole = req.user?.role || "unknown";
  const normalizedRole = userRole.toLowerCase().replace(/[\s-]/g, "_");
  
  const clientIP = BiometricDeviceService.extractClientIP(req);
  if (!clientIP) {
    return {
      allowed: false,
      errorCode: "IP_UNKNOWN",
      message: "Could not determine request source IP",
    };
  }

  const companySettings = await storage.getCompanySettings(companyId);
  const allowedStaticIps = companySettings?.allowedStaticIps || [];
  const deviceIP = device.ipAddress;

  const normalizeIP = (ip: string): string => {
    const ipOnly = ip.split(':')[0];
    return ipOnly.replace(/^::ffff:/, '');
  };

  let isOfficeIP = false;
  let isRemote = true;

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

  if (isOfficeIP) {
    return {
      allowed: true,
      message: "Office IP access",
      isRemote: false,
      isOfficeIP: true,
    };
  }

  const overrideReason = (req.body?.overrideReason || req.query?.overrideReason || null) as string | null;
  const userAgent = req.headers['user-agent'] || null;
  const requestId = req.headers['x-request-id'] || null;

  if (normalizedRole === "super_admin") {
    await storage.createBiometricAccessOverride({
      deviceId: device.id,
      companyId,
      userId,
      userRole,
      requestIp: clientIP,
      overrideReason: null,
      action,
      userAgent: typeof userAgent === 'string' ? userAgent : null,
      requestId: typeof requestId === 'string' ? requestId : null,
    });

    return {
      allowed: true,
      message: "Super admin override granted",
      isRemote: true,
      isOfficeIP: false,
    };
  }

  if (normalizedRole === "admin") {
    if (!overrideReason || typeof overrideReason !== 'string' || overrideReason.trim().length === 0) {
      return {
        allowed: false,
        errorCode: "DEVICE_IP_RESTRICTED",
        message: "Admin override requires a reason. Please provide overrideReason in request body.",
        requiresOverride: true,
        isRemote: true,
        isOfficeIP: false,
      };
    }

    await storage.createBiometricAccessOverride({
      deviceId: device.id,
      companyId,
      userId,
      userRole,
      requestIp: clientIP,
      overrideReason: overrideReason.trim(),
      action,
      userAgent: typeof userAgent === 'string' ? userAgent : null,
      requestId: typeof requestId === 'string' ? requestId : null,
    });

    return {
      allowed: true,
      message: "Admin override granted with reason",
      isRemote: true,
      isOfficeIP: false,
    };
  }

  return {
    allowed: false,
    errorCode: "DEVICE_IP_RESTRICTED",
    message: "Access denied: Request IP does not match device IP. Only admin and super_admin can override.",
    requiresOverride: false,
    isRemote: true,
    isOfficeIP: false,
  };
}

