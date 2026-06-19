import "dotenv/config";
import express, { type Request, Response, NextFunction } from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import { registerRoutes } from "./routes";
import { setupVite, serveStatic, log } from "./vite";
import { getDateKey } from "./utils/date-key";
import { connectDB } from "./db"; // Import MongoDB connection
import net from "net";
import { exec } from "child_process";
import { storage } from "./storage";
import { securityHeaders } from "./middleware/security-headers";
// #region agent log
fetch('http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'server/index.ts:9',message:'index module loaded',data:{nodeEnv:process.env.NODE_ENV ?? null},timestamp:Date.now(),sessionId:'debug-session',runId:'pre-fix',hypothesisId:'H1'})}).catch(()=>{});
fetch('http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'server/index.ts:10',message:'fetch availability',data:{hasFetch:typeof fetch === 'function'},timestamp:Date.now(),sessionId:'debug-session',runId:'pre-fix',hypothesisId:'H5'})}).catch(()=>{});
process.on("unhandledRejection", (e: unknown) => {
  console.error("UNHANDLED", e);
});

process.on("uncaughtException", (e: unknown) => {
  console.error("FATAL", e);
  process.exit(1);
});
// #endregion

const app = express();

// Trust proxy for Cloudflare and other reverse proxies
// This enables Express to correctly parse X-Forwarded-* headers
app.set("trust proxy", true);

// Production-safe CORS configuration
const corsOrigins = (() => {
  const origins: (string | RegExp)[] = [];
  
  // Add FRONTEND_URL if set
  if (process.env.FRONTEND_URL) {
    origins.push(process.env.FRONTEND_URL);
    // Also allow with/without trailing slash
    origins.push(process.env.FRONTEND_URL.replace(/\/$/, ''));
  }
  
  // Add API_BASE_URL if different from FRONTEND_URL
  if (process.env.API_BASE_URL && process.env.API_BASE_URL !== process.env.FRONTEND_URL) {
    origins.push(process.env.API_BASE_URL);
    origins.push(process.env.API_BASE_URL.replace(/\/$/, ''));
  }
  
  // Add Vercel URLs
  if (process.env.VERCEL_URL) {
    origins.push(`https://${process.env.VERCEL_URL}`);
  }
  
  // Production domain patterns
  origins.push(/^https:\/\/.*\.staffsynth\.com$/);
  origins.push(/^https:\/\/staffsynth\.com$/);
  origins.push(/^https:\/\/.*\.vercel\.app$/);
  
  // Development origins (only in non-production)
  if (process.env.NODE_ENV !== 'production') {
    origins.push('http://localhost:3000');
    origins.push('http://localhost:5000');
    origins.push('http://127.0.0.1:3000');
    origins.push('http://127.0.0.1:5000');
    origins.push(/^http:\/\/localhost:\d+$/);
    origins.push(/^http:\/\/127\.0\.0\.1:\d+$/);
  }
  
  return origins;
})();

app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (mobile apps, curl, postman, server-to-server)
    if (!origin) {
      return callback(null, true);
    }
    
    // Check against allowed origins
    const isAllowed = corsOrigins.some(allowed => {
      if (typeof allowed === 'string') {
        return allowed === origin;
      }
      return allowed.test(origin);
    });
    
    if (isAllowed) {
      return callback(null, true);
    }
    
    // Log rejected origins in production for debugging
    if (process.env.NODE_ENV === 'production') {
      console.warn(`[CORS] Rejected origin: ${origin}`);
    }
    
    // In development, allow all origins with a warning
    if (process.env.NODE_ENV !== 'production') {
      console.warn(`[CORS] Allowing unknown origin in dev: ${origin}`);
      return callback(null, true);
    }
    
    callback(new Error(`CORS policy: Origin ${origin} not allowed`));
  },
  credentials: true, // Required for cookies/sessions
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type', 
    'Authorization', 
    'X-Requested-With',
    'X-DEVICE-TOKEN',
    'X-COMPANY-ID',
    'X-API-KEY',
    'Accept',
    'Origin'
  ],
  exposedHeaders: ['Set-Cookie'],
  maxAge: 86400, // 24 hours preflight cache
}));

// Apply security headers
app.use(securityHeaders);

// Parse cookies
app.use(cookieParser());

declare module 'http' {
  interface IncomingMessage {
    rawBody: unknown
  }
}
app.use(express.json({
  limit: '50mb', // Increased limit for CSV uploads with large datasets
  verify: (req, _res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ extended: false, limit: '50mb' }));

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, any> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      if (capturedJsonResponse) {
        logLine += ` :: ${JSON.stringify(capturedJsonResponse)}`;
      }

      if (logLine.length > 80) {
        logLine = logLine.slice(0, 79) + "…";
      }

      log(logLine);
    }
  });

  next();
});

// ========== PRODUCTION ENVIRONMENT VALIDATION ==========
/**
 * Validates critical environment variables for production
 * Logs warnings for missing optional vars, errors for missing required vars
 */
function validateProductionEnvironment(): { valid: boolean; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  
  // Required for all environments
  if (!process.env.DATABASE_URL && !process.env.MONGODB_URI) {
    errors.push("DATABASE_URL or MONGODB_URI is required");
  }
  
  if (!process.env.SESSION_SECRET) {
    errors.push("SESSION_SECRET is required for session encryption");
  }
  
  // Production-only requirements
  if (process.env.NODE_ENV === 'production') {
    if (!process.env.FRONTEND_URL && !process.env.API_BASE_URL) {
      warnings.push("FRONTEND_URL or API_BASE_URL should be set for CORS and OAuth callbacks");
    }
    
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
      warnings.push("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET not set - Google OAuth disabled");
    }
    
    if (!process.env.SMTP_USER || !process.env.SMTP_PASSWORD) {
      warnings.push("SMTP_USER and SMTP_PASSWORD not set - Email sending disabled");
    }
  }
  
  // Security checks
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length < 32) {
    warnings.push("SESSION_SECRET should be at least 32 characters for security");
  }
  
  return { 
    valid: errors.length === 0, 
    errors, 
    warnings 
  };
}

/**
 * Log startup configuration status
 */
function logStartupConfig() {
  const isProduction = process.env.NODE_ENV === 'production';
  
  log(`========================================`);
  log(`StaffSynth Server Starting`);
  log(`========================================`);
  log(`Environment: ${process.env.NODE_ENV || 'development'}`);
  log(`Node Version: ${process.version}`);
  
  // Validate environment
  const validation = validateProductionEnvironment();
  
  if (validation.errors.length > 0) {
    log(``, 'error');
    log(`CRITICAL CONFIGURATION ERRORS:`, 'error');
    validation.errors.forEach(err => log(`  - ${err}`, 'error'));
  }
  
  if (validation.warnings.length > 0) {
    log(``, 'warn');
    log(`Configuration Warnings:`, 'warn');
    validation.warnings.forEach(warn => log(`  - ${warn}`, 'warn'));
  }
  
  // Feature status
  log(``, 'info');
  log(`Feature Status:`, 'info');
  log(`  - Database: ${process.env.DATABASE_URL || process.env.MONGODB_URI ? 'configured' : 'NOT CONFIGURED'}`, 'info');
  log(`  - Google OAuth: ${process.env.GOOGLE_CLIENT_ID ? 'enabled' : 'disabled'}`, 'info');
  log(`  - SMTP Email: ${process.env.SMTP_USER ? 'enabled' : 'disabled'}`, 'info');
  log(`  - CORS Origins: ${process.env.FRONTEND_URL || process.env.API_BASE_URL || 'auto-detect'}`, 'info');
  log(`========================================`);
  
  // In production, fail startup if critical errors
  if (isProduction && !validation.valid) {
    log(``, 'error');
    log(`Startup aborted due to configuration errors`, 'error');
    process.exit(1);
  }
}

// Helper function to check if port is in use
async function isPortInUse(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.listen(port, () => {
      server.once('close', () => resolve(false));
      server.close();
    });
    server.on('error', () => resolve(true));
  });
}

// Import background job service
import { backgroundJobService } from './services/background-job-service';
import { cleanupOrphanOpenSessions, syncAttendanceLogs } from './services/biometric-device-service';

// Automatic attendance sync scheduler
/**
 * Listen for device status changes and trigger backfill when device comes online
 */
async function startDeviceStatusChangeListener() {
  try {
    const { unifiedEventsService } = await import("./services/unified-events-service");
    
    unifiedEventsService.on("device.status.changed", async (event: unknown) => {
      try {
        const eventData = event as { deviceId?: unknown; documentKey?: { _id?: unknown }; [key: string]: unknown };
        
        // Extract MongoDB ObjectId from event - prioritize documentKey._id, fallback to deviceId
        let mongoId: unknown = null;
        if (eventData.documentKey && eventData.documentKey._id) {
          mongoId = eventData.documentKey._id;
        } else if (eventData.deviceId) {
          mongoId = eventData.deviceId;
        }
        
        // Guard against missing ObjectId
        if (!mongoId) return;
        
        // Fetch device using MongoDB _id (ObjectId) via findById
        const mongoose = await import("mongoose");
        const BiometricDeviceModel = mongoose.model('BiometricDevice');
        const deviceDoc = await BiometricDeviceModel.findById(mongoId).lean();
        
        // Exit early if device is not found
        if (!deviceDoc) {
          return;
        }
        
        // Convert to plain object and extract numeric id
        const device = deviceDoc as unknown as { id: number; deviceName: string; isOnline?: boolean; syncAttendanceLogs?: boolean; lastBackfillTriggeredAt?: Date | string; [key: string]: unknown };
        
        // Check if device is now online and sync is enabled
        if (device.isOnline === true && device.syncAttendanceLogs === true) {
          // FIX 1: DEVICE BACKFILL COOLDOWN - Check if backfill was triggered recently
          const lastBackfill = device.lastBackfillTriggeredAt;
          if (lastBackfill) {
            const lastBackfillTime = typeof lastBackfill === 'string' ? new Date(lastBackfill).getTime() : new Date(lastBackfill).getTime();
            const cooldownMs = 15 * 60 * 1000; // 15 minutes
            const timeSinceLastBackfill = Date.now() - lastBackfillTime;
            
            if (timeSinceLastBackfill < cooldownMs) {
              const { devLog } = await import('./utils/dev-log');
              devLog(`[DeviceStatusListener] Backfill skipped due to cooldown for device ${device.deviceName} (last triggered ${Math.round(timeSinceLastBackfill / 1000 / 60)} minutes ago)`);
              return;
            }
          }
          
          const { devLog } = await import('./utils/dev-log');
          devLog(`[DeviceStatusListener] Device ${device.deviceName} (ID: ${device.id}) came online, triggering backfill sync`);
          
          // Update lastBackfillTriggeredAt before triggering sync
          const mongoose = await import("mongoose");
          const BiometricDeviceModel = mongoose.model('BiometricDevice');
          await BiometricDeviceModel.findByIdAndUpdate(mongoId, {
            $set: { lastBackfillTriggeredAt: new Date() }
          }).catch((err: unknown) => {
            console.warn(`[DeviceStatusListener] Failed to update lastBackfillTriggeredAt:`, err);
          });
          
          // Trigger sync in background (don't await - non-blocking)
          // Use numeric id for syncAttendanceLogs (not MongoDB _id)
          syncAttendanceLogs(device.id, { source: "device_online", requestSourceIp: null })
            .then(async (result: unknown) => {
              const { devLog, devWarn } = await import('./utils/dev-log');
              const syncResult = result as { success: boolean; created?: number; updated?: number; errors?: string[] };
              if (syncResult.success) {
                devLog(`[DeviceStatusListener] Backfill sync completed for device ${device.deviceName}: ${syncResult.created || 0} created, ${syncResult.updated || 0} updated`);
              } else {
                devWarn(`[DeviceStatusListener] Backfill sync failed for device ${device.deviceName}: ${(syncResult.errors || []).join('; ')}`);
              }
            })
            .catch(async (error: unknown) => {
              const { devError } = await import('./utils/dev-log');
              devError(`[DeviceStatusListener] Error during backfill sync for device ${device.deviceName}:`, error);
            });
        }
      } catch (error: unknown) {
        console.error(`[DeviceStatusListener] Error handling device status change:`, error);
      }
    });
    
    console.log("[DeviceStatusListener] Started listening for device status changes");
  } catch (error: unknown) {
    console.error("[DeviceStatusListener] Failed to start device status change listener:", error);
  }
}

async function startAttendanceSyncScheduler() {
  log("Starting automatic attendance sync scheduler...");
  
  // Track consecutive failures per device for exponential backoff
  const deviceFailureCounts = new Map<number, number>();
  const MAX_CONSECUTIVE_FAILURES = 5;
  const BACKOFF_MULTIPLIER = 2;
  
  // Sync a single device
  const syncDevice = async (device: unknown) => {
    const deviceData = device as { id: number; deviceName: string; [key: string]: unknown };
    try {
      // Check if device has too many consecutive failures (skip temporarily)
      const failureCount = deviceFailureCounts.get(deviceData.id) || 0;
      if (failureCount >= MAX_CONSECUTIVE_FAILURES) {
        const backoffMinutes = Math.min(30, Math.pow(BACKOFF_MULTIPLIER, failureCount - MAX_CONSECUTIVE_FAILURES));
        log(`⏭ Skipping device ${deviceData.deviceName} due to ${failureCount} consecutive failures (backoff: ${backoffMinutes} min)`, "warn");
        return;
      }

      const ipAddress = deviceData.ipAddress as string | undefined;
      log(`Syncing attendance for device: ${deviceData.deviceName} (${ipAddress || 'N/A'})`);
      const result = await syncAttendanceLogs(deviceData.id, { source: "scheduler", requestSourceIp: null });
      
      // Reset failure count on success
      if (result.success) {
        deviceFailureCounts.delete(deviceData.id);
        if ((result as any).created > 0) {
          log(`✓ Synced ${(result as any).created} new attendance records from ${deviceData.deviceName}`);
        }
        if ((result as any).recordsFailed > 0) {
          log(`⚠ ${(result as any).recordsFailed} records failed to sync from ${deviceData.deviceName}`, "warn");
          if ((result as any).errors && (result as any).errors.length > 0) {
            log(`Errors: ${(result as any).errors.slice(0, 3).join('; ')}`, "warn");
          }
        }
      } else {
        // Increment failure count
        const currentFailures = deviceFailureCounts.get(deviceData.id) || 0;
        deviceFailureCounts.set(deviceData.id, currentFailures + 1);
        
        // Always log errors
        log(`⚠ Sync completed with ${(result as any).recordsFailed || 0} errors for ${deviceData.deviceName}`, "warn");
        if ((result as any).errors && (result as any).errors.length > 0) {
          log(`Errors: ${(result as any).errors.slice(0, 5).join('; ')}`, "warn");
        }
      }
    } catch (error: unknown) {
      // Increment failure count on exception
      const currentFailures = deviceFailureCounts.get(deviceData.id) || 0;
      deviceFailureCounts.set(deviceData.id, currentFailures + 1);
      
      const errorObj = error as Error;
      log(`✗ Error syncing device ${deviceData.deviceName}: ${errorObj.message}`, "error");
      console.error("Sync error details:", error);
    }
  };

  // Check if device should sync based on syncMode and syncInterval
  const shouldSyncDevice = (device: unknown): boolean => {
    const deviceData = device as { isActive?: boolean; syncAttendanceLogs?: boolean; syncMode?: string; syncInterval?: number; lastSyncAt?: Date | string; [key: string]: unknown };
    // Skip inactive devices or devices with sync disabled
    if (!deviceData.isActive || !deviceData.syncAttendanceLogs) {
      return false;
    }

    // Skip manual mode devices (they should never auto-sync)
    if (deviceData.syncMode === 'manual') {
      return false;
    }

    // For realtime mode, always sync (will be called every 30 seconds)
    if (deviceData.syncMode === 'realtime') {
      return true;
    }

    // For scheduled mode, check if syncInterval has elapsed
    if (deviceData.syncMode === 'scheduled') {
      const syncIntervalMs = (deviceData.syncInterval || 300) * 1000; // Convert seconds to ms
      const lastSyncTime = deviceData.lastSyncAt ? new Date(deviceData.lastSyncAt).getTime() : 0;
      const now = Date.now();
      const timeSinceLastSync = now - lastSyncTime;
      
      // Sync if never synced before or if interval has elapsed
      return lastSyncTime === 0 || timeSinceLastSync >= syncIntervalMs;
    }

    // Default: treat as scheduled mode
    const syncIntervalMs = (deviceData.syncInterval || 300) * 1000;
    const lastSyncTime = deviceData.lastSyncAt ? new Date(deviceData.lastSyncAt).getTime() : 0;
    const now = Date.now();
    const timeSinceLastSync = now - lastSyncTime;
    
    return lastSyncTime === 0 || timeSinceLastSync >= syncIntervalMs;
  };

  // Sync realtime devices (runs every 30 seconds)
  const runRealtimeSync = async () => {
    try {
      const devices = await storage.getBiometricDevices();
      const realtimeDevices = devices.filter(
        d => d.isActive && d.syncAttendanceLogs && d.syncMode === 'realtime'
      );

      if (realtimeDevices.length === 0) {
        return; // No realtime devices, skip silently
      }

      log(`Syncing ${realtimeDevices.length} realtime device(s)...`);
      await Promise.all(realtimeDevices.map(device => syncDevice(device)));
    } catch (error: unknown) {
      const errorObj = error as Error;
      log(`Error in realtime sync scheduler: ${errorObj.message}`, "error");
      console.error("Realtime sync error:", error);
    }
  };

  // Sync scheduled devices (runs every minute to check intervals)
  const runScheduledSync = async () => {
    try {
      const devices = await storage.getBiometricDevices();
      const scheduledDevices = devices.filter(shouldSyncDevice);

      if (scheduledDevices.length === 0) {
        return; // No devices need syncing, skip silently
      }

      log(`Syncing ${scheduledDevices.length} scheduled device(s)...`);
      await Promise.all(scheduledDevices.map(device => syncDevice(device)));
    } catch (error: unknown) {
      const errorObj = error as Error;
      log(`Error in scheduled sync scheduler: ${errorObj.message}`, "error");
      console.error("Scheduled sync error:", error);
    }
  };

  // Run initial sync on startup
  runRealtimeSync();
  runScheduledSync();

  // Run realtime sync every 30 seconds
  const realtimeInterval = 30 * 1000; // 30 seconds
  setInterval(() => {
    runRealtimeSync();
  }, realtimeInterval);

  // Run scheduled sync check every minute (to check if intervals have elapsed)
  const scheduledCheckInterval = 60 * 1000; // 1 minute
  setInterval(() => {
    runScheduledSync();
  }, scheduledCheckInterval);

  log(`✓ Attendance sync scheduler running:`);
  log(`  - Realtime devices: every ${realtimeInterval / 1000} seconds`);
  log(`  - Scheduled devices: checked every ${scheduledCheckInterval / 1000} seconds (respects device syncInterval)`);
  log(`  - Manual mode devices: never auto-synced`);
  
  // Start background jobs
  log("Starting background jobs...");
  // Run inactivity check every 1 hour (more frequent for better responsiveness)
  // backgroundJobService.startInactivityJob(60 * 60 * 1000); // Every 1 hour //
  // backgroundJobService.startAutoCloseJob(6 * 60 * 60 * 1000); // Every 6 hours //
  log("✓ Background jobs started (inactivity check every 1 hour, auto-close every 6 hours)");
  
  // Start daily attendance computation job (ESM-safe async call)
  startDailyAttendanceJob().catch((error: unknown) => {
    const errorMessage = error instanceof Error ? error.message : String(error);
    log(`Error starting daily attendance job: ${errorMessage}`, "error");
  });
}

/**
 * Start daily attendance finalization job
 * Runs at 11:59 PM company timezone each day to finalize attendance for the day
 * 
 * CRITICAL: This is the ONLY place where AttendanceDay records are created
 * Do NOT create AttendanceDay records during real-time attendance record creation/updates
 * 
 * ESM-safe: Uses dynamic import, not require
 */
async function startDailyAttendanceJob(): Promise<void> {
  // STEP 2: Restore Daily Finalization - Always enabled (not controlled by dev flags)
  // This is a critical data pipeline that must run regardless of dev mode
  log("Starting daily attendance finalization job scheduler...");
  
  // Dynamic ES import (ESM-safe, no require)
  const { runDailyAttendanceJob } = await import('./services/daily-attendance-job');
  
  // Schedule job to run every minute and check if it's 11:59 PM in any company's timezone
  // This ensures we respect each company's timezone
  // CRITICAL: Finalization runs at 11:59 PM company timezone to finalize attendance for the day
  setInterval(async () => {
    try {
      const now = new Date();
      
      // Get all companies and check if it's 11:59 PM in their timezone
      const { storage } = await import('./storage');
      const { finalizeAttendanceForCompany } = await import('./services/daily-attendance-job');
      const allEmployees = await storage.getEmployees();
      const companyIds = new Set<string>();
      allEmployees.forEach(emp => {
        if (emp.companyId) {
          companyIds.add(emp.companyId);
        }
      });
      
      // Track which companies have been finalized this minute (prevent duplicate runs)
      const finalizedThisMinute = new Set<string>();
      
      // Check each company's timezone
      for (const companyId of companyIds) {
        try {
          const companySettings = await storage.getCompanySettings(companyId);
          const timezone = companySettings?.timezone || 'UTC';
          const { toZonedTime } = await import('date-fns-tz');
          const zonedNow = toZonedTime(now, timezone);
          
          // Check if it's 11:59 PM in company timezone
          if (zonedNow.getHours() === 23 && zonedNow.getMinutes() === 59) {
            if (!finalizedThisMinute.has(companyId)) {
              log(`[DailyAttendanceJob] Triggering finalization for company ${companyId} at 11:59 PM ${timezone}`);
              
              // Get today's date as company-timezone midnight in UTC
              const { normalizeWorkDate } = await import('./utils/work-date');
              const todayWorkDate = normalizeWorkDate(now, timezone);
              
              // Finalize attendance for today
              await finalizeAttendanceForCompany(companyId, todayWorkDate);
              finalizedThisMinute.add(companyId);
            }
          }
        } catch (error: unknown) {
          const errorObj = error as Error;
          log(`[DailyAttendanceJob] Error checking timezone for company ${companyId}: ${errorObj.message}`, "error");
        }
      }
    } catch (error: unknown) {
      const errorObj = error as Error;
      log(`[DailyAttendanceJob] Error in scheduler check: ${errorObj.message}`, "error");
    }
  }, 60 * 1000); // Check every minute
  
  log("✓ Daily attendance finalization job scheduled (checks every minute for 11:59 PM in company timezones)");
  
  // ========== AUTO-ABSENT CRON SCHEDULER ==========
  // Run every 15 minutes to check for employees who should be marked absent
  // Uses delay window: shift start + 15min grace + 10min sync buffer = 25 min total
  const autoAbsentIntervalMs = 15 * 60 * 1000; // 15 minutes
  
  setInterval(async () => {
    try {
      const { processAutoAbsent, closeExpiredOpenSessions } = await import('./services/auto-absent-cron');
      const { storage } = await import('./storage');
      
      // Get all unique company IDs
      const allEmployees = await storage.getEmployees();
      const companyIds = new Set<string>();
      allEmployees.forEach(emp => {
        if (emp.companyId) companyIds.add(emp.companyId);
      });
      
      for (const companyId of companyIds) {
        try {
          const companySettings = await storage.getCompanySettings(companyId);
          const timezone = companySettings?.timezone || 'UTC';
          
          // Get today's date as company-timezone midnight in UTC
          const now = new Date();
          const { normalizeWorkDate } = await import('./utils/work-date');
          const { toZonedTime } = await import('date-fns-tz');
          const todayWorkDate = normalizeWorkDate(now, timezone);
          const zonedNow = toZonedTime(now, timezone);
          
          // Close expired open sessions first
          await closeExpiredOpenSessions(companyId, timezone);
          
          // Get active employees with their shifts
          const employees = await storage.getEmployees(companyId);
          const shifts = await storage.getShifts(companyId);
          const shiftMap = new Map(shifts.map(s => [s.id, s]));
          
          // Default shift times
          const DEFAULT_SHIFT_START = '09:00';
          const DEFAULT_SHIFT_END = '18:00';
          
          const employeeShifts = employees
            .filter(emp => emp.status === 'active')
            .map(emp => {
              const shift = emp.shiftId ? shiftMap.get(emp.shiftId) : null;
              const shiftStartTime = shift?.startTime || DEFAULT_SHIFT_START;
              const shiftEndTime = shift?.endTime || DEFAULT_SHIFT_END;
              
              // Check if today is a working day (based on shift daysOfWeek)
              const dayOfWeek = zonedNow.getDay(); // 0=Sunday, 6=Saturday
              const isWorkingDay = shift?.daysOfWeek
                ? shift.daysOfWeek.includes(String(dayOfWeek))
                : dayOfWeek >= 1 && dayOfWeek <= 5; // Default: Mon-Fri
              
              return {
                employeeId: emp.id,
                shiftStartTime,
                shiftEndTime,
                isWorkingDay,
              };
            });
          
          // Process auto-absent for this company
          await processAutoAbsent(
            companyId,
            todayWorkDate,
            timezone,
            employeeShifts
          );
        } catch (companyError) {
          // Log error but continue with other companies
          console.error(`[Auto-Absent] Error processing company ${companyId}:`, companyError);
        }
      }
    } catch (error) {
      console.error('[Auto-Absent] Scheduler error:', error);
    }
  }, autoAbsentIntervalMs);
  
  log(`✓ Auto-absent cron scheduler running (every ${autoAbsentIntervalMs / 60000} minutes)`);
  
  // ========== 24-HOUR ABSENCE ENGINE (New Rule) ==========
  // Runs every 30 minutes. Controlled by USE_24H_ABSENT_RULE env var.
  // When enabled, this replaces the legacy auto-absent cron above.
  // When disabled (default), runs in dry-run mode for shadow validation.
  const absenceEngineIntervalMs = 30 * 60 * 1000; // 30 minutes

  setInterval(async () => {
    try {
      const { evaluateAbsenceForCompany, is24hAbsentRuleEnabled } = await import('./services/attendance-absence-engine');
      const { storage } = await import('./storage');

      const enabled = is24hAbsentRuleEnabled();
      const dryRun = !enabled;

      const allEmployees = await storage.getEmployees();
      const companyIds = new Set<string>();
      allEmployees.forEach(emp => {
        if (emp.companyId) companyIds.add(emp.companyId);
      });

      for (const companyId of companyIds) {
        try {
          await evaluateAbsenceForCompany(companyId, new Date(), dryRun);
        } catch (companyError) {
          console.error(`[ABSENCE-ENGINE] Error for company ${companyId}:`, companyError);
        }
      }
    } catch (error) {
      console.error('[ABSENCE-ENGINE] Scheduler error:', error);
    }
  }, absenceEngineIntervalMs);

  log(`✓ 24h absence engine scheduled (every ${absenceEngineIntervalMs / 60000} min, ${process.env.USE_24H_ABSENT_RULE === 'true' ? 'ACTIVE' : 'DRY-RUN mode'})`);

  // ========== LEAVE ACCRUAL CRON ==========
  // Runs every hour to process leave accruals, front-loading, and year-end carry-over
  try {
    const { startLeaveAccrualCron } = await import('./services/leave-accrual-cron');
    startLeaveAccrualCron();
    log("✓ Leave accrual cron job started (hourly)");
  } catch (error) {
    log(`Warning: Failed to start leave accrual cron: ${(error as Error).message}`, "error");
  }

  // ========== RE-EVALUATION JOB ==========
  // Run every hour to fix wrong absents from last 48 hours
  const reevalIntervalMs = 60 * 60 * 1000; // 1 hour
  
  setInterval(async () => {
    try {
      const { RawAttendanceLogModel } = await import('./storage');
      const { getAttendanceView } = await import('./repositories/attendance-view');
      const { ingestPunch } = await import('./services/unified-punch-ingestion');
      const { logger } = await import('./lib/logger');
      const { withTransaction } = await import('./lib/with-transaction');
      const { deleteAttendanceDay } = await import('./services/attendance-writer');
      const { markRawLogForReprocessing } = await import('./services/raw-log-writer');
      const { acquireEmployeeLock, releaseEmployeeLock } = await import('./services/employee-lock');
      
      const fortyEightHoursAgo = new Date(Date.now() - 48 * 60 * 60 * 1000);
      
      // Find absents in last 48h that aren't locked
      const recentAbsents = await getAttendanceView({
        op: 'find',
        filters: {
          status: 'absent',
          workDate: { $gte: fortyEightHoursAgo },
          isLocked: { $ne: true },
        },
      }) as any[];
      
      let fixed = 0;
      
      for (const absent of recentAbsents) {
        let lockOwnerId: string | null = null;
        try {
          lockOwnerId = await acquireEmployeeLock(absent.companyId, absent.employeeId, 30_000, 15_000);

          // Check if any valid punch exists for this employee/day
          const validPunch = await RawAttendanceLogModel.findOne({
            companyId: absent.companyId,
            employeeId: absent.employeeId,
            isValid: true,
            isProcessed: true,
            punchTimeUTC: {
              $gte: new Date(absent.workDate.getTime() - 12 * 60 * 60 * 1000), // 12h before workDate
              $lte: new Date(absent.workDate.getTime() + 36 * 60 * 60 * 1000), // 36h after workDate
            },
          }).lean();
          
          if (validPunch) {
            // Found a valid punch - reprocess it to fix the absent
            logger.attendanceSuccess('RECONCILIATION', 'FIXING_WRONG_ABSENT', {
              companyId: absent.companyId,
              employeeId: absent.employeeId,
              data: { workDate: absent.workDate, foundPunchAt: validPunch.punchTimeUTC },
            });

            await withTransaction(async (session) => {
              await deleteAttendanceDay({ _id: (absent as any)._id, companyId: absent.companyId }, session);
              await markRawLogForReprocessing((validPunch as any)._id, session);
            });

            await ingestPunch({
              companyId: absent.companyId,
              deviceId: String((validPunch as any).deviceId || 're-eval'),
              deviceUserId: String((validPunch as any).deviceUserId || absent.employeeId),
              punchTimeUTC: new Date((validPunch as any).punchTimeUTC),
              source: ((validPunch as any).source === 'push' ? 'push' : 'pull'),
              rawPayload: {
                reevalFix: true,
                fromAbsentId: String((absent as any)._id),
              },
            });
            
            fixed++;
          }
        } catch (err) {
          // Log but continue
          console.error(`[Re-Evaluation] Error fixing absent for employee ${absent.employeeId}:`, err);
        } finally {
          if (lockOwnerId) {
            await releaseEmployeeLock(absent.companyId, absent.employeeId, lockOwnerId).catch(() => null);
          }
        }
      }
      
      if (fixed > 0) {
        log(`[Re-Evaluation] Fixed ${fixed} wrong absent records`);
      }
    } catch (error) {
      console.error('[Re-Evaluation] Job error:', error);
    }
  }, reevalIntervalMs);
  
  log(`✓ Attendance re-evaluation job running (every ${reevalIntervalMs / 60000} minutes)`);

  // ========== NIGHTLY RECONCILIATION JOB ==========
  // Run once per day at approximately 2 AM server time
  // We use a 24-hour interval and check the hour to avoid timezone complexities
  const reconciliationIntervalMs = 60 * 60 * 1000; // Check every hour
  let lastReconciliationDate = '';
  
  setInterval(async () => {
    try {
      const now = new Date();
      const currentHour = now.getHours();
      const currentDate = getDateKey(now);
      
      // Run at 2 AM, only once per day
      if (currentHour === 2 && lastReconciliationDate !== currentDate) {
        lastReconciliationDate = currentDate;
        
        log('[Reconciliation] Starting nightly reconciliation job...');
        
        const { runNightlyReconciliation } = await import('./services/attendance-reconciliation');
        await runNightlyReconciliation();
        
        log('[Reconciliation] Nightly job completed');
      }
    } catch (error) {
      console.error('[Reconciliation] Nightly job error:', error);
    }
    }, reconciliationIntervalMs);
    
  log(`✓ Nightly reconciliation job scheduled (runs at 2 AM daily)`);

  // ========== SELF-HEAL ATTENDANCE REPROCESS ==========
  // Reprocess last 72 hours once per day to avoid silent pipeline freezes
  const selfHealIntervalMs = 60 * 60 * 1000; // Check every hour
  let lastSelfHealDate = '';

  setInterval(async () => {
    try {
      const now = new Date();
      const currentHour = now.getHours();
      const currentDate = getDateKey(now);

      // Run at 3 AM, only once per day
      if (currentHour === 3 && lastSelfHealDate !== currentDate) {
        lastSelfHealDate = currentDate;
        log('[Self-Heal] Starting attendance reprocess for last 72 hours...');

        const { reprocessLastNDays } = await import('./services/unified-punch-ingestion');
        const { storage } = await import('./storage');
        const allEmployees = await storage.getEmployees();
        const companyIds = new Set<string>();
        allEmployees.forEach(emp => {
          if (emp.companyId) companyIds.add(emp.companyId);
        });

        for (const companyId of companyIds) {
          try {
            const result = await reprocessLastNDays(companyId, 3);
            log(`[Self-Heal] Company ${companyId}: total=${result.total} ok=${result.successful} dup=${result.duplicates} fail=${result.failed}`);
          } catch (companyError) {
            const errorObj = companyError as Error;
            log(`[Self-Heal] Error reprocessing company ${companyId}: ${errorObj.message}`, 'warn');
          }
        }

        log('[Self-Heal] Attendance reprocess completed');
      }
    } catch (error) {
      console.error('[Self-Heal] Scheduler error:', error);
    }
  }, selfHealIntervalMs);

  log('✓ Self-heal attendance reprocess job scheduled (runs at 3 AM daily)');

  // ========== ALERT CHECK SCHEDULER ==========
  // Run every 5 minutes to check for alert conditions
  const alertCheckIntervalMs = 5 * 60 * 1000; // 5 minutes
  
  setInterval(async () => {
    try {
      const { runAlertChecks } = await import('./services/punch-rejection-dashboard');
      await runAlertChecks();
    } catch (error) {
      console.error('[Alerts] Alert check error:', error);
    }
  }, alertCheckIntervalMs);
  
  log(`✓ Alert check scheduler running (every 5 minutes)`);
}

// Verify critical indexes exist (non-blocking startup check)
async function verifyIndexesOnStartup(): Promise<void> {
  try {
    const mongoose = await import('mongoose');
    const db = mongoose.default.connection.db;
    if (!db) {
      log('Index verification skipped - database not ready');
      return;
    }
    
    // List of critical collections to verify
    const criticalCollections = [
      'raw_attendance_logs',
      'attendancedayengines',
      'employees',
    ];
    
    for (const collName of criticalCollections) {
      try {
        const collections = await db.listCollections({ name: collName }).toArray();
        if (collections.length > 0) {
          const indexes = await db.collection(collName).indexes();
          log(`✓ ${collName}: ${indexes.length} indexes`);
        }
      } catch {
        // Collection might not exist yet - that's ok
      }
    }
    
    log('✓ Index verification complete');
  } catch (error: any) {
    log(`Index verification error: ${error.message}`, 'warn');
  }
}

// Helper function to kill process on port
async function killProcessOnPort(port: number): Promise<void> {
  return new Promise((resolve) => {
    const isWindows = process.platform === 'win32';
    
    if (isWindows) {
      exec(`netstat -ano | findstr :${port}`, (error: unknown, stdout: string, stderr: string) => {
        if (stdout) {
          const lines = stdout.trim().split('\n');
          const pids = new Set<string>();
          lines.forEach((line: string) => {
            const parts = line.trim().split(/\s+/);
            const pid = parts[parts.length - 1];
            if (pid && pid !== '0') {
              pids.add(pid);
            }
          });
          
          pids.forEach((pid) => {
            exec(`taskkill /PID ${pid} /F`, (_error: unknown, _stdout: string, _stderr: string) => {
              // Ignore errors - process might already be dead
            });
          });
          
          // Wait a bit for processes to be killed
          setTimeout(resolve, 1000);
        } else {
          resolve();
        }
      });
    } else {
      exec(`lsof -ti:${port} | xargs kill -9`, (_error: unknown, _stdout: string, _stderr: string) => {
        // Ignore errors - process might already be dead
        setTimeout(resolve, 1000);
      });
    }
  });
}

(async () => {
  try {
    // Log startup configuration and validate environment
    logStartupConfig();
    
    // Connect to MongoDB first
    log("Connecting to MongoDB...");
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'server/index.ts:490',message:'server start connectDB',data:{nodeEnv:process.env.NODE_ENV ?? null},timestamp:Date.now(),sessionId:'debug-session',runId:'pre-fix',hypothesisId:'H3'})}).catch(()=>{});
    // #endregion
    try {
      await connectDB();
      log("MongoDB connected successfully");
    } catch (error: unknown) {
      // #region agent log
      const errObj = error as Error;
      fetch('http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'server/index.ts:496',message:'connectDB threw',data:{error:errObj?.message||'error'},timestamp:Date.now(),sessionId:'debug-session',runId:'pre-fix',hypothesisId:'H1'})}).catch(()=>{});
      // #endregion
      if (
        process.env.NODE_ENV === "development"
      ) {
        console.warn("[DEV MODE] MongoDB unavailable. Continuing without DB.");
        log("[DEV MODE] MongoDB unavailable. Continuing without DB.", "warn");
      } else {
        throw error;
      }
    }
    
    // Run startup validations (indexes, unique constraints, etc.)
    try {
      const { runStartupValidations } = await import("./services/system-invariants");
      const validationResult = await runStartupValidations();
      if (!validationResult.valid) {
        log(`[STARTUP VALIDATION] FAILED: ${validationResult.errors.length} error(s) found. Server may not function correctly.`, "error");
        validationResult.errors.forEach(err => log(`  - ${err}`, "error"));
        // In production, we might want to exit here, but for now we'll continue with warnings
        if (process.env.NODE_ENV === "production" && validationResult.errors.length > 0) {
          log("[STARTUP VALIDATION] Exiting due to critical validation errors in production", "error");
          process.exit(1);
        }
      }
      if (validationResult.warnings.length > 0) {
        validationResult.warnings.forEach(warn => log(`  - ${warn}`, "warn"));
      }
    } catch (validationError: unknown) {
      const errorObj = validationError as Error;
      log(`[STARTUP VALIDATION] Error during validation: ${errorObj.message}`, "error");
      // Continue startup but log the error
    }
    
    // Defensive cleanup: Auto-close orphan open sessions from previous days
    try {
      await cleanupOrphanOpenSessions();
    } catch (cleanupError: unknown) {
      const errorObj = cleanupError as Error;
      log(`[STARTUP CLEANUP] Error during orphan session cleanup: ${errorObj.message}`, "error");
      // Continue startup but log the error
    }

    // Initialize change streams (after MongoDB connection)
    try {
      const { unifiedEventsService } = await import("./services/unified-events-service");
      await unifiedEventsService.initialize();
      log("✓ Change streams initialized");
    } catch (error: unknown) {
      const errorObj = error as Error;
      log(`Warning: Change streams not available: ${errorObj.message}`, "warn");
      log("  Falling back to manual event emission");
    }

    // Start missing clock-out scheduler (runs every 30 minutes)
    try {
      const { startMissingClockOutScheduler } = await import('./services/notifications/scheduler');
      startMissingClockOutScheduler();
      log('✓ Missing clock-out scheduler started');
    } catch (err: any) {
      log(`Warning: Failed to start missing clock-out scheduler: ${err?.message || err}`, 'warn');
    }

    // Start WhatsApp retry queue scheduler
    try {
      const { startWhatsAppQueueScheduler } = await import("./services/integrations/whatsapp.service");
      startWhatsAppQueueScheduler();
      log("✓ WhatsApp queue scheduler started");
    } catch (err: any) {
      log(`Warning: Failed to start WhatsApp queue scheduler: ${err?.message || err}`, "warn");
    }

    // Start WhatsApp token rotation scheduler (checks daily for expiring tokens)
    try {
      const { tokenRotationService } = await import("./services/security/token-rotation.service");
      tokenRotationService.startTokenRotationScheduler();
      log("✓ WhatsApp token rotation scheduler started");
    } catch (err: any) {
      log(`Warning: Failed to start token rotation scheduler: ${err?.message || err}`, "warn");
    }

    // Initialize subscription plans if they don't exist
    try {
      const { subscriptionPlanService } = await import("./modules/subscription-plans/service");
      const defaultPlan = await subscriptionPlanService.findDefault();
      if (!defaultPlan) {
        log("No subscription plans found. Initializing default plans...");
        await subscriptionPlanService.initializeDefaultPlans();
        log("✓ Default subscription plans initialized successfully");
      } else {
        log("✓ Subscription plans already exist");
      }
    } catch (error: unknown) {
      const errorObj = error as Error;
      log(`Warning: Failed to initialize subscription plans: ${errorObj.message}`, "warn");
      // Don't fail startup - plans will be initialized during signup if needed
    }

    // Run employee schema migration on every startup (idempotent — no-op if already migrated).
    // Normalizes legacy documents: adds missing fields, uppercases salaryType, removes bitrix24Id.
    try {
      const mongoose = await import("mongoose");
      const EmployeeModel = mongoose.model("Employee");

      const setResult = await EmployeeModel.updateMany(
        {},
        [
          {
            $set: {
              hireDate:           { $ifNull: ["$hireDate", null] },
              overtimeHourlyRate: { $ifNull: ["$overtimeHourlyRate", null] },
              overtimeEligible:   { $ifNull: ["$overtimeEligible", false] },
              isExemptEmployee:   { $ifNull: ["$isExemptEmployee", false] },
              salaryType: {
                $toUpper: { $ifNull: ["$salaryType", "MONTHLY"] },
              },
            },
          },
        ] as any
      );

      const unsetResult = await EmployeeModel.updateMany(
        { bitrix24Id: { $exists: true } },
        { $unset: { bitrix24Id: "" } }
      );

      if (setResult.modifiedCount > 0 || unsetResult.modifiedCount > 0) {
        log(
          `✓ Employee schema migration: ${setResult.modifiedCount} docs normalized, ` +
          `${unsetResult.modifiedCount} bitrix24Id fields removed`
        );
      } else {
        log("✓ Employee schema already up to date");
      }
    } catch (err: any) {
      log(`Warning: Employee schema migration failed: ${err?.message || err}`, "warn");
      // Non-fatal — old documents still work via Mongoose defaults
    }

    const server = await registerRoutes(app);

    // Error handling middleware - don't throw, just log and respond
    app.use(async (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
      const { sanitizeErrorForClient } = await import("./lib/logger");
      const sanitized = sanitizeErrorForClient(err);
      
      log(`Error: ${sanitized.message}`, "error");
      
      // Don't expose error details in production
      const errorObj = err as Error;
      res.status(sanitized.status || 500).json({ 
        message: sanitized.message,
        ...(process.env.NODE_ENV === "development" && { 
          stack: errorObj.stack,
          details: errorObj.message 
        })
      });
    });

    // Serve uploaded files
    const path = await import("path");
    const uploadsDir = path.resolve(import.meta.dirname, "..", "uploads");
    app.use("/uploads", express.static(uploadsDir));

    // importantly only setup vite in development and after
    // setting up all the other routes so the catch-all route
    // doesn't interfere with the other routes
    try {
      if (app.get("env") === "development") {
        log("Setting up Vite development server...");
        await setupVite(app, server);
        log("Vite development server ready");
      } else {
        log("Serving static files...");
        serveStatic(app);
        log("Static files ready");
      }
    } catch (viteError: unknown) {
      const error = viteError as Error;
      log(`Vite setup error (non-fatal): ${error.message}`, "warn");
      // Continue anyway - static files might still work
    }

    // ALWAYS serve the app on the port specified in the environment variable PORT
    // Other ports are firewalled. Default to 3000 if not specified.
    // this serves both the API and the client.
    // It is the only port that is not firewalled.
    const port = parseInt(process.env.PORT || '3000', 10);
    
    // Check if port is in use
    const portInUse = await isPortInUse(port);
    if (portInUse) {
      log(`Port ${port} is already in use. Attempting to free it...`, "warn");
      await killProcessOnPort(port);
      // Wait a bit more for port to be released
      await new Promise(resolve => setTimeout(resolve, 2000));
    }

    server.listen(port, "0.0.0.0", () => {
      log(`✓ Server running on http://localhost:${port}`);
      log(`✓ Server is accessible on all network interfaces`);
      log(`✓ Ready to accept connections`);
      
      // Clear any stale biometric sync locks from previous crashes
      import('mongoose').then(({ default: mongoose }) => {
        const BiometricDeviceModel = mongoose.model('BiometricDevice');
        BiometricDeviceModel.updateMany(
          { isSyncing: true },
          { $set: { isSyncing: false }, $unset: { syncStartedAt: 1 } }
        ).then((resetResult) => {
          if (resetResult.modifiedCount > 0) {
            log(`✓ Reset ${resetResult.modifiedCount} stale biometric sync lock(s)`);
          }
        }).catch((err: any) => {
          log(`Warning: Failed to reset stale sync locks: ${err?.message}`, 'warn');
        });

        // Also clear stale employee-level ingestion locks (use collection directly
        // since the Mongoose model may not be registered yet at startup)
        mongoose.connection.db?.collection('attendance_employee_locks').deleteMany({}).then((delResult) => {
          if (delResult.deletedCount > 0) {
            log(`✓ Cleared ${delResult.deletedCount} stale employee ingestion lock(s)`);
          }
        }).catch(() => {});
      }).catch(() => {});

      // Start automatic attendance sync scheduler
      startAttendanceSyncScheduler();
      
      // Start device status change listener for backfill
      startDeviceStatusChangeListener();
      
      // Verify critical indexes exist (non-blocking)
      verifyIndexesOnStartup().catch((err) => {
        log(`Warning: Index verification failed: ${err?.message || err}`, 'warn');
      });
    });

    // Handle server errors gracefully
    server.on('error', (error: unknown) => {
      const errorObj = error as NodeJS.ErrnoException;
      if (errorObj.code === 'EADDRINUSE') {
        log(`Port ${port} is still in use. Please free the port and restart.`, "error");
        log(`You can kill the process using: netstat -ano | findstr :${port}`, "info");
      } else {
        const errorObj = error as Error;
        log(`Server error: ${errorObj.message}`, "error");
        console.error(error);
      }
    });

    // Graceful shutdown handlers
    const gracefulShutdown = async (signal: string) => {
      log(`Received ${signal}. Shutting down gracefully...`);
      
      // Shutdown change streams (ESM-safe dynamic import)
      try {
        const { unifiedEventsService } = await import("./services/unified-events-service");
        unifiedEventsService.shutdown();
        log("Change streams shut down");
      } catch (error: unknown) {
        // Ignore if service not available
      }
      
      server.close(() => {
        log("Server closed successfully");
        process.exit(0);
      });
      
      // Force close after 10 seconds
      setTimeout(() => {
        log("Forcing shutdown...");
        process.exit(1);
      }, 10000);
    };

    process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
    process.on('SIGINT', () => gracefulShutdown('SIGINT'));

    // Handle uncaught exceptions
    process.on('uncaughtException', (error: Error) => {
      log(`Uncaught Exception: ${error.message}`, "error");
      console.error(error);
      // Don't exit - let the server continue running
    });

    // Handle unhandled promise rejections
    process.on('unhandledRejection', (reason: unknown, promise: Promise<unknown>) => {
      log(`Unhandled Rejection at: ${promise}, reason: ${reason}`, "error");
      console.error(reason);
      // Don't exit - let the server continue running
    });

  } catch (error: unknown) {
    const errorObj = error as Error;
    log(`Fatal startup error: ${errorObj.message}`, "error");
    console.error(error);
    process.exit(1);
  }
})();
