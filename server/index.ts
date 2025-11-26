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

// Automatic attendance sync scheduler
async function startAttendanceSyncScheduler() {
  log("Starting automatic attendance sync scheduler...");
  
  const runSync = async () => {
    try {
      // Get all active devices with attendance sync enabled
      const devices = await storage.getBiometricDevices();
      const activeDevices = devices.filter(
        d => d.isActive && d.syncAttendanceLogs
      );

      if (activeDevices.length === 0) {
        log("No active devices with attendance sync enabled", "warn");
        return;
      }

      for (const device of activeDevices) {
        try {
          // Skip devices configured for push mode - they push data to server, no need to pull
          if (device.pushMode === 'zkteco_push' || device.pushMode === 'push') {
            continue; // Skip push mode devices - they send data automatically
          }

          // Check if device IP is reachable from cloud (not a private IP)
          const ipAddress = device.ipAddress;
          if (ipAddress && (
            ipAddress.startsWith('192.168.') ||
            ipAddress.startsWith('10.') ||
            ipAddress.startsWith('172.16.') ||
            ipAddress.startsWith('172.17.') ||
            ipAddress.startsWith('172.18.') ||
            ipAddress.startsWith('172.19.') ||
            ipAddress.startsWith('172.20.') ||
            ipAddress.startsWith('172.21.') ||
            ipAddress.startsWith('172.22.') ||
            ipAddress.startsWith('172.23.') ||
            ipAddress.startsWith('172.24.') ||
            ipAddress.startsWith('172.25.') ||
            ipAddress.startsWith('172.26.') ||
            ipAddress.startsWith('172.27.') ||
            ipAddress.startsWith('172.28.') ||
            ipAddress.startsWith('172.29.') ||
            ipAddress.startsWith('172.30.') ||
            ipAddress.startsWith('172.31.')
          )) {
            // Private IP detected - skip automatic sync, suggest push mode
            // Only log warning once per hour to avoid spam
            const lastWarningKey = `private_ip_warning_${device.id}`;
            const lastWarning = (global as any)[lastWarningKey];
            const now = Date.now();
            if (!lastWarning || (now - lastWarning) > 3600000) { // 1 hour
              log(`⚠ Device ${device.deviceName} (${ipAddress}) is on a private network and cannot be reached from cloud server. Configure PUSH mode instead.`, "warn");
              (global as any)[lastWarningKey] = now;
            }
            continue; // Skip private IP devices
          }

          log(`Syncing attendance for device: ${device.deviceName} (${device.ipAddress})`);
          const result = await biometricDeviceService.syncAttendanceLogs(device.id);
          
          if (result.success) {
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
            log(`⚠ Sync completed with ${result.recordsFailed} errors for ${device.deviceName}`, "warn");
            if (result.errors && result.errors.length > 0) {
              log(`Errors: ${result.errors.slice(0, 5).join('; ')}`, "warn");
            }
          }
        } catch (error: any) {
          // Check if it's a timeout/connection error - don't spam logs
          const errorMsg = error?.message?.toLowerCase() || '';
          if (errorMsg.includes('timeout') || errorMsg.includes('econnrefused') || errorMsg.includes('enetunreach')) {
            // Connection errors - log once per hour
            const lastErrorKey = `connection_error_${device.id}`;
            const lastError = (global as any)[lastErrorKey];
            const now = Date.now();
            if (!lastError || (now - lastError) > 3600000) { // 1 hour
              log(`⚠ Cannot connect to device ${device.deviceName} (${device.ipAddress}). Configure PUSH mode for cloud deployments.`, "warn");
              (global as any)[lastErrorKey] = now;
            }
          } else {
            log(`✗ Error syncing device ${device.deviceName}: ${error.message}`, "error");
            console.error("Sync error details:", error);
          }
        }
      }
    } catch (error: any) {
      log(`Error in attendance sync scheduler: ${error.message}`, "error");
      console.error("Scheduler error:", error);
    }
  };

  // Run sync immediately on startup
  runSync();

  // Use different intervals based on sync mode
  // Realtime: 30 seconds, Scheduled: use device's syncInterval or default 5 minutes
  const realtimeInterval = 30 * 1000; // 30 seconds for real-time
  const defaultScheduledInterval = 5 * 60 * 1000; // 5 minutes for scheduled
  
  // Run real-time sync every 30 seconds
  setInterval(() => {
    runSync();
  }, realtimeInterval);

  log(`✓ Attendance sync scheduler running (every ${realtimeInterval / 1000} seconds for real-time sync)`);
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

    const server = await registerRoutes(app);

    // Error handling middleware - don't throw, just log and respond
    app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
      const status = err.status || err.statusCode || 500;
      const message = err.message || "Internal Server Error";

      log(`Error: ${message}`, "error");
      console.error(err);
      
      res.status(status).json({ message });
    });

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
    const gracefulShutdown = (signal: string) => {
      log(`Received ${signal}. Shutting down gracefully...`);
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