# Cloudflare 523 Error - Expert Fix Guide

## Error: "Origin is unreachable" (Error 523)

This error means Cloudflare cannot connect to your Hostinger server.

---

## Quick Fix (Recommended)

```bash
cd /var/www/staffsynth
sudo ./fix-cloudflare-523.sh
```

This script will:
- ✅ Check if app is running
- ✅ Check if port 3000 is listening
- ✅ Test local connection
- ✅ Verify firewall configuration
- ✅ Auto-fix common issues
- ✅ Restart app if needed

---

## Manual Diagnostic

### Step 1: Check if App is Running

```bash
pm2 status
```

**Expected:** `staffsynth` should show as `online`

**If not running:**
```bash
cd /var/www/staffsynth
pm2 start ecosystem.config.cjs
pm2 save
```

### Step 2: Check if Port is Listening

```bash
netstat -tuln | grep :3000
# OR
ss -tuln | grep :3000
```

**Expected:** Should show port 3000 is LISTENING

**If not listening:**
- App may have crashed
- Check logs: `pm2 logs staffsynth`
- Restart: `pm2 restart staffsynth`

### Step 3: Test Local Connection

```bash
curl -H "Host: staffsynth.com" http://localhost:3000
```

**Expected:** Should return HTML content

**If fails:**
- App is not responding
- Check logs for errors
- Verify `.env` file exists and is correct

### Step 4: Check Firewall

```bash
sudo firewall-cmd --zone=cloudflare-node --list-all
```

**Expected:** Should show port 3000/tcp in the zone

**If not configured:**
```bash
sudo ./setup-cloudflare-firewall.sh
```

### Step 5: Verify DNS in Cloudflare

1. Go to Cloudflare Dashboard → DNS
2. Check A record for `staffsynth.com`
3. Should point to your server's public IP
4. Should be **Proxied** (orange cloud)

**Get your server IP:**
```bash
curl -4 ifconfig.me
```

---

## Common Causes & Solutions

### Cause 1: App Not Running

**Symptoms:**
- `pm2 status` shows app as stopped/errored
- Port 3000 not listening

**Fix:**
```bash
cd /var/www/staffsynth

# Check logs first
pm2 logs staffsynth --lines 50

# Restart
pm2 restart staffsynth

# If that fails, delete and restart
pm2 delete staffsynth
pm2 start ecosystem.config.cjs
pm2 save
```

### Cause 2: Firewall Blocking

**Symptoms:**
- App is running locally
- Port 3000 is listening
- But Cloudflare can't connect

**Fix:**
```bash
sudo ./setup-cloudflare-firewall.sh
```

### Cause 3: Wrong DNS IP

**Symptoms:**
- Everything works locally
- Firewall is configured
- But Cloudflare still can't connect

**Fix:**
1. Get your server's current IP:
   ```bash
   curl -4 ifconfig.me
   ```

2. Update Cloudflare DNS:
   - Go to Cloudflare Dashboard
   - DNS → A record for `staffsynth.com`
   - Update IP to match your server
   - Ensure it's **Proxied**

### Cause 4: App Crashed

**Symptoms:**
- App was running but stopped
- Error logs show crashes

**Fix:**
```bash
# Check error logs
pm2 logs staffsynth --err --lines 50

# Common issues:
# - Missing .env file
# - MongoDB connection failed
# - Port already in use
# - Out of memory

# Restart with fresh build
cd /var/www/staffsynth
npm run build
pm2 delete staffsynth
pm2 start ecosystem.config.cjs
```

### Cause 5: Port Conflict

**Symptoms:**
- Port 3000 already in use by another process
- App fails to start

**Fix:**
```bash
# Find what's using port 3000
netstat -tulpn | grep :3000

# Kill the process (replace PID)
kill -9 <PID>

# Or kill all Node processes (careful!)
pkill -f node

# Restart app
pm2 start ecosystem.config.cjs
```

---

## Complete Reset (If Nothing Works)

```bash
cd /var/www/staffsynth

# 1. Stop everything
pm2 delete all
pkill -f node

# 2. Clean build
rm -rf dist/ node_modules/.cache
npm run build

# 3. Setup firewall
sudo ./setup-cloudflare-firewall.sh

# 4. Start app
pm2 start ecosystem.config.cjs
pm2 save

# 5. Wait and test
sleep 10
curl -H "Host: staffsynth.com" http://localhost:3000

# 6. Check status
pm2 status
pm2 logs staffsynth --lines 20
```

---

## Verification Checklist

After fixing, verify:

- [ ] `pm2 status` shows `staffsynth` as `online`
- [ ] `netstat -tuln | grep :3000` shows port listening
- [ ] `curl -H "Host: staffsynth.com" http://localhost:3000` returns HTML
- [ ] `sudo firewall-cmd --zone=cloudflare-node --list-all` shows port 3000
- [ ] Cloudflare DNS A record points to correct IP
- [ ] DNS record is **Proxied** (orange cloud)
- [ ] Wait 1-2 minutes for Cloudflare to detect changes
- [ ] Test: `https://staffsynth.com`

---

## Still Not Working?

1. **Check PM2 logs:**
   ```bash
   pm2 logs staffsynth --lines 100
   ```

2. **Check system logs:**
   ```bash
   journalctl -u pm2-staffsynth -n 50
   ```

3. **Verify .env file:**
   ```bash
   cat .env | grep -E "NODE_ENV|MONGODB_URI|PORT"
   ```

4. **Test MongoDB connection:**
   ```bash
   NODE_ENV=production npm run db:recreate
   ```

5. **Check server resources:**
   ```bash
   free -h
   df -h
   top -bn1 | head -20
   ```

---

## Quick Commands Reference

```bash
# Quick diagnostic
./diagnose-523.sh

# Auto-fix everything
sudo ./fix-cloudflare-523.sh

# Check app status
pm2 status
pm2 logs staffsynth

# Restart app
pm2 restart staffsynth

# Rebuild and restart
npm run build && pm2 restart staffsynth

# Setup firewall
sudo ./setup-cloudflare-firewall.sh

# Full deployment
sudo ./deploy-production.sh
```

---

**Last Updated:** Based on Cloudflare 523 error resolution

