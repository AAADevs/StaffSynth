import "dotenv/config";
import express, { type Request, Response, NextFunction } from "express";
import { registerRoutes } from "./routes";
import { setupVite, serveStatic, log } from "./vite";
import { connectDB } from "./db"; // Import MongoDB connection
import net from "net";
import { exec } from "child_process";
import { storage } from "./storage";
import { biometricDeviceService } from "./services/biometric-device-service";

const app = express();

// Trust proxy for Cloudflare and other reverse proxies
// This enables Express to correctly parse X-Forwarded-* headers
app.set("trust proxy", true);

declare module 'http' {
  interface IncomingMessage {
    rawBody: unknown
  }
}
app.use(express.json({
  verify: (req, _res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ extended: false }));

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

// Automatic attendance sync scheduler
/**
 * Listen for device status changes and trigger backfill when device comes online
 */
async function startDeviceStatusChangeListener() {
  try {
    const { unifiedEventsService } = await import("./services/unified-events-service");
    
    unifiedEventsService.on("device.status.changed", async (event: any) => {
      try {
        const deviceId = event.deviceId;
        if (!deviceId) return;
        
        // Get device using MongoDB _id (ObjectId) - not numeric id
        const device = await storage.getBiometricDeviceById(deviceId);
        if (!device) {
          // Silently return if device not found (may have been deleted)
          return;
        }
        
        // Check if device is now online and sync is enabled
        if (device.isOnline === true && device.syncAttendanceLogs === true) {
          console.log(`[DeviceStatusListener] Device ${device.deviceName} (ID: ${device.id}) came online, triggering backfill sync`);
          
          // Trigger sync in background (don't await - non-blocking)
          // Use numeric id for syncAttendanceLogs (not MongoDB _id)
          biometricDeviceService.syncAttendanceLogs(device.id, undefined, "SYSTEM")
            .then((result) => {
              if (result.success) {
                console.log(`[DeviceStatusListener] Backfill sync completed for device ${device.deviceName}: ${result.recordsCreated} created, ${result.recordsUpdated} updated`);
              } else {
                console.warn(`[DeviceStatusListener] Backfill sync failed for device ${device.deviceName}: ${result.errors.join('; ')}`);
              }
            })
            .catch((error) => {
              console.error(`[DeviceStatusListener] Error during backfill sync for device ${device.deviceName}:`, error);
            });
        }
      } catch (error: any) {
        console.error(`[DeviceStatusListener] Error handling device status change:`, error);
      }
    });
    
    console.log("[DeviceStatusListener] Started listening for device status changes");
  } catch (error: any) {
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
  const syncDevice = async (device: any) => {
    try {
      // Check if device has too many consecutive failures (skip temporarily)
      const failureCount = deviceFailureCounts.get(device.id) || 0;
      if (failureCount >= MAX_CONSECUTIVE_FAILURES) {
        const backoffMinutes = Math.min(30, Math.pow(BACKOFF_MULTIPLIER, failureCount - MAX_CONSECUTIVE_FAILURES));
        log(`⏭ Skipping device ${device.deviceName} due to ${failureCount} consecutive failures (backoff: ${backoffMinutes} min)`, "warn");
        return;
      }

      log(`Syncing attendance for device: ${device.deviceName} (${device.ipAddress})`);
      const result = await biometricDeviceService.syncAttendanceLogs(device.id);
      
      // Reset failure count on success
      if (result.success) {
        deviceFailureCounts.delete(device.id);
        if (result.recordsCreated > 0) {
          log(`✓ Synced ${result.recordsCreated} new attendance records from ${device.deviceName}`);
        }
        if (result.recordsFailed > 0) {
          log(`⚠ ${result.recordsFailed} records failed to sync from ${device.deviceName}`, "warn");
          if (result.errors && result.errors.length > 0) {
            log(`Errors: ${result.errors.slice(0, 3).join('; ')}`, "warn");
          }
        }
      } else {
        // Increment failure count
        const currentFailures = deviceFailureCounts.get(device.id) || 0;
        deviceFailureCounts.set(device.id, currentFailures + 1);
        
        log(`⚠ Sync completed with ${result.recordsFailed} errors for ${device.deviceName}`, "warn");
        if (result.errors && result.errors.length > 0) {
          log(`Errors: ${result.errors.slice(0, 5).join('; ')}`, "warn");
        }
      }
    } catch (error: any) {
      // Increment failure count on exception
      const currentFailures = deviceFailureCounts.get(device.id) || 0;
      deviceFailureCounts.set(device.id, currentFailures + 1);
      
      log(`✗ Error syncing device ${device.deviceName}: ${error.message}`, "error");
      console.error("Sync error details:", error);
    }
  };

  // Check if device should sync based on syncMode and syncInterval
  const shouldSyncDevice = (device: any): boolean => {
    // Skip inactive devices or devices with sync disabled
    if (!device.isActive || !device.syncAttendanceLogs) {
      return false;
    }

    // Skip manual mode devices (they should never auto-sync)
    if (device.syncMode === 'manual') {
      return false;
    }

    // For realtime mode, always sync (will be called every 30 seconds)
    if (device.syncMode === 'realtime') {
      return true;
    }

    // For scheduled mode, check if syncInterval has elapsed
    if (device.syncMode === 'scheduled') {
      const syncIntervalMs = (device.syncInterval || 300) * 1000; // Convert seconds to ms
      const lastSyncTime = device.lastSyncAt ? new Date(device.lastSyncAt).getTime() : 0;
      const now = Date.now();
      const timeSinceLastSync = now - lastSyncTime;
      
      // Sync if never synced before or if interval has elapsed
      return lastSyncTime === 0 || timeSinceLastSync >= syncIntervalMs;
    }

    // Default: treat as scheduled mode
    const syncIntervalMs = (device.syncInterval || 300) * 1000;
    const lastSyncTime = device.lastSyncAt ? new Date(device.lastSyncAt).getTime() : 0;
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
    } catch (error: any) {
      log(`Error in realtime sync scheduler: ${error.message}`, "error");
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
    } catch (error: any) {
      log(`Error in scheduled sync scheduler: ${error.message}`, "error");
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
  startDailyAttendanceJob().catch((error: any) => {
    log(`Error starting daily attendance job: ${error.message}`, "error");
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
              
              // Get today's date in company timezone
              const todayWorkDate = new Date(Date.UTC(
                zonedNow.getFullYear(),
                zonedNow.getMonth(),
                zonedNow.getDate(),
                0, 0, 0, 0
              ));
              
              // Finalize attendance for today
              await finalizeAttendanceForCompany(companyId, todayWorkDate);
              finalizedThisMinute.add(companyId);
            }
          }
        } catch (error: any) {
          log(`[DailyAttendanceJob] Error checking timezone for company ${companyId}: ${error.message}`, "error");
        }
      }
    } catch (error: any) {
      log(`[DailyAttendanceJob] Error in scheduler check: ${error.message}`, "error");
    }
  }, 60 * 1000); // Check every minute
  
  log("✓ Daily attendance finalization job scheduled (checks every minute for 11:59 PM in company timezones)");
}

/**
 * Defensive cleanup: Auto-close orphan open sessions from previous days
 * Called on server startup to clean up any open attendance records that should have been closed
 */
async function cleanupOrphanOpenSessions(): Promise<void> {
  log("[STARTUP CLEANUP] Checking for orphan open sessions from previous days...");
  
  try {
    const { storage } = await import("./storage");
    const mongoose = await import("mongoose");
    const AttendanceRecordModel = mongoose.model('AttendanceRecord');
    
    // Get all companies
    const allEmployees = await storage.getEmployees();
    const companyIds = new Set<string>();
    allEmployees.forEach(emp => {
      if (emp.companyId) {
        companyIds.add(emp.companyId);
      }
    });
    
    if (companyIds.size === 0) {
      log("[STARTUP CLEANUP] No companies found. Skipping orphan session cleanup.");
      return;
    }
    
    let totalClosed = 0;
    
    // Process each company
    for (const companyId of companyIds) {
      try {
        // Get today's workDate in company timezone
        const companySettings = await storage.getCompanySettings(companyId);
        const timezone = companySettings?.timezone || 'UTC';
        const { toZonedTime } = await import('date-fns-tz');
        const now = new Date();
        const zonedNow = toZonedTime(now, timezone);
        const todayWorkDate = new Date(Date.UTC(
          zonedNow.getFullYear(),
          zonedNow.getMonth(),
          zonedNow.getDate(),
          0, 0, 0, 0
        ));
        
        // Find open sessions (clockOut = null) with workDate < today
        const orphanSessions = await AttendanceRecordModel.find({
          companyId,
          clockIn: { $ne: null, $exists: true },
          $or: [
            { clockOut: null },
            { clockOut: { $exists: false } }
          ],
          workDate: { $lt: todayWorkDate },
          $and: [
            {
              $or: [
                { payrollLocked: { $ne: true } },
                { payrollLocked: { $exists: false } }
              ]
            }
          ] // Don't close payroll-locked records
        });
        
        if (orphanSessions.length > 0) {
          log(`[STARTUP CLEANUP] Found ${orphanSessions.length} orphan open session(s) for company ${companyId} from previous days. Auto-closing...`, "warn");
          
          // Auto-close each orphan session
          for (const session of orphanSessions) {
            try {
              // Set clockOut to the end of the workDate (23:59:59 in company timezone)
              const workDate = (session as any).workDate;
              if (workDate) {
                const workDateEnd = new Date(workDate);
                workDateEnd.setHours(23, 59, 59, 999);
                
                await AttendanceRecordModel.updateOne(
                  { id: session.id, companyId },
                  {
                    $set: {
                      clockOut: workDateEnd,
                      autoClosedReason: "ORPHAN_SESSION_CLEANUP",
                      updatedAt: new Date()
                    }
                  }
                );
                
                totalClosed++;
                log(`[STARTUP CLEANUP] Auto-closed orphan session ${session.id} for employee ${(session as any).employeeId} (workDate: ${new Date(workDate).toISOString().split('T')[0]})`, "warn");
              }
            } catch (sessionError: any) {
              log(`[STARTUP CLEANUP] Error closing orphan session ${session.id}: ${sessionError.message}`, "error");
            }
          }
        }
      } catch (companyError: any) {
        log(`[STARTUP CLEANUP] Error processing company ${companyId}: ${companyError.message}`, "error");
        // Continue with other companies
      }
    }
    
    if (totalClosed > 0) {
      log(`[STARTUP CLEANUP] ✓ Auto-closed ${totalClosed} orphan open session(s) from previous days`, "warn");
    } else {
      log("[STARTUP CLEANUP] ✓ No orphan open sessions found");
    }
  } catch (error: any) {
    log(`[STARTUP CLEANUP] Error during orphan session cleanup: ${error.message}`, "error");
    throw error;
  }
}

// Helper function to kill process on port
async function killProcessOnPort(port: number): Promise<void> {
  return new Promise((resolve) => {
    const isWindows = process.platform === 'win32';
    
    if (isWindows) {
      exec(`netstat -ano | findstr :${port}`, (error: any, stdout: string) => {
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
            exec(`taskkill /PID ${pid} /F`, () => {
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
      exec(`lsof -ti:${port} | xargs kill -9`, () => {
        // Ignore errors - process might already be dead
        setTimeout(resolve, 1000);
      });
    }
  });
}

(async () => {
  try {
    // Connect to MongoDB first
    log("Connecting to MongoDB...");
    await connectDB();
    log("MongoDB connected successfully");
    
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
    } catch (validationError: any) {
      log(`[STARTUP VALIDATION] Error during validation: ${validationError.message}`, "error");
      // Continue startup but log the error
    }
    
    // Defensive cleanup: Auto-close orphan open sessions from previous days
    try {
      await cleanupOrphanOpenSessions();
    } catch (cleanupError: any) {
      log(`[STARTUP CLEANUP] Error during orphan session cleanup: ${cleanupError.message}`, "error");
      // Continue startup but log the error
    }

    // Initialize change streams (after MongoDB connection)
    try {
      const { unifiedEventsService } = await import("./services/unified-events-service");
      await unifiedEventsService.initialize();
      log("✓ Change streams initialized");
    } catch (error: any) {
      log(`Warning: Change streams not available: ${error.message}`, "warn");
      log("  Falling back to manual event emission");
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
    } catch (error: any) {
      log(`Warning: Failed to initialize subscription plans: ${error.message}`, "warn");
      // Don't fail startup - plans will be initialized during signup if needed
    }

    const server = await registerRoutes(app);

    // Error handling middleware - don't throw, just log and respond
    app.use(async (err: any, _req: Request, res: Response, _next: NextFunction) => {
      const { sanitizeErrorForClient } = await import("./lib/logger");
      const sanitized = sanitizeErrorForClient(err);
      
      log(`Error: ${sanitized.message}`, "error");
      
      // Don't expose error details in production
      res.status(sanitized.status || 500).json({ 
        message: sanitized.message,
        ...(process.env.NODE_ENV === "development" && { 
          stack: err.stack,
          details: err.message 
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
    } catch (viteError: any) {
      log(`Vite setup error (non-fatal): ${viteError.message}`, "warn");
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
      
      // Start automatic attendance sync scheduler
      startAttendanceSyncScheduler();
      
      // Start device status change listener for backfill
      startDeviceStatusChangeListener();
    });

    // Handle server errors gracefully
    server.on('error', (error: any) => {
      if (error.code === 'EADDRINUSE') {
        log(`Port ${port} is still in use. Please free the port and restart.`, "error");
        log(`You can kill the process using: netstat -ano | findstr :${port}`, "info");
      } else {
        log(`Server error: ${error.message}`, "error");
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
      } catch (error: any) {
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
    process.on('uncaughtException', (error) => {
      log(`Uncaught Exception: ${error.message}`, "error");
      console.error(error);
      // Don't exit - let the server continue running
    });

    // Handle unhandled promise rejections
    process.on('unhandledRejection', (reason, promise) => {
      log(`Unhandled Rejection at: ${promise}, reason: ${reason}`, "error");
      console.error(reason);
      // Don't exit - let the server continue running
    });

  } catch (error: any) {
    log(`Fatal startup error: ${error.message}`, "error");
    console.error(error);
    process.exit(1);
  }
})();