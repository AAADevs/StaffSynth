# StaffSynth deployment scripts

Shell scripts for Hostinger VPS production setup, deploy, and firewall configuration. These deploy the **staffsynth-front** app (not the separate `staffsynth/` backend).

Production app path on the server: `/var/www/staffsynth`

## Quick reference

| When | Command |
|------|---------|
| Deploy latest code to production | `npm run deploy:production` or `bash deployment/deploy/deploy-production.sh` |
| Verify production health | `npm run verify:deployment` or `bash deployment/deploy/verify-deployment.sh` |
| Deploy with explicit git pull | `bash deployment/deploy/deploy-with-git-pull.sh` |
| First-time Hostinger VPS setup | `bash deployment/setup/ubuntu-22-setup.sh` (on server) |
| Continue setup after `.env` is ready | `bash deployment/setup/continue-setup.sh` (on server) |
| Upload setup script from local machine | `bash deployment/deploy/deploy-to-hostinger.sh` |
| Configure Cloudflare firewall | `sudo bash deployment/firewall/setup-cloudflare-firewall.sh` |
| Configure nginx + SSL | `sudo bash deployment/firewall/setup-nginx-ssl.sh` |
| Check PM2 / start app | `bash deployment/deploy/check-pm2-status.sh` |

## Folder layout

```
deployment/
  deploy/       Day-to-day deployment and server checks
  setup/        First-time server and environment setup
  firewall/     nginx, SSL, Cloudflare, and firewall helpers
  archive/      One-off incident fixes (523, DNS, git conflicts) — rarely needed
  _lib/         Shared path helpers for scripts
```

## npm scripts

| Script | Maps to |
|--------|---------|
| `deploy:production` | `deployment/deploy/deploy-production.sh` |
| `verify:deployment` | `deployment/deploy/verify-deployment.sh` |

Archived troubleshoot scripts (Cloudflare 523, etc.) live under `deployment/archive/` and are not wired into `package.json`.

## On the production server

After `git pull`, run deploy from the project root:

```bash
cd /var/www/staffsynth
bash deployment/deploy/deploy-production.sh
```

Or use PM2 with `ecosystem.config.cjs` at the project root (unchanged).
