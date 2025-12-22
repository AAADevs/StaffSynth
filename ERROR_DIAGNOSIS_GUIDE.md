# Error Diagnosis Guide

## Summary of Errors

### 1. ✅ CSP Violation (FIXED)
**Error:** `Loading the script 'https://static.cloudflareinsights.com/beacon.min.js' violates Content Security Policy`

**Status:** ✅ **FIXED** - Updated CSP to allow Cloudflare Insights

**What was done:**
- Updated `server/middleware/security-headers.ts` to include `https://static.cloudflareinsights.com` in:
  - `script-src` directive
  - `connect-src` directive

**Next Steps:**
- Restart your server for changes to take effect
- The CSP error should no longer appear

---

### 2. ⚠️ API Connection Errors (NEEDS INVESTIGATION)
**Error:** `ERR_CONNECTION_RESET` for:
- `/api/biometric-devices`
- `/api/attendance?employeeId=8&month=11&year=2025`

**Status:** ⚠️ **INVESTIGATING** - Server is running, but browser shows connection resets

**Diagnostic Results:**
✅ Server is reachable at `http://localhost:3000`
✅ API endpoints exist and respond (return 401 when not authenticated, which is expected)
✅ Endpoints are properly configured in `server/routes.ts`

---

## Why ERR_CONNECTION_RESET Happens

`ERR_CONNECTION_RESET` means the server closed the connection before the response was fully sent. Common causes:

### 1. **Session/Authentication Issues** (Most Likely)
- **Symptom:** Browser makes request but session cookie is missing/expired
- **Solution:** 
  - Make sure you're logged in
  - Check browser DevTools → Application → Cookies
  - Clear cookies and log in again
  - Check if session is configured correctly in `.env`

### 2. **Network/Proxy Issues**
- **Symptom:** Intermittent connection resets
- **Solution:**
  - Check if you're behind a corporate proxy
  - Try accessing from a different network
  - Check firewall settings

### 3. **Server Closing Connections Too Early**
- **Symptom:** Server responds but closes connection before browser receives it
- **Solution:** Check server logs for errors

### 4. **CORS or Security Headers**
- **Symptom:** Connection resets on specific requests
- **Solution:** Already fixed CSP, but check if other headers are blocking

---

## Step-by-Step Troubleshooting

### Step 1: Verify You're Logged In
1. Open browser DevTools (F12)
2. Go to **Application** tab → **Cookies**
3. Check if `connect.sid` cookie exists
4. If missing, log in again

### Step 2: Check Server Logs
```bash
# If using npm run dev
# Check terminal where server is running

# If using PM2
pm2 logs staffsynth --lines 50
```

Look for:
- Authentication errors
- Database connection errors
- Route handler errors

### Step 3: Test API Endpoints Directly
Run the diagnostic script:
```bash
node check-server-status.js
```

This will show:
- ✅ Server reachability
- ✅ API endpoint status
- ⚠️ Authentication requirements

### Step 4: Check Browser Network Tab
1. Open DevTools → **Network** tab
2. Make a request that fails
3. Click on the failed request
4. Check:
   - **Status:** Should show the actual error
   - **Headers:** Check request/response headers
   - **Response:** See what the server actually returned

### Step 5: Verify Session Configuration
Check your `.env` file has:
```env
SESSION_SECRET=your-secret-key-here
```

If missing or incorrect, sessions won't work properly.

---

## Quick Fixes to Try

### Fix 1: Clear Browser Data
1. Open DevTools (F12)
2. Right-click the refresh button
3. Select "Empty Cache and Hard Reload"
4. Or manually clear:
   - Application → Storage → Clear site data

### Fix 2: Restart Server
```bash
# Stop server (Ctrl+C if running in terminal)
# Or if using PM2:
pm2 restart staffsynth

# Start again
npm run dev
```

### Fix 3: Check Session Store
If using MongoDB for sessions, verify:
- MongoDB connection is working
- Session collection exists
- No connection timeouts

### Fix 4: Verify API Request Format
In browser DevTools → Network, check that requests have:
- ✅ `credentials: "include"` (for cookies)
- ✅ Correct URL format
- ✅ Proper headers

---

## Expected Behavior

### When Logged In:
- ✅ API requests should return 200 OK
- ✅ Data should load successfully
- ✅ No connection resets

### When NOT Logged In:
- ⚠️ API requests return 401 Unauthorized
- ⚠️ This is **normal** - endpoints require authentication
- ⚠️ Browser may show connection reset if session handling is misconfigured

---

## If Errors Persist

### Check These Files:
1. **`server/auth.ts`** - Authentication middleware
2. **`server/middleware/security-headers.ts`** - CSP and security headers
3. **`client/src/lib/queryClient.ts`** - API request handling
4. **`.env`** - Session and database configuration

### Common Issues:
- **Session secret not set:** Add `SESSION_SECRET` to `.env`
- **MongoDB connection failed:** Check `MONGODB_URI` in `.env`
- **Port conflict:** Another app using port 3000
- **Firewall blocking:** Check Windows Firewall or antivirus

---

## Diagnostic Script Usage

The `check-server-status.js` script helps diagnose issues:

```bash
# Run diagnostic
node check-server-status.js

# Expected output when server is running:
# ✅ Server is reachable
# ⚠️ Endpoints require authentication (this is normal)
```

If the script shows server is NOT reachable:
1. Start the server: `npm run dev`
2. Check if port 3000 is available
3. Verify no firewall is blocking

---

## Next Steps

1. ✅ **CSP Error:** Fixed - restart server
2. ⚠️ **Connection Reset:** 
   - Verify you're logged in
   - Check browser cookies
   - Review server logs
   - Run diagnostic script

If connection resets continue after trying these steps, the issue is likely:
- Session configuration problem
- Network/proxy interference
- Browser-specific issue (try different browser)

---

## Contact/Support

If issues persist:
1. Check server logs for detailed error messages
2. Review browser console for client-side errors
3. Verify all environment variables are set correctly
4. Test with a fresh browser session (incognito mode)

