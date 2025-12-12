# Security Best Practices

This document outlines the security measures implemented in the StaffSynth application.

## Production Build Security

### 1. Source Maps Disabled
- Source maps are disabled in production builds to prevent code exposure
- Configured in `vite.config.ts`

### 2. Console Statement Removal
- All `console.log`, `console.error`, etc. are automatically removed in production builds
- Use the `logger` utility from `@/lib/logger` for client-side logging
- Use the `logger` utility from `server/lib/logger` for server-side logging

### 3. Code Obfuscation
- Production builds use minification and hash-based file names
- Chunk names are obfuscated to prevent reverse engineering

## Error Handling

### Client-Side
- Errors are sanitized before being displayed to users
- Stack traces are only shown in development mode
- Sensitive information is never exposed in error messages

### Server-Side
- Error messages are sanitized to remove:
  - File paths
  - Stack traces
  - Sensitive data (passwords, tokens, API keys)
- Generic error messages are returned for 5xx errors in production

## Security Headers

The following security headers are automatically added to all responses:

- `X-Frame-Options: DENY` - Prevents clickjacking
- `X-Content-Type-Options: nosniff` - Prevents MIME type sniffing
- `X-XSS-Protection: 1; mode=block` - Enables XSS protection
- `Strict-Transport-Security` - Forces HTTPS in production
- `Content-Security-Policy` - Restricts resource loading
- `Referrer-Policy: strict-origin-when-cross-origin` - Controls referrer information
- `Permissions-Policy` - Restricts browser features

## Environment Variables

### Protection
- Never commit `.env` files to version control
- Use environment-specific configuration
- Sensitive values are never logged or exposed in error messages

### Required Variables
- `MONGODB_URI` - Database connection string
- `SESSION_SECRET` - Session encryption key
- `NODE_ENV` - Environment (development/production)

## Authentication & Authorization

- All API routes require authentication (except public endpoints)
- Role-based access control (RBAC) is enforced
- Session management uses secure cookies
- Password hashing uses bcrypt

## Input Sanitization

- All user inputs are sanitized before processing
- SQL injection prevention (using parameterized queries)
- XSS prevention through input sanitization
- File upload validation and type checking

## Logging

### Development
- Full logging with stack traces
- Detailed error messages
- Console statements enabled

### Production
- Minimal logging
- Sanitized error messages
- No console statements
- No stack traces in responses

## Best Practices for Developers

1. **Never log sensitive data**
   ```typescript
   // ❌ BAD
   console.log("Password:", password);
   
   // ✅ GOOD
   logger.log("User login attempt");
   ```

2. **Use logger utility instead of console**
   ```typescript
   // ❌ BAD
   console.log("Debug info");
   
   // ✅ GOOD
   import { logger } from "@/lib/logger";
   logger.log("Debug info");
   ```

3. **Sanitize error messages**
   ```typescript
   // ❌ BAD
   res.json({ error: err.message });
   
   // ✅ GOOD
   const { sanitizeErrorForClient } = await import("./lib/logger");
   const sanitized = sanitizeErrorForClient(err);
   res.json({ error: sanitized.message });
   ```

4. **Never expose internal paths or stack traces in production**
   ```typescript
   // ❌ BAD
   res.json({ error: err.stack });
   
   // ✅ GOOD
   res.json({ 
     error: "An error occurred",
     ...(isDevelopment && { details: err.stack })
   });
   ```

## Security Checklist

Before deploying to production:

- [ ] Source maps disabled
- [ ] Console statements removed
- [ ] Error messages sanitized
- [ ] Security headers configured
- [ ] Environment variables secured
- [ ] No sensitive data in logs
- [ ] Authentication enforced
- [ ] Input validation enabled
- [ ] HTTPS enabled
- [ ] Database credentials secured

