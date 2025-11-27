# UUID and Sanitization Implementation

This document describes the UUID implementation and input sanitization across the application.

## UUID Implementation

### ✅ Updated to Use UUID

All ID generation now uses `crypto.randomUUID()` instead of `Date.now().toString()`:

1. **User IDs** (`server/storage.ts`):
   - `createUserWithPassword()` - Now uses `crypto.randomUUID()`

2. **Company IDs** (`server/modules/companies/service.ts`):
   - Already using `crypto.randomUUID()`

3. **Subscription Plan IDs** (`server/modules/subscription-plans/service.ts`):
   - Already using `crypto.randomUUID()`

4. **Subscription IDs** (`server/modules/subscriptions/service.ts`):
   - Already using `crypto.randomUUID()`

5. **Invitation IDs** (`server/modules/invitations/service.ts`):
   - Already using `crypto.randomUUID()`

6. **Legacy User Creation** (`server/routes.ts`):
   - Updated to use `crypto.randomUUID()`

### ⚠️ Numeric IDs (Legacy Support)

Some collections still use numeric IDs for backward compatibility:
- Employees (uses `getNextId()`)
- Departments (uses `getNextId()`)
- Shifts (uses `getNextId()`)
- Attendance Records (uses `getNextId()`)
- Roles (uses `getNextId()`)
- Permissions (uses `getNextId()`)
- Biometric Devices (uses `getNextId()`)

**Note**: These can be migrated to UUIDs in the future if needed, but numeric IDs are fine for internal references.

## Input Sanitization

### Sanitization Middleware

All routes now have input sanitization applied via middleware:

```typescript
// Applied globally in server/routes.ts
app.use(sanitizeAll);
```

This sanitizes:
- **Request Body** - All POST/PUT/PATCH data
- **Query Parameters** - All GET query strings
- **URL Parameters** - All route parameters

### Sanitization Functions

Located in `server/utils/sanitize.ts`:

#### `sanitizeString(input)`
- Removes HTML tags
- Trims whitespace
- Removes JavaScript event handlers
- Removes `javascript:` protocol
- Limits length to 10,000 characters

#### `sanitizeEmail(input)`
- Validates email format
- Converts to lowercase
- Trims whitespace
- Limits length to 255 characters
- Throws error if invalid

#### `sanitizeNumber(input)`
- Converts to number
- Returns `null` if invalid

#### `sanitizeInteger(input)`
- Converts to integer
- Returns `null` if invalid

#### `sanitizeBoolean(input)`
- Converts string "true"/"1"/"yes" to boolean
- Handles various input types

#### `sanitizeUrl(input)`
- Validates URL format
- Only allows `http://` and `https://` protocols
- Returns `null` if invalid

#### `sanitizeObject(obj, allowedKeys?)`
- Recursively sanitizes object properties
- Optionally filters by allowed keys
- Preserves data types

#### `sanitizeId(input)`
- Validates UUID format
- Validates MongoDB ObjectId format
- Validates numeric IDs (legacy)
- Returns `null` if invalid

#### `escapeHtml(text)`
- Escapes HTML entities (`<`, `>`, `&`, `"`, `'`)
- Prevents XSS attacks

### What Gets Sanitized

**Automatically sanitized:**
- All string inputs (HTML tags removed, trimmed)
- All email addresses (validated and normalized)
- All URLs (validated and protocol-checked)
- All IDs (validated format)
- All numbers (type-checked)

**Protected against:**
- XSS (Cross-Site Scripting) attacks
- SQL Injection (via input validation)
- HTML injection
- JavaScript injection
- Malformed data

## Usage Examples

### In Routes

Sanitization is automatic via middleware, but you can also use it manually:

```typescript
import { sanitizeString, sanitizeEmail, sanitizeId } from "../utils/sanitize";

app.post("/api/users", async (req, res) => {
  // Already sanitized by middleware, but you can re-sanitize if needed
  const email = sanitizeEmail(req.body.email);
  const name = sanitizeString(req.body.name);
  const userId = sanitizeId(req.params.id);
  
  // ... rest of handler
});
```

### In Services

```typescript
import { sanitizeString, sanitizeEmail } from "../utils/sanitize";

export class UserService {
  async create(data: CreateUserInput) {
    // Sanitize inputs
    const email = sanitizeEmail(data.email);
    const firstName = sanitizeString(data.firstName);
    const lastName = sanitizeString(data.lastName);
    
    // ... create user
  }
}
```

## Security Features

### 1. XSS Protection
- All HTML tags are stripped from string inputs
- HTML entities are escaped when displaying
- JavaScript event handlers are removed

### 2. Injection Prevention
- Email validation prevents email injection
- URL validation prevents protocol injection
- ID validation prevents invalid ID attacks

### 3. Data Type Safety
- Numbers are validated as numbers
- Booleans are properly converted
- Strings are trimmed and limited in length

### 4. Input Length Limits
- Strings: 10,000 characters max
- Emails: 255 characters max
- Prevents DoS via large inputs

## Testing Sanitization

### Test XSS Protection
```bash
curl -X POST http://localhost:3000/api/users \
  -H "Content-Type: application/json" \
  -d '{"name": "<script>alert(\"XSS\")</script>John"}'
# Should strip <script> tags
```

### Test Email Validation
```bash
curl -X POST http://localhost:3000/api/auth/signup \
  -H "Content-Type: application/json" \
  -d '{"email": "invalid-email", "password": "test123"}'
# Should return validation error
```

### Test URL Validation
```bash
curl -X POST http://localhost:3000/api/companies \
  -H "Content-Type: application/json" \
  -d '{"website": "javascript:alert(1)"}'
# Should return null or error
```

## Migration Notes

### Existing Data
- Existing numeric IDs continue to work
- New records use UUIDs
- No migration needed for IDs

### Breaking Changes
- None - sanitization is additive
- All existing endpoints continue to work
- Inputs are sanitized transparently

## Best Practices

1. **Always use sanitization middleware** - Applied globally
2. **Validate with Zod schemas** - Use in addition to sanitization
3. **Sanitize before database** - Sanitize in services, not just routes
4. **Escape on output** - Use `escapeHtml()` when displaying user input
5. **Validate IDs** - Always use `sanitizeId()` for user-provided IDs

## Files Modified

### New Files
- `server/utils/sanitize.ts` - Sanitization utilities
- `server/middleware/sanitize-input.ts` - Sanitization middleware

### Modified Files
- `server/storage.ts` - Updated `createUserWithPassword()` to use UUID
- `server/routes.ts` - Added sanitization middleware, updated ID generation
- All module services already use UUID (companies, subscriptions, etc.)

## Future Improvements

1. **Migrate numeric IDs to UUIDs** - For better scalability
2. **Add rate limiting** - Prevent abuse
3. **Add CSRF protection** - For form submissions
4. **Add request size limits** - Prevent DoS
5. **Add input validation logging** - Track suspicious inputs

