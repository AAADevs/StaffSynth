import { Request } from 'express';
import { storage } from '../storage';

export interface BiometricAccessResult {
  allowed: boolean;
  errorCode?: string;
  message: string;
  requiresOverride?: boolean;
  isRemote?: boolean;
  isOfficeIP?: boolean;
}

export interface BiometricAccessOptions {
  source?: "USER" | "SYSTEM";
}

/**
 * Centralized guard for biometric device access with role-based IP override
 * 
 * USER Actions (browser-initiated):
 * 1. Default: Request IP must match device IP (strict mode)
 * 2. Super Admin: Always allowed from any IP (auto-logged)
 * 3. Admin: Allowed from any IP if overrideReason provided (logged with reason)
 * 4. Employee: Always denied (403)
 * 
 * SYSTEM Actions (server-initiated):
 * - Skip static IP validation
 * - Skip role validation
 * - Always allowed (server-trusted)
 * - Logged as SYSTEM_SYNC for audit
 * 
 * This guard is called BEFORE access is granted and logs all overrides.
 */
export async function validateBiometricAccess(
  req: any,
  device: any,
  action: string,
  options?: BiometricAccessOptions
): Promise<BiometricAccessResult> {
  const source = options?.source || "USER";

  try {
    // SYSTEM actions: Server-trusted operations (sync, scheduled jobs, punch ingestion)
    // MUST be checked FIRST before any IP extraction, role validation, or static IP checks
    // SYSTEM actions NEVER resolve client IP, validate static IP, validate role, or require overrideReason
    if (source === "SYSTEM") {
      const companyId = device.companyId;
      if (!companyId) {
        return {
          allowed: false,
          errorCode: "DEVICE_COMPANY_MISSING",
          message: "Device must be associated with a company",
          requiresOverride: false,
        };
      }

      // Log system action for audit (NO IP extraction, NO role validation)
      try {
        await storage.createBiometricAccessOverride({
          deviceId: device.id,
          companyId,
          userId: "SYSTEM",
          userRole: "SYSTEM",
          requestIp: "SERVER_INITIATED",
          overrideReason: "SYSTEM_TRUSTED_OPERATION",
          action: action || "SYSTEM_SYNC",
          userAgent: null,
          requestId: null,
        } as any);
      } catch (auditError) {
        // Log audit error but don't block system operations
        console.error("[BiometricAccessGuard] Failed to log SYSTEM action audit:", auditError);
      }

      return {
        allowed: true,
        message: "System action authorized (server-trusted)",
        requiresOverride: false,
      };
    }

    // USER actions: Browser-initiated operations (test-connection, manual sync from UI)
    // Apply full user-based validation
    // Runtime environment check - log and warn if NODE_ENV is undefined
    const nodeEnv = process.env.NODE_ENV;
    const devDisableStaticIP = process.env.DEV_DISABLE_STATIC_IP;
    
    if (!nodeEnv) {
      console.warn("[BiometricAccessGuard] WARNING: NODE_ENV is undefined. Production security may be compromised.");
    }

    // Extract client IP early for logging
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
    const deviceIP = device.ipAddress;

    // Log environment and IP resolution at the TOP for debugging
    console.log("[BiometricAccessGuard] Environment and IP resolution:", {
      NODE_ENV: nodeEnv || "UNDEFINED",
      DEV_DISABLE_STATIC_IP: devDisableStaticIP || "not set",
      resolvedClientIP: clientIP,
      deviceIP: deviceIP,
      cfConnectingIP: req.headers['cf-connecting-ip'],
      xForwardedFor: req.headers['x-forwarded-for'],
      reqIP: req.ip,
      reqConnectionRemoteAddress: req.connection?.remoteAddress,
      action,
      source: "USER",
    });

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

  // Log IP resolution for audit/debug (clientIP and deviceIP already extracted above)
  const ipResolutionLog: any = {
    resolvedClientIP: clientIP,
    deviceIP: deviceIP,
    cfConnectingIP: req.headers['cf-connecting-ip'],
    xForwardedFor: req.headers['x-forwarded-for'],
    reqIP: req.ip,
    reqConnectionRemoteAddress: req.connection?.remoteAddress,
    action,
  };

  // Handle internal server request (null IP = all IPs were loopback/private or unresolvable)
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
      } as any);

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

  // Check if this action should skip IP validation
  // STATIC_IP checks apply ONLY to: test-connection, manual diagnostic actions
  // Server-initiated sync actions skip IP validation entirely
  const normalizedAction = action.toLowerCase().replace(/[\s-]/g, "_");
  const actionsRequiringIPCheck = ["test_connection", "test-connection", "manual_diagnostic"];
  const shouldSkipIPCheck = !actionsRequiringIPCheck.includes(normalizedAction);
  
  // Server-initiated sync actions (ATTENDANCE_SYNC) skip IP validation entirely
  // These are background jobs that may originate from Cloudflare edge IPs
  // Normalized action will be "attendance_sync" for both "ATTENDANCE_SYNC" and "sync-attendance"
  const isServerInitiatedSync = normalizedAction === "attendance_sync" || normalizedAction === "sync_attendance";
  
  if (isServerInitiatedSync) {
    ipResolutionLog.ipSkippedReason = "Server-initiated sync action - IP validation skipped";
    ipResolutionLog.skippedStaticIpCheck = true;
    console.log("[BiometricAccessGuard] IP resolution (SERVER SYNC - IP CHECK SKIPPED):", ipResolutionLog);

    // Server-initiated sync: allow admin and super_admin, deny employees
    if (normalizedRole === "super_admin" || normalizedRole === "admin") {
      const userAgent = req.headers['user-agent'] || null;
      const requestId = req.headers['x-request-id'] || null;
      
      await storage.createBiometricAccessOverride({
        deviceId: device.id,
        companyId,
        userId,
        userRole,
        requestIp: clientIP || "SERVER_INITIATED",
        overrideReason: "SERVER_INITIATED_SYNC",
        action,
        userAgent: typeof userAgent === 'string' ? userAgent : null,
        requestId: typeof requestId === 'string' ? requestId : null,
      } as any);

      return {
        allowed: true,
        message: normalizedRole === "super_admin" 
          ? "Super admin server-initiated sync access granted"
          : "Admin server-initiated sync access granted",
        requiresOverride: false,
        isRemote: false,
        isOfficeIP: false,
      };
    }

    // Employees are denied even for server-initiated sync (security requirement)
    return {
      allowed: false,
      errorCode: "ACCESS_DENIED",
      message: "Server-initiated sync access denied for employee role",
      requiresOverride: false,
    };
  }

  // Check if we're in local development mode
  // STATIC_IP validation is disabled in development to allow local testing
  const isLocalDevelopment = 
    process.env.NODE_ENV === "development" || 
    process.env.DEV_DISABLE_STATIC_IP === "true";
  
  // In local development, skip static IP validation but still enforce role checks
  if (isLocalDevelopment) {
    console.log("[BiometricAccessGuard] LOCAL_DEV_BYPASS_ACTIVE - Static IP validation disabled for local development");
    ipResolutionLog.ipSkippedReason = "LOCAL_DEVELOPMENT - Static IP validation disabled";
    ipResolutionLog.skippedStaticIpCheck = true;
    console.log("[BiometricAccessGuard] IP resolution (LOCAL DEV - IP CHECK SKIPPED):", ipResolutionLog);

    // Local dev: allow admin and super_admin, deny employees
    // Role validation still enforced for security
    if (normalizedRole === "super_admin" || normalizedRole === "admin") {
      const userAgent = req.headers['user-agent'] || null;
      const requestId = req.headers['x-request-id'] || null;
      
      await storage.createBiometricAccessOverride({
        deviceId: device.id,
        companyId,
        userId,
        userRole,
        requestIp: clientIP || "LOCAL_DEV",
        overrideReason: "LOCAL_DEVELOPMENT - Static IP validation disabled",
        action,
        userAgent: typeof userAgent === 'string' ? userAgent : null,
        requestId: typeof requestId === 'string' ? requestId : null,
      } as any);

      return {
        allowed: true,
        message: normalizedRole === "super_admin" 
          ? "Super admin local development access granted"
          : "Admin local development access granted",
        requiresOverride: false,
        isRemote: false,
        isOfficeIP: false,
      };
    }

    // Employees are denied even in local development (security requirement)
    return {
      allowed: false,
      errorCode: "ACCESS_DENIED",
      message: "Local development access denied for employee role",
      requiresOverride: false,
    };
  }

  // Production/Staging: External request with valid public IP - proceed with normal IP validation
  // STATIC_IP checks apply ONLY to: test-connection, manual diagnostic actions
  console.log("[BiometricAccessGuard] STATIC_IP_CHECK_ENFORCED - Production/staging mode, IP validation active");
  ipResolutionLog.ipSkippedReason = null;
  ipResolutionLog.skippedStaticIpCheck = false;
  console.log("[BiometricAccessGuard] IP resolution:", ipResolutionLog);

  const companySettings = await storage.getCompanySettings(companyId);
  const allowedStaticIps = companySettings?.allowedStaticIps || [];

  const normalizeIP = (ip: string): string => {
    const ipOnly = ip.split(':')[0];
    return ipOnly.replace(/^::ffff:/, '');
  };

  // Check if client IP is a Cloudflare edge IP (162.158.0.0/16)
  // These must NEVER be used for device IP comparison
  const isCloudflareIP = (ip: string): boolean => {
    const normalized = normalizeIP(ip);
    // Cloudflare edge IP range: 162.158.0.0/16
    return normalized.startsWith('162.158.');
  };

  // Reject Cloudflare edge IPs for device comparison
  if (clientIP && isCloudflareIP(clientIP)) {
    console.warn("[BiometricAccessGuard] Cloudflare edge IP detected - cannot use for device IP comparison:", {
      cloudflareIP: clientIP,
      deviceIP: deviceIP,
      action,
    });
    
    // For Cloudflare IPs, treat as if IP is unknown and require override flow
    // This ensures we never compare Cloudflare IPs to device IPs
    const overrideReasonRaw = req.body?.overrideReason ?? req.query?.overrideReason;
    const overrideReason = overrideReasonRaw !== undefined 
      ? (typeof overrideReasonRaw === 'string' ? overrideReasonRaw : String(overrideReasonRaw))
      : null;
    
    const userAgent = req.headers['user-agent'] || null;
    const requestId = req.headers['x-request-id'] || null;

    // Only allow super_admin and admin with override
    if (normalizedRole === "super_admin") {
      await storage.createBiometricAccessOverride({
        deviceId: device.id,
        companyId,
        userId,
        userRole,
        requestIp: clientIP,
        overrideReason: overrideReason && overrideReason.trim().length > 0 ? overrideReason.trim() : null,
        action,
        userAgent: typeof userAgent === 'string' ? userAgent : null,
        requestId: typeof requestId === 'string' ? requestId : null,
      } as any);

      return {
        allowed: true,
        message: "Super admin access granted (Cloudflare IP detected)",
        requiresOverride: false,
        isRemote: true,
        isOfficeIP: false,
      };
    }

    if (normalizedRole === "admin") {
      if (!overrideReason || typeof overrideReason !== 'string' || overrideReason.trim().length === 0) {
        return {
          allowed: false,
          errorCode: "DEVICE_IP_RESTRICTED",
          message: "Cloudflare edge IP detected. Admin override requires a reason. Please provide overrideReason in request body.",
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
      } as any);

      return {
        allowed: true,
        message: "Admin override granted with reason (Cloudflare IP detected)",
        isRemote: true,
        isOfficeIP: false,
      };
    }

    return {
      allowed: false,
      errorCode: "DEVICE_IP_RESTRICTED",
      message: "Cloudflare edge IP detected. Access denied for employee role.",
      requiresOverride: false,
      isRemote: true,
      isOfficeIP: false,
    };
  }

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
    } as any);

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
    } as any);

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
  } catch (error: any) {
    // Harden guard: NEVER throw uncaught errors
    // All failures must return structured JSON errors
    console.error("[BiometricAccessGuard] Error in validateBiometricAccess:", {
      error: error.message,
      stack: error.stack,
      action,
      deviceId: device?.id,
      userId: req.user?.id || req.user?.claims?.sub || "unknown",
    });
    
    return {
      allowed: false,
      errorCode: "ACCESS_GUARD_FAILURE",
      message: "Internal access control failure",
      requiresOverride: false,
    };
  }
}

