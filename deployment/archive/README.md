# Archived troubleshoot scripts

One-off fixes for past production incidents (Cloudflare 523, DNS, git conflicts, SSL, etc.). Prefer the scripts in `deploy/`, `setup/`, and `firewall/` for normal operations.

Run from the project root on the server, for example:

```bash
bash deployment/archive/diagnose-523.sh
bash deployment/archive/fix-cloudflare-523.sh
```

These are not wired into `package.json`.
