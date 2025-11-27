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
    // Build callback URL - use environment variable or construct from VERCEL_URL
    const callbackURL = process.env.GOOGLE_CALLBACK_URL || 
      (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}/api/auth/google/callback` : 
       process.env.NODE_ENV === 'production' ? 'https://staffsynth.vercel.app/api/auth/google/callback' : 
       '/api/auth/google/callback');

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
    // Store the mode (signin/signup) in session if provided
    if (req.query.mode) {
      (req.session as any).authMode = req.query.mode;
    }
    passport.authenticate("google", {
      scope: ["profile", "email"],
    })(req, res, next);
  });

  app.get("/api/auth/google/callback", (req, res, next) => {
    passport.authenticate("google", (err: any, user: any) => {
      if (err) {
        console.error("Google OAuth callback error:", err);
        return res.redirect(`/?error=${encodeURIComponent(err.message || "Authentication failed")}`);
      }
      if (!user) {
        return res.redirect(`/?error=${encodeURIComponent("Authentication failed")}`);
      }

      req.login(user, (loginErr: any) => {
        if (loginErr) {
          console.error("Login error:", loginErr);
          return res.redirect(`/?error=${encodeURIComponent("Failed to create session")}`);
        }
        // Successful login - redirect to dashboard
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

export const isAuthenticated: RequestHandler = async (req, res, next) => {
  if (!req.isAuthenticated()) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  // For local development, always allow authenticated users
  // Remove the token refresh logic since we don't have OIDC tokens
  return next();
};

