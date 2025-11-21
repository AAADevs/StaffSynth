import passport from "passport";
import session from "express-session";
import MongoStore from "connect-mongo";
import type { Express, RequestHandler } from "express";
import { Strategy as LocalStrategy } from "passport-local";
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

export function getSession() {
  const sessionTtl = 7 * 24 * 60 * 60 * 1000; // 1 week
  
  // Use MongoDB for session storage (required for serverless/Vercel)
  // Use connection string directly for better compatibility
  const mongoStore = MongoStore.create({
    mongoUrl: process.env.DATABASE_URL,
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

  passport.serializeUser((user: Express.User, cb) => cb(null, user));
  passport.deserializeUser((user: Express.User, cb) => cb(null, user));

  // Simple login endpoint - just creates a local user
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

  // Remove callback endpoint since we don't need OIDC callback
  app.get("/api/callback", (req, res) => {
    res.redirect("/");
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

