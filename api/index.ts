// Vercel serverless function entry point
// This file sets up the Express app for Vercel deployment
import "dotenv/config";
import express, { type Request, Response, NextFunction } from "express";
import { registerRoutes } from "../server/routes";
import { serveStatic } from "../server/vite";
import { connectDB } from "../server/db";

// Check required environment variables
if (!process.env.DATABASE_URL) {
  console.error("ERROR: DATABASE_URL environment variable is not set!");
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
      
      // Connect to MongoDB
      console.log("Connecting to MongoDB...");
      await connectDB();
      console.log("MongoDB connected successfully");

      // Register routes (returns Server but we don't need it for Vercel)
      console.log("Registering routes...");
      await registerRoutes(app);
      console.log("Routes registered successfully");

      // Error handling middleware (must be after routes)
      app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
        const status = err.status || err.statusCode || 500;
        const message = err.message || "Internal Server Error";
        console.error("Express error:", err);
        if (!res.headersSent) {
          res.status(status).json({ message });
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
    // Initialize app on first request
    await initializeApp();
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
    // Handle request completion
    const cleanup = () => {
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

