import type { Request, Response, NextFunction } from "express";

/**
 * Security headers middleware
 * Adds essential security headers to prevent common attacks
 */
export function securityHeaders(req: Request, res: Response, next: NextFunction) {
  // Prevent clickjacking
  res.setHeader("X-Frame-Options", "DENY");
  
  // Prevent MIME type sniffing
  res.setHeader("X-Content-Type-Options", "nosniff");
  
  // Enable XSS protection
  res.setHeader("X-XSS-Protection", "1; mode=block");
  
  // Strict Transport Security (HSTS) - only in production with HTTPS
  if (process.env.NODE_ENV === "production" && req.secure) {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  
  // Content Security Policy
  // Note: 'unsafe-inline' and 'unsafe-eval' are required for React and some libraries
  // Consider tightening this in the future by using nonces or hashes
  // Added https://static.cloudflareinsights.com for Cloudflare Web Analytics (if using Cloudflare proxy)
  // If not using Cloudflare, you can remove this domain to tighten security
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: https: blob: https://www.figma.com; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self' ws: wss: https://static.cloudflareinsights.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self';"
  );
  
  // Referrer Policy
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  
  // Permissions Policy
  res.setHeader(
    "Permissions-Policy",
    "geolocation=(), microphone=(), camera=()"
  );
  
  next();
}

