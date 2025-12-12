// Vercel serverless function entry point
// This file sets up the Express app for Vercel deployment
import "dotenv/config";
import express, { type Request, Response, NextFunction } from "express";
import { registerRoutes } from "../server/routes";
import { serveStatic } from "../server/vite";
import { connectDB } from "../server/db";

// Handle unhandled promise rejections (important for Vercel)
process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception:', error);
});

// Check required environment variables
if (!process.env.MONGODB_URI && !process.env.DATABASE_URL) {
  console.error("ERROR: MONGODB_URI environment variable is not set!");
}

const app = express();

// Middleware
app.use(express.json({
  verify: (req: any, _res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ extended: false }));

// Logging middleware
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
      console.log(logLine);
    }
  });

  next();
});

// Initialize app
let appInitialized = false;
let initPromise: Promise<void> | null = null;

async function initializeApp() {
  if (appInitialized) return;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      console.log("Starting app initialization...");
      
      // Connect to MongoDB with timeout
      console.log("Connecting to MongoDB...");
      try {
        await Promise.race([
          connectDB(),
          new Promise((_, reject) => 
            setTimeout(() => reject(new Error("MongoDB connection timeout")), 10000)
          )
        ]);
        console.log("MongoDB connected successfully");
      } catch (dbError: any) {
        console.error("MongoDB connection failed:", dbError.message);
        // Continue initialization even if DB fails - routes will handle errors
      }

      // Register routes (returns Server but we don't need it for Vercel)
      console.log("Registering routes...");
      await registerRoutes(app);
      console.log("Routes registered successfully");

      // Error handling middleware (must be after routes)
      app.use(async (err: any, _req: Request, res: Response, _next: NextFunction) => {
        const { sanitizeErrorForClient } = await import("../server/lib/logger");
        const sanitized = sanitizeErrorForClient(err);
        
        // Only log full error in development
        if (process.env.NODE_ENV === "development") {
          console.error("Express error:", err);
        } else {
          console.error("Express error:", sanitized.message);
        }
        
        if (!res.headersSent) {
          res.status(sanitized.status || 500).json({ 
            message: sanitized.message,
            ...(process.env.NODE_ENV === "development" && { 
              stack: err.stack,
              details: err.message 
            })
          });
        }
      });

      // Serve static files in production
      if (process.env.NODE_ENV !== "development") {
        console.log("Setting up static file serving...");
        serveStatic(app);
        console.log("Static files configured");
      }

      appInitialized = true;
      console.log("App initialized successfully");
    } catch (error: any) {
      console.error("Failed to initialize app:", error);
      console.error("Error stack:", error.stack);
      // Reset so we can try again
      appInitialized = false;
      initPromise = null;
      throw error;
    }
  })();

  return initPromise;
}

// Vercel serverless function handler
export default async function handler(req: Request, res: Response) {
  // Ensure JSON responses for API routes
  if (req.path?.startsWith('/api')) {
    res.setHeader('Content-Type', 'application/json');
  }

  try {
    // Initialize app on first request with timeout
    await Promise.race([
      initializeApp(),
      new Promise((_, reject) => 
        setTimeout(() => reject(new Error("Initialization timeout")), 15000)
      )
    ]);
  } catch (initError: any) {
    console.error("Initialization error:", initError);
    if (!res.headersSent) {
      return res.status(500).json({ 
        error: "Failed to initialize application",
        message: initError.message || "Unknown error",
        details: process.env.NODE_ENV === "development" ? initError.stack : undefined
      });
    }
    return;
  }

  // Handle the request with Express and wait for it to complete
  return new Promise<void>((resolve) => {
    // Set a timeout to prevent hanging (Vercel has 10s timeout for Hobby, 60s for Pro)
    const timeout = setTimeout(() => {
      if (!res.headersSent) {
        console.error("Request timeout - sending error response");
        res.setHeader('Content-Type', 'application/json');
        res.status(504).json({ 
          error: "Request timeout",
          message: "The request took too long to process"
        });
      }
      cleanup();
    }, 50000); // 50s timeout (leave buffer for Vercel's 60s limit)

    // Handle request completion
    const cleanup = () => {
      clearTimeout(timeout);
      res.removeListener('finish', onFinish);
      res.removeListener('close', onClose);
      resolve();
    };

    const onFinish = () => {
      cleanup();
    };

    const onClose = () => {
      cleanup();
    };

    res.once('finish', onFinish);
    res.once('close', onClose);

    // Handle the request with Express
    app(req, res, (err?: any) => {
      if (err) {
        console.error("Express middleware error:", err);
        if (!res.headersSent) {
          // Ensure JSON response for errors
          res.setHeader('Content-Type', 'application/json');
          res.status(500).json({ 
            error: "Internal server error", 
            message: err.message || "An unexpected error occurred"
          });
        }
        cleanup();
      }
    });
  });
}

