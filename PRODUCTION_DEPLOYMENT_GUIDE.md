# StaffSynth Production Deployment Guide
## For Hostinger VPS with Cloudflare

**Server:** Hostinger VPS (AlmaLinux 9.7)  
**Domain:** https://staffsynth.com  
**Project Root:** `/var/www/staffsynth`

---

## Quick Start

### One-Command Deployment

```bash
cd /var/www/staffsynth
chmod +x deploy-production.sh
sudo ./deploy-production.sh
```

This script will:
1. ✅ Verify and configure `.env` file
2. ✅ Install/update dependencies
3. ✅ Build the application
4. ✅ Configure firewall for Cloudflare
5. ✅ Start application with PM2
6. ✅ Pre-warm the application
7. ✅ Verify deployment

---

## Prerequisites

1. **Node.js** (v18+ recommended)
   ```bash
   node --version
   npm --version
   ```

2. **PM2** (Process Manager)
   ```bash
   npm install -g pm2
   ```

3. **Git** (if deploying from repository)
   ```bash
   git --version
   ```

4. **Firewall access** (for Cloudflare setup)
   - Run firewall scripts as root/sudo

---

## Step-by-Step Manual Deployment

### Step 1: Prepare Environment

```bash
cd /var/www/staffsynth
```

### Step 2: Configure .env File

Create or update `.env` file:

```bash
nano .env
```

**Required Configuration:**

```env
NODE_ENV=production
PORT=3000

# Security
SESSION_SECRET=your-secure-random-string-here

# Database (MUST include /staffsynth)
MONGODB_URI=mongodb+srv://user:password@cluster0.du8w5uq.mongodb.net/staffsynth?retryWrites=true&w=majority

# Email Configuration
SMTP_HOST=smtp.hostinger.com
SMTP_PORT=465
SMTP_USER=info@staffsynth.com
SMTP_PASSWORD=your-password
SMTP_FROM=noreply@staffsynth.com

# Application URLs
BASE_URL=https://staffsynth.com
APP_URL=https://staffsynth.com
```

**Important:**
- `MONGODB_URI` must include `/staffsynth` before the `?`
- `SESSION_SECRET` should be a random string (generate with: `openssl rand -base64 32`)
- Set permissions: `chmod 600 .env`

### Step 3: Install Dependencies

```bash
npm install
```

### Step 4: Build Application

```bash
npm run build
```

Verify build:
```bash
ls -lh dist/index.js
```

### Step 5: Setup Firewall for Cloudflare

```bash
chmod +x setup-cloudflare-firewall.sh
sudo ./setup-cloudflare-firewall.sh
```

This will:
- Download Cloudflare IP ranges
- Create firewall zone
- Open port 3000 only to Cloudflare IPs
- Allow DNS and SSH

### Step 6: Start with PM2

```bash
# Create logs directory
mkdir -p logs

# Start application
pm2 start ecosystem.config.cjs

# Save PM2 configuration
pm2 save

# Setup PM2 to start on boot
pm2 startup
# Follow the command it outputs
```

### Step 7: Pre-warm Application

```bash
sleep 8
curl -m 30 -H "Host: staffsynth.com" http://localhost:3000
```

### Step 8: Verify Deployment

```bash
chmod +x verify-deployment.sh
./verify-deployment.sh
```

---

## Cloudflare Configuration

### Required Settings

1. **DNS**
   - `staffsynth.com` → A record → Your server IP → **Proxied** (orange cloud)

2. **SSL/TLS**
   - Mode: **Full (strict)**
   - Always Use HTTPS: **ON**

3. **Speed**
   - Auto Minify: Enable HTML, CSS, JS

4. **Caching**
   - Cache Level: Standard

### Why Full (strict)?

- Cloudflare proxies traffic to your server
- Your server uses HTTP (port 3000)
- Cloudflare handles SSL termination
- Full (strict) ensures secure connection between Cloudflare and your server

---

## PM2 Management

### Useful Commands

```bash
# Check status
pm2 status

# View logs
pm2 logs staffsynth

# Restart application
pm2 restart staffsynth

# Stop application
pm2 stop staffsynth

# Monitor resources
pm2 monit

# View detailed info
pm2 show staffsynth
```

### Log Files

- Error logs: `logs/pm2-error.log`
- Output logs: `logs/pm2-out.log`
- View: `tail -f logs/pm2-error.log`

---

## Troubleshooting

### Issue: Cloudflare 523 Error (Origin is unreachable)

**Cause:** Cloudflare cannot connect to your server. Common causes:
- Application not running
- Port 3000 not listening
- Firewall blocking Cloudflare IPs
- DNS pointing to wrong IP
- Server crashed

**Quick Fix:**
```bash
# Run expert fix script (auto-detects and fixes issues)
sudo ./fix-cloudflare-523.sh

# Or quick diagnostic
./diagnose-523.sh
```

**Manual Steps:**
1. Check if app is running: `pm2 status`
2. Check if port is listening: `netstat -tuln | grep :3000`
3. Test locally: `curl -H "Host: staffsynth.com" http://localhost:3000`
4. Check firewall: `sudo firewall-cmd --zone=cloudflare-node --list-all`
5. Verify DNS in Cloudflare points to correct server IP

### Issue: Cloudflare 522 Error

**Cause:** Port 3000 not accessible from Cloudflare IPs

**Solution:**
```bash
sudo ./setup-cloudflare-firewall.sh
```

### Issue: App Crashes on Request

**Cause:** Missing environment variables or build issues

**Solution:**
1. Check `.env` file exists and has correct values
2. Verify `import 'dotenv/config'` is in `server/index.ts` (already present)
3. Rebuild: `npm run build`
4. Check logs: `pm2 logs staffsynth`

### Issue: MongoDB Connection Failed

**Cause:** Wrong database name or connection string

**Solution:**
1. Verify `MONGODB_URI` includes `/staffsynth`
2. Check MongoDB Atlas whitelist includes your server IP
3. Test connection: `npm run db:recreate` (in production mode)

### Issue: Slow First Load (15-25 seconds)

**Cause:** Cold start - MongoDB connection + React build

**Solution:**
- Pre-warm after deployment (included in deploy script)
- Consider keeping app warm with cron job:
  ```bash
  # Add to crontab: */5 * * * * curl -m 10 -H "Host: staffsynth.com" http://localhost:3000 > /dev/null 2>&1
  ```

### Issue: Build Fails

**Cause:** Syntax errors or missing dependencies

**Solution:**
```bash
# Clean and rebuild
rm -rf dist/ node_modules/.cache
npm install
npm run build
```

### Issue: Port Already in Use

**Cause:** Previous process still running

**Solution:**
```bash
# Find process
netstat -tulpn | grep :3000

# Kill process
pm2 delete staffsynth
# Or
kill -9 <PID>
```

---

## Database Operations

### Recreate Collections (Production)

```bash
cd /var/www/staffsynth
NODE_ENV=production npm run db:recreate
```

**⚠️ Warning:** This will delete all data and recreate collections!

### Initialize Subscription Plans

```bash
NODE_ENV=production npm run init:subscription-plans
```

### Migrate to Multi-Tenant

```bash
NODE_ENV=production npm run migrate:multi-tenant
```

---

## Monitoring & Maintenance

### Health Check Script

Create a simple health check:

```bash
#!/bin/bash
# health-check.sh
if curl -f -m 5 http://localhost:3000 > /dev/null 2>&1; then
    echo "OK"
    exit 0
else
    echo "FAIL"
    pm2 restart staffsynth
    exit 1
fi
```

Add to crontab (every 5 minutes):
```bash
*/5 * * * * /var/www/staffsynth/health-check.sh
```

### Backup Strategy

1. **Database Backup:**
   ```bash
   # MongoDB Atlas has automatic backups
   # Or use mongodump for manual backup
   ```

2. **Application Backup:**
   ```bash
   # Backup .env file
   cp .env .env.backup.$(date +%Y%m%d)
   
   # Backup uploads
   tar -czf uploads-backup-$(date +%Y%m%d).tar.gz uploads/
   ```

---

## Security Checklist

- [ ] `.env` file has `chmod 600` permissions
- [ ] `SESSION_SECRET` is a strong random string
- [ ] MongoDB password is strong
- [ ] Firewall only allows Cloudflare IPs to port 3000
- [ ] SSH access is secured (key-based auth recommended)
- [ ] Regular security updates: `yum update`
- [ ] PM2 process runs as non-root user (if possible)

---

## Quick Reference

### Deployment Commands

```bash
# Full deployment
sudo ./deploy-production.sh

# Just rebuild and restart
npm run build && pm2 restart staffsynth

# Verify deployment
./verify-deployment.sh

# Setup firewall
sudo ./setup-cloudflare-firewall.sh
```

### Emergency Commands

```bash
# Restart everything
pm2 restart all

# View real-time logs
pm2 logs staffsynth --lines 50

# Check if app is responding
curl -H "Host: staffsynth.com" http://localhost:3000

# Check firewall
sudo firewall-cmd --zone=cloudflare-node --list-all
```

---

## Support

If you encounter issues:

1. Check logs: `pm2 logs staffsynth`
2. Verify deployment: `./verify-deployment.sh`
3. Check firewall: `sudo firewall-cmd --zone=cloudflare-node --list-all`
4. Test locally: `curl -H "Host: staffsynth.com" http://localhost:3000`

---

**Last Updated:** Based on deployment issues resolved November 29, 2025

