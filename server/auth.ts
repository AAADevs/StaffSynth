/**
 * Authentication middleware with role normalization
 * 
 * DEV_FORCE_ROLE:
 * Optional local development override for role-based access.
 * Example:
 *   DEV_FORCE_ROLE=super_admin
 * Never used in production.
 * 
 * This module handles:
 * - Passport.js authentication (Local & Google OAuth)
 * - Session management
 * - Role normalization and propagation to req.user
 * - DEV_FORCE_ROLE fallback for local development
 */
import passport from "passport";
import session from "express-session";
import MongoStore from "connect-mongo";
import type { Express, RequestHandler } from "express";
import { Strategy as LocalStrategy } from "passport-local";
import { Strategy as GoogleStrategy } from "passport-google-oauth20";
import { storage } from "./storage";
import { mongoose } from "./db";

// Simple local user session management
function updateUserSession(user: any) {
  user.id = user.id || 'local-user';
  user.email = user.email || 'local@example.com';
  user.firstName = user.firstName || 'Local';
  user.lastName = user.lastName || 'User';
  user.expires_at = Date.now() + (7 * 24 * 60 * 60 * 1000); // 1 week from now
}

async function upsertUser(userData: any) {
  // Get existing user to preserve role if it exists
  const existingUser = await storage.getUser(userData.id);
  await storage.upsertUser({
    id: userData.id,
    email: userData.email,
    firstName: userData.firstName,
    lastName: userData.lastName,
    profileImageUrl: userData.profileImageUrl,
    role: existingUser?.role || "super_admin", // Set to super_admin if no role exists
  });
}

// Extend session to include companyId
declare module "express-session" {
  interface SessionData {
    companyId?: string;
  }
}

export function getSession() {
  const sessionTtl = 7 * 24 * 60 * 60 * 1000; // 1 week
  
  // Use MongoDB for session storage (required for serverless/Vercel)
  // Use connection string directly for better compatibility
  const mongoStore = MongoStore.create({
    mongoUrl: process.env.MONGODB_URI || process.env.DATABASE_URL,
    collectionName: 'sessions',
    ttl: sessionTtl / 1000, // TTL in seconds
    touchAfter: 24 * 3600, // Lazy session update (1 day)
    autoRemove: 'native', // Use MongoDB's native TTL index
  });
  
  return session({
    secret: process.env.SESSION_SECRET!,
    resave: false,
    saveUninitialized: false,
    store: mongoStore,
    cookie: {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production', // Only secure in production (HTTPS)
      sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax', // Required for cross-site cookies in production
      maxAge: sessionTtl,
    },
  });
}

export async function setupAuth(app: Express) {
  app.set("trust proxy", 1);
  app.use(getSession());
  app.use(passport.initialize());
  app.use(passport.session());

  // Simple local strategy for development
  passport.use(new LocalStrategy(
    {
      usernameField: 'email',
      passwordField: 'password'
    },
    async (email, password, done) => {
      try {
        // For local development, accept any login
        const user = {
          id: 'local-user-id',
          email: email || 'local@example.com',
          firstName: 'Local',
          lastName: 'User',
          profileImageUrl: null
        };
        
        await upsertUser(user);
        updateUserSession(user);
        return done(null, user);
      } catch (error) {
        return done(error);
      }
    }
  ));

  // Google OAuth Strategy
  if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
    // Build callback URL - use environment variable or construct dynamically
    // Priority: GOOGLE_CALLBACK_URL > FRONTEND_URL > API_BASE_URL > VERCEL_URL > default
    const getCallbackURL = (): string => {
      if (process.env.GOOGLE_CALLBACK_URL) {
        return process.env.GOOGLE_CALLBACK_URL;
      }
      
      const baseUrl = process.env.FRONTEND_URL || 
                      process.env.API_BASE_URL || 
                      (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : null);
      
      if (baseUrl) {
        return `${baseUrl.replace(/\/$/, '')}/api/auth/google/callback`;
      }
      
      // Fallback for development
      if (process.env.NODE_ENV !== 'production') {
        return '/api/auth/google/callback';
      }
      
      // Production fallback - should ideally be set via env vars
      console.warn('[Auth] GOOGLE_CALLBACK_URL not set - using relative path. Set FRONTEND_URL or GOOGLE_CALLBACK_URL for production.');
      return '/api/auth/google/callback';
    };
    
    const callbackURL = getCallbackURL();
    console.log(`[Auth] Google OAuth callback URL: ${callbackURL}`);

    passport.use(new GoogleStrategy(
      {
        clientID: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        callbackURL: callbackURL,
      },
      async (accessToken, refreshToken, profile, done) => {
        try {
          // Extract user information from Google profile
          const email = profile.emails?.[0]?.value;
          const firstName = profile.name?.givenName || profile.displayName?.split(' ')[0] || 'User';
          const lastName = profile.name?.familyName || profile.displayName?.split(' ').slice(1).join(' ') || '';
          const profileImageUrl = profile.photos?.[0]?.value || null;
          
          if (!email) {
            return done(new Error("No email found in Google profile"), undefined);
          }

          // Use Google ID as user ID
          const userId = `google_${profile.id}`;

          // Check if user exists
          const existingUser = await storage.getUser(userId);
          
          // If user doesn't exist, create new user
          if (!existingUser) {
            // Check if email already exists with different auth method
            const userByEmail = await storage.getUserByEmail(email);
            if (userByEmail) {
              // Link Google account to existing user
              await storage.updateUser(userByEmail.id, {
                profileImageUrl: profileImageUrl || userByEmail.profileImageUrl,
              });
              const updatedUser = await storage.getUser(userByEmail.id);
              return done(null, updatedUser);
            }

            // Create new user with Google account
            const newUser = await storage.upsertUser({
              id: userId,
              email,
              firstName,
              lastName,
              profileImageUrl,
              role: "user", // Default role for new users
            });
            return done(null, newUser);
          }

          // Update existing user's profile image if available
          if (profileImageUrl && existingUser.profileImageUrl !== profileImageUrl) {
            await storage.updateUser(userId, { profileImageUrl });
            const updatedUser = await storage.getUser(userId);
            return done(null, updatedUser);
          }

          return done(null, existingUser);
        } catch (error: any) {
          console.error("Google OAuth error:", error);
          return done(error, undefined);
        }
      }
    ));
  } else {
    console.warn("Google OAuth not configured: GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are required");
  }

  passport.serializeUser((user: Express.User, cb) => cb(null, user));
  passport.deserializeUser((user: Express.User, cb) => cb(null, user));

  // Google OAuth routes
  app.get("/api/auth/google", (req, res, next) => {
    // Check if Google OAuth is configured
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
      console.error("[Auth] Google OAuth attempted but not configured");
      return res.redirect(`/?error=${encodeURIComponent("Google Sign-In is not configured")}`);
    }
    
    // Store the mode (signin/signup) in session if provided
    if (req.query.mode) {
      (req.session as any).authMode = req.query.mode;
    }
    
    console.log("[Auth] Starting Google OAuth flow");
    
    passport.authenticate("google", {
      scope: ["profile", "email"],
    })(req, res, next);
  });

  app.get("/api/auth/google/callback", (req, res, next) => {
    console.log("[Auth] Google OAuth callback received");
    
    // Check for OAuth error in query string
    if (req.query.error) {
      console.error("[Auth] Google OAuth error in callback:", req.query.error, req.query.error_description);
      const errorMsg = req.query.error_description || req.query.error || "Authentication failed";
      return res.redirect(`/?error=${encodeURIComponent(String(errorMsg))}`);
    }
    
    passport.authenticate("google", (err: any, user: any, info: any) => {
      if (err) {
        console.error("[Auth] Google OAuth callback error:", {
          error: err.message || err,
          stack: err.stack,
          info: info,
        });
        
        // Handle specific error cases
        let errorMessage = "Authentication failed";
        if (err.message?.includes("redirect_uri_mismatch")) {
          errorMessage = "OAuth redirect URI mismatch. Check Google Console settings.";
        } else if (err.message?.includes("invalid_client")) {
          errorMessage = "Invalid OAuth client. Check GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.";
        } else if (err.message) {
          errorMessage = err.message;
        }
        
        return res.redirect(`/?error=${encodeURIComponent(errorMessage)}`);
      }
      
      if (!user) {
        console.error("[Auth] Google OAuth callback: No user returned", { info });
        return res.redirect(`/?error=${encodeURIComponent("Authentication failed - no user data received")}`);
      }

      console.log("[Auth] Google OAuth successful, creating session for:", user.id || user.email);
      
      req.login(user, (loginErr: any) => {
        if (loginErr) {
          console.error("[Auth] Session creation error:", loginErr);
          return res.redirect(`/?error=${encodeURIComponent("Failed to create session")}`);
        }
        
        console.log("[Auth] Google OAuth session created successfully");
        
        // Redirect to dashboard
        return res.redirect("/");
      });
    })(req, res, next);
  });

  // Simple login endpoint - just creates a local user (for development)
  app.get("/api/login", (req, res) => {
    const user = {
      id: 'local-user-id',
      email: 'local@example.com',
      firstName: 'Local',
      lastName: 'User',
      profileImageUrl: null
    };
    
    req.login(user, (err) => {
      if (err) {
        return res.status(500).json({ message: "Login failed" });
      }
      res.redirect("/");
    });
  });

  app.get("/api/logout", (req, res) => {
    req.logout(() => {
      res.redirect("/");
    });
  });
}

/**
 * DEV_FORCE_ROLE:
 * Optional local development override for role-based access.
 * Example:
 *   DEV_FORCE_ROLE=super_admin
 * Never used in production.
 */
export const isAuthenticated: RequestHandler = async (req: any, res, next) => {
  if (!req.isAuthenticated()) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  // Ensure req.user exists and has required properties
  if (!req.user) {
    return res.status(401).json({ message: "User session invalid" });
  }

  // Fetch full user from database to ensure role is populated
  const userId = req.user.id || req.user.claims?.sub;
  if (userId) {
    try {
      const fullUser = await storage.getUser(userId);
      if (fullUser) {
        // Normalize role from multiple possible sources
        const rawRole =
          fullUser?.role ||
          req.user?.role ||
          req.user?.userRole ||
          req.user?.type ||
          req.auth?.role ||
          req.auth?.user?.role ||
          req.jwt?.role ||
          req.jwt?.user?.role;

        let resolvedRole =
          typeof rawRole === "string" ? rawRole : undefined;

        // Normalize role format
        if (resolvedRole) {
          resolvedRole = resolvedRole
            .toLowerCase()
            .replace(/[\s-]/g, "_");
        }

        // DEV FALLBACK (LOCAL ONLY)
        if (
          !resolvedRole &&
          process.env.NODE_ENV !== "production" &&
          process.env.DEV_FORCE_ROLE
        ) {
          resolvedRole = process.env.DEV_FORCE_ROLE
            .toLowerCase()
            .replace(/[\s-]/g, "_");

          console.warn(
            "[AUTH][DEV] DEV_FORCE_ROLE applied:",
            resolvedRole
          );
        }

        // Merge full user data with session user, ensuring role is set
        req.user = {
          ...req.user,
          id: fullUser.id || req.user.id,
          email: fullUser.email || req.user.email,
          firstName: fullUser.firstName || req.user.firstName,
          lastName: fullUser.lastName || req.user.lastName,
          companyId: fullUser.companyId || req.user.companyId,
          role: resolvedRole || fullUser.role,
        };
      }
    } catch (error) {
      console.error("[AUTH] Error fetching user for role normalization:", error);
      // Continue with existing req.user - don't block request
    }
  }

  // Defensive logging if role is still missing
  if (!req.user.role) {
    console.warn("[AUTH] User role missing", {
      user: {
        id: req.user.id,
        email: req.user.email,
        hasRole: !!req.user.role,
        role: req.user.role,
      },
      source: "auth-middleware",
    });
  }

  // For local development, always allow authenticated users
  // Remove the token refresh logic since we don't have OIDC tokens
  return next();
};

