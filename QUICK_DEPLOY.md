# Quick Deployment Guide

## One-Command Deployment

```bash
cd /var/www/staffsynth
sudo ./deploy-production.sh
```

## Manual Steps (if needed)

### 1. Setup Firewall (First time only)
```bash
sudo ./setup-cloudflare-firewall.sh
```

### 2. Deploy Application
```bash
cd /var/www/staffsynth
npm install
npm run build
pm2 start ecosystem.config.cjs
pm2 save
```

### 3. Verify
```bash
./verify-deployment.sh
```

## Cloudflare Settings

1. **DNS:** `staffsynth.com` → Your IP → **Proxied** (orange cloud)
2. **SSL/TLS:** **Full (strict)**
3. **Always Use HTTPS:** **ON**

## Common Commands

```bash
# Restart app
pm2 restart staffsynth

# View logs
pm2 logs staffsynth

# Check status
pm2 status

# Rebuild and restart
npm run build && pm2 restart staffsynth
```

## Troubleshooting

**523 Error (Origin unreachable)?** → Run: `sudo ./fix-cloudflare-523.sh`

**522 Error?** → Run: `sudo ./setup-cloudflare-firewall.sh`

**App not starting?** → Check: `pm2 logs staffsynth`

**Build fails?** → Clean: `rm -rf dist/ node_modules/.cache && npm install && npm run build`

**Quick diagnostic:** → Run: `./diagnose-523.sh`

---

For detailed guide, see: `PRODUCTION_DEPLOYMENT_GUIDE.md`

