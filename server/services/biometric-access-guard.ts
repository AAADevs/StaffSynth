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
      requiresOverride: false,
    };
  }

  // Log user object for debugging role detection
  console.log("[BiometricAccessGuard] User object:", {
    hasUser: !!req.user,
    userId: req.user?.id || req.user?.claims?.sub || "unknown",
    role: req.user?.role,
    roleType: typeof req.user?.role,
    userKeys: req.user ? Object.keys(req.user) : [],
    fullUser: req.user ? JSON.stringify(req.user, null, 2) : "no user"
  });

  // Extract role from user object - ensure we read from user.role directly
  const userId = req.user?.claims?.sub || req.user?.id || "unknown";
  const userRole = req.user?.role;
  
  if (!userRole || typeof userRole !== 'string') {
    console.warn("[BiometricAccessGuard] Role missing or invalid:", {
      userRole,
      roleType: typeof userRole,
      availableKeys: req.user ? Object.keys(req.user) : []
    });
    return {
      allowed: false,
      errorCode: "ROLE_MISSING",
      message: `User role is missing or invalid. Role: ${userRole}, Type: ${typeof userRole}`,
      requiresOverride: false,
    };
  }
  
  const normalizedRole = userRole.toLowerCase().replace(/[\s-]/g, "_");
  console.log("[BiometricAccessGuard] Role detection:", {
    originalRole: userRole,
    normalizedRole,
    userId
  });
  
  const clientIP = BiometricDeviceService.extractClientIP(req);
  const deviceIP = device.ipAddress;

  // Log IP resolution for audit/debug (helps identify Cloudflare vs real IP issues)
  const ipResolutionLog: any = {
    resolvedClientIP: clientIP,
    deviceIP: deviceIP,
    cfConnectingIP: req.headers['cf-connecting-ip'],
    xForwardedFor: req.headers['x-forwarded-for'],
    reqIP: req.ip,
    reqConnectionRemoteAddress: req.connection?.remoteAddress,
    action,
  };

  // Handle internal server request (null IP = all IPs were loopback/private)
  if (clientIP === null) {
    ipResolutionLog.ipSkippedReason = "All resolved IPs were loopback/private (internal server request)";
    console.log("[BiometricAccessGuard] IP resolution (INTERNAL REQUEST):", ipResolutionLog);

    // Internal server request - allow super_admin and admin, deny employees
    // normalizedRole is already defined above
    
    if (normalizedRole === "super_admin" || normalizedRole === "admin") {
      // Log internal request access
      const userAgent = req.headers['user-agent'] || null;
      const requestId = req.headers['x-request-id'] || null;
      
      await storage.createBiometricAccessOverride({
        deviceId: device.id,
        companyId,
        userId,
        userRole,
        requestIp: "INTERNAL_REQUEST",
        overrideReason: "Internal server request (loopback/private IP detected)",
        action,
        userAgent: typeof userAgent === 'string' ? userAgent : null,
        requestId: typeof requestId === 'string' ? requestId : null,
      });

      return {
        allowed: true,
        message: normalizedRole === "super_admin" 
          ? "Super admin internal request access granted"
          : "Admin internal request access granted",
        requiresOverride: false,
        isRemote: false,
        isOfficeIP: false,
      };
    }

    // Employees are denied even for internal requests (security requirement)
    return {
      allowed: false,
      errorCode: "IP_UNKNOWN",
      message: "Internal server request detected but access denied for employee role",
      requiresOverride: false,
    };
  }

  // External request with valid public IP - proceed with normal IP validation
  ipResolutionLog.ipSkippedReason = null;
  console.log("[BiometricAccessGuard] IP resolution:", ipResolutionLog);

  const companySettings = await storage.getCompanySettings(companyId);
  const allowedStaticIps = companySettings?.allowedStaticIps || [];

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

  // Extract overrideReason from request body or query
  // Note: Frontend sends {} when overrideReason is empty string, so we need to detect confirmation differently
  const overrideReasonRaw = req.body?.overrideReason ?? req.query?.overrideReason;
  const overrideReason = overrideReasonRaw !== undefined 
    ? (typeof overrideReasonRaw === 'string' ? overrideReasonRaw : String(overrideReasonRaw))
    : null;
  
  const userAgent = req.headers['user-agent'] || null;
  const requestId = req.headers['x-request-id'] || null;

  // Role-based override logic
  if (normalizedRole === "super_admin") {
    // Super Admin: Allow immediately from any IP, log the access
    // No override flow required - immediate access
    const finalReason = overrideReason && overrideReason.trim().length > 0 
      ? overrideReason.trim() 
      : null;

    await storage.createBiometricAccessOverride({
      deviceId: device.id,
      companyId,
      userId,
      userRole,
      requestIp: clientIP,
      overrideReason: finalReason,
      action,
      userAgent: typeof userAgent === 'string' ? userAgent : null,
      requestId: typeof requestId === 'string' ? requestId : null,
    });

    return {
      allowed: true,
      message: "Super admin access granted",
      requiresOverride: false, // No override needed - immediate access
      isRemote: true,
      isOfficeIP: false,
    };
  }

  if (normalizedRole === "admin") {
    // Admin requires overrideReason to be provided
    if (!overrideReason || typeof overrideReason !== 'string' || overrideReason.trim().length === 0) {
      return {
        allowed: false,
        errorCode: "DEVICE_IP_RESTRICTED",
        message: "Admin override requires a reason. Please provide overrideReason in request body.",
        requiresOverride: true, // Admin can override with reason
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

  // Employee or other roles: cannot override IP restrictions
  return {
    allowed: false,
    errorCode: "DEVICE_IP_RESTRICTED",
    message: "Access denied: Request IP does not match device IP. Only admin and super_admin can override.",
    requiresOverride: false, // Employees cannot override
    isRemote: true,
    isOfficeIP: false,
  };
}

