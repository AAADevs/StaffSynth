# Migration Guide: Console Statements to Logger Utility

This guide helps you migrate from `console.*` statements to the secure logger utility.

## Why Migrate?

1. **Security**: Console statements expose code and data in production
2. **Performance**: Console statements are removed in production builds
3. **Consistency**: Centralized logging makes debugging easier

## Client-Side Migration

### Before
```typescript
console.log("User data:", userData);
console.error("API error:", error);
```

### After
```typescript
import { logger } from "@/lib/logger";

logger.log("User data:", userData);
logger.error("API error:", error);
```

## Server-Side Migration

### Before
```typescript
console.log("Processing request");
console.error("Database error:", err);
```

### After
```typescript
import { logger } from "../lib/logger";

logger.log("Processing request");
logger.error("Database error:", err);
```

## Error Handling Migration

### Before
```typescript
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  console.error(err);
  res.status(500).json({ error: err.message });
});
```

### After
```typescript
import { sanitizeErrorForClient } from "./lib/logger";

app.use(async (err: any, req: Request, res: Response, next: NextFunction) => {
  const sanitized = sanitizeErrorForClient(err);
  logger.error("Request error", err);
  res.status(sanitized.status || 500).json({ 
    message: sanitized.message 
  });
});
```

## Automated Migration (Optional)

You can use find-and-replace in your IDE:

1. **Client files** (`client/src/**/*.ts`, `client/src/**/*.tsx`):
   - Find: `console.log(` → Replace: `logger.log(`
   - Find: `console.error(` → Replace: `logger.error(`
   - Find: `console.warn(` → Replace: `logger.warn(`
   - Add import: `import { logger } from "@/lib/logger";`

2. **Server files** (`server/**/*.ts`):
   - Find: `console.log(` → Replace: `logger.log(`
   - Find: `console.error(` → Replace: `logger.error(`
   - Find: `console.warn(` → Replace: `logger.warn(`
   - Add import: `import { logger } from "./lib/logger";` (adjust path as needed)

## Important Notes

- **Never log sensitive data**: Passwords, tokens, API keys, etc.
- **Use appropriate log levels**: `log` for info, `error` for errors, `warn` for warnings
- **Logger automatically handles production**: No need for manual checks

## Verification

After migration, verify:
1. No `console.*` statements in production code
2. All imports are correct
3. Build succeeds without errors
4. Production build has no console output
