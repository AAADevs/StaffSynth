# SSH Connection Troubleshooting for Hostinger

## Common Issues and Solutions

### 1. Check if SSH is enabled and running on the server

From Hostinger's control panel:
- Go to **Advanced** → **SSH Access**
- Ensure SSH is enabled
- Verify the port (65002 in your case)

### 2. Verify connection details

Your current settings:
- **Host**: 72.61.126.112
- **Port**: 65002
- **User**: root

### 3. Test connection with verbose output

```bash
ssh -v -p 65002 root@72.61.126.112
```

This will show detailed connection information and where it's failing.

### 4. Check firewall settings

The server might have firewall rules blocking SSH. You may need to:
- Allow port 65002 in Hostinger's firewall settings
- Or use Hostinger's web terminal instead

### 5. Alternative: Use Hostinger's Web Terminal

If SSH is timing out, use Hostinger's built-in terminal:
1. Log into Hostinger control panel
2. Go to **Advanced** → **Terminal** or **SSH Access**
3. Use the web-based terminal to run commands

## Quick Commands for Web Terminal

Once you're in the web terminal, run:

```bash
cd /var/www/staffsynth
pm2 status
pm2 logs staffsynth
```

## Alternative Connection Methods

### Option 1: Use Hostinger's File Manager + Terminal
- Access via control panel
- No SSH needed

### Option 2: Check if port forwarding is needed
- Some hosting providers require VPN or special access
- Contact Hostinger support if SSH is required

### Option 3: Use SFTP instead of SSH
- For file transfers: Use FileZilla or WinSCP
- Host: 72.61.126.112
- Port: 65002 (or 22)
- Protocol: SFTP

