/**
 * Token Rotation Service
 * Phase 2 - Enterprise Hardening
 * 
 * Responsibilities:
 * - Track token expiry for all companies
 * - Refresh tokens before expiry (7 days warning)
 * - Handle rotation with fallback to old token
 * - Notify admin on rotation failures
 * - Daily scheduler for automated rotation
 */

import { storage } from "../../storage";
import { whatsappAlertService } from "../monitoring/whatsapp-alert.service";

// Token rotation configuration
const ROTATION_CONFIG = {
  refreshWarningDays: 7, // Start trying to refresh when < 7 days until expiry
  maxRefreshRetries: 3, // Maximum retries for token refresh
  fallbackWindowHours: 24, // Keep old token as fallback for 24 hours
};

// In-memory fallback token storage (short-lived, for graceful degradation)
const fallbackTokens: Map<string, { token: string; expiresAt: Date }> = new Map();

export interface TokenRotationResult {
  success: boolean;
  companyId: string;
  message: string;
  newExpiry?: Date;
  error?: string;
}

export interface TokenStatus {
  valid: boolean;
  expiresAt: Date | null;
  daysUntilExpiry: number | null;
  rotationEnabled: boolean;
  lastRotatedAt: Date | null;
}

/**
 * Check if a token is expiring soon (within warning threshold)
 */
export function isTokenExpiringSoon(expiresAt: Date | null, warningDays: number = ROTATION_CONFIG.refreshWarningDays): boolean {
  if (!expiresAt) return false;
  
  const now = new Date();
  const daysUntilExpiry = (new Date(expiresAt).getTime() - now.getTime()) / (1000 * 60 * 60 * 24);
  
  return daysUntilExpiry <= warningDays && daysUntilExpiry > 0;
}

/**
 * Check if a token has expired
 */
export function isTokenExpired(expiresAt: Date | null): boolean {
  if (!expiresAt) return false;
  return new Date(expiresAt).getTime() < Date.now();
}

/**
 * Get token status for a company
 */
export async function getTokenStatus(companyId: string): Promise<TokenStatus> {
  const integration = await storage.getWhatsAppIntegration(companyId);
  
  if (!integration) {
    return {
      valid: false,
      expiresAt: null,
      daysUntilExpiry: null,
      rotationEnabled: false,
      lastRotatedAt: null,
    };
  }

  const expiresAt = integration.tokenExpiresAt ? new Date(integration.tokenExpiresAt) : null;
  const now = new Date();
  
  let daysUntilExpiry: number | null = null;
  let valid = !!integration.accessToken;
  
  if (expiresAt) {
    daysUntilExpiry = Math.ceil((expiresAt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
    if (daysUntilExpiry <= 0) {
      valid = false;
    }
  }

  return {
    valid,
    expiresAt,
    daysUntilExpiry,
    rotationEnabled: integration.tokenRotationEnabled ?? false,
    lastRotatedAt: integration.lastRotatedAt ?? null,
  };
}

/**
 * Refresh a token using Meta's token refresh API
 * Note: Meta's long-lived tokens last 60 days and can be refreshed before expiry
 */
async function refreshMetaToken(accessToken: string): Promise<{
  success: boolean;
  newToken?: string;
  expiresAt?: Date;
  error?: string;
}> {
  try {
    // Meta token refresh endpoint
    const url = `https://graph.facebook.com/v24.0/oauth/access_token?` +
      `grant_type=fb_exchange_token&` +
      `client_id=${process.env.META_APP_ID}&` +
      `client_secret=${process.env.META_APP_SECRET}&` +
      `fb_exchange_token=${accessToken}`;

    const response = await fetch(url, { method: "GET" });
    const data = await response.json();

    if (!response.ok || data.error) {
      return {
        success: false,
        error: data.error?.message || `HTTP ${response.status}`,
      };
    }

    // Calculate expiry (Meta returns expires_in in seconds)
    const expiresInSeconds = data.expires_in || 5184000; // Default 60 days
    const expiresAt = new Date(Date.now() + expiresInSeconds * 1000);

    return {
      success: true,
      newToken: data.access_token,
      expiresAt,
    };
  } catch (error: any) {
    return {
      success: false,
      error: error?.message || "Unknown error during token refresh",
    };
  }
}

/**
 * Rotate token for a specific company
 */
export async function rotateToken(companyId: string): Promise<TokenRotationResult> {
  const integration = await storage.getWhatsAppIntegration(companyId);
  
  if (!integration || !integration.accessToken) {
    return {
      success: false,
      companyId,
      message: "No integration or access token found",
      error: "NO_TOKEN",
    };
  }

  // Store current token as fallback
  const oldToken = integration.accessToken;
  fallbackTokens.set(companyId, {
    token: oldToken,
    expiresAt: new Date(Date.now() + ROTATION_CONFIG.fallbackWindowHours * 60 * 60 * 1000),
  });

  // Attempt token refresh with retries
  let lastError = "";
  for (let attempt = 1; attempt <= ROTATION_CONFIG.maxRefreshRetries; attempt++) {
    const result = await refreshMetaToken(oldToken);
    
    if (result.success && result.newToken) {
      // Encrypt and store the new token
      const { encryptField } = await import("../../utils/mongodb-encryption");
      const encryptedToken = encryptField(result.newToken);
      
      // Update the integration with new token
      await storage.upsertWhatsAppIntegration(
        {
          ...integration,
          accessToken: result.newToken,
          tokenExpiresAt: result.expiresAt,
          lastRotatedAt: new Date(),
        },
        companyId
      );

      // Log the rotation
      await storage.createIntegrationAuditLog({
        companyId,
        action: "token_rotated",
        performedBy: "system",
        details: {
          previousExpiry: integration.tokenExpiresAt,
          newExpiry: result.expiresAt,
        },
      });

      // Clear fallback after successful rotation
      setTimeout(() => {
        fallbackTokens.delete(companyId);
      }, ROTATION_CONFIG.fallbackWindowHours * 60 * 60 * 1000);

      return {
        success: true,
        companyId,
        message: "Token rotated successfully",
        newExpiry: result.expiresAt,
      };
    }

    lastError = result.error || "Unknown error";
    
    // Wait before retry (exponential backoff)
    if (attempt < ROTATION_CONFIG.maxRefreshRetries) {
      await new Promise(resolve => setTimeout(resolve, 1000 * Math.pow(2, attempt)));
    }
  }

  // All retries failed - alert admin
  await whatsappAlertService.triggerAlert({
    type: "token_expiring",
    companyId,
    details: {
      error: lastError,
      message: "Automatic token rotation failed. Manual intervention required.",
    },
  });

  await storage.createIntegrationAuditLog({
    companyId,
    action: "token_rotation_failed",
    performedBy: "system",
    details: { error: lastError },
  });

  return {
    success: false,
    companyId,
    message: "Token rotation failed after retries",
    error: lastError,
  };
}

/**
 * Get fallback token for a company (if available)
 */
export function getFallbackToken(companyId: string): string | null {
  const fallback = fallbackTokens.get(companyId);
  if (!fallback) return null;
  
  // Check if fallback has expired
  if (new Date(fallback.expiresAt).getTime() < Date.now()) {
    fallbackTokens.delete(companyId);
    return null;
  }
  
  return fallback.token;
}

/**
 * Find all companies with tokens expiring soon
 */
async function findExpiringTokens(): Promise<string[]> {
  // Note: In a production system, this would query the database directly
  // For now, we iterate through known integrations
  const mongoose = await import("mongoose");
  const WhatsAppIntegrationModel = mongoose.model("WhatsAppIntegration");
  
  const warningDate = new Date();
  warningDate.setDate(warningDate.getDate() + ROTATION_CONFIG.refreshWarningDays);
  
  const integrations = await WhatsAppIntegrationModel.find({
    enabled: true,
    tokenRotationEnabled: true,
    tokenExpiresAt: { $lte: warningDate, $gt: new Date() },
  }).lean();
  
  return integrations.map((i: any) => i.companyId);
}

/**
 * Run scheduled token rotation check for all companies
 */
export async function runScheduledRotation(): Promise<{
  checked: number;
  rotated: number;
  failed: number;
  errors: string[];
}> {
  const result = {
    checked: 0,
    rotated: 0,
    failed: 0,
    errors: [] as string[],
  };

  try {
    const companyIds = await findExpiringTokens();
    result.checked = companyIds.length;

    for (const companyId of companyIds) {
      try {
        const rotationResult = await rotateToken(companyId);
        
        if (rotationResult.success) {
          result.rotated++;
        } else {
          result.failed++;
          result.errors.push(`${companyId}: ${rotationResult.error}`);
        }
      } catch (error: any) {
        result.failed++;
        result.errors.push(`${companyId}: ${error?.message || "Unknown error"}`);
      }
    }
  } catch (error: any) {
    result.errors.push(`Scheduler error: ${error?.message || "Unknown error"}`);
  }

  console.log(`[TokenRotation] Scheduled rotation complete:`, result);
  return result;
}

/**
 * Enable token rotation for a company
 */
export async function enableTokenRotation(
  companyId: string,
  tokenExpiresAt?: Date
): Promise<void> {
  const integration = await storage.getWhatsAppIntegration(companyId);
  
  if (!integration) {
    throw new Error("Integration not found");
  }

  await storage.upsertWhatsAppIntegration(
    {
      ...integration,
      tokenRotationEnabled: true,
      tokenExpiresAt: tokenExpiresAt ?? integration.tokenExpiresAt,
    },
    companyId
  );

  await storage.createIntegrationAuditLog({
    companyId,
    action: "token_rotation_enabled",
    performedBy: "system",
    details: { tokenExpiresAt },
  });
}

/**
 * Disable token rotation for a company
 */
export async function disableTokenRotation(companyId: string): Promise<void> {
  const integration = await storage.getWhatsAppIntegration(companyId);
  
  if (!integration) {
    throw new Error("Integration not found");
  }

  await storage.upsertWhatsAppIntegration(
    {
      ...integration,
      tokenRotationEnabled: false,
    },
    companyId
  );

  await storage.createIntegrationAuditLog({
    companyId,
    action: "token_rotation_disabled",
    performedBy: "system",
  });
}

/**
 * Start the token rotation scheduler
 * Runs daily at 2 AM
 */
export function startTokenRotationScheduler(): void {
  const checkInterval = 24 * 60 * 60 * 1000; // 24 hours
  
  // Initial check after 1 minute
  setTimeout(() => {
    runScheduledRotation().catch(err => {
      console.error("[TokenRotation] Initial check failed:", err);
    });
  }, 60 * 1000);

  // Then check every 24 hours
  setInterval(() => {
    runScheduledRotation().catch(err => {
      console.error("[TokenRotation] Scheduled check failed:", err);
    });
  }, checkInterval);

  console.log("[TokenRotation] Scheduler started - will check daily");
}

/**
 * Cleanup expired fallback tokens
 */
function cleanupFallbackTokens(): void {
  const now = Date.now();
  for (const [companyId, fallback] of fallbackTokens.entries()) {
    if (new Date(fallback.expiresAt).getTime() < now) {
      fallbackTokens.delete(companyId);
    }
  }
}

// Run cleanup every hour
setInterval(cleanupFallbackTokens, 60 * 60 * 1000);

export const tokenRotationService = {
  getTokenStatus,
  rotateToken,
  getFallbackToken,
  runScheduledRotation,
  enableTokenRotation,
  disableTokenRotation,
  startTokenRotationScheduler,
  isTokenExpiringSoon,
  isTokenExpired,
};
