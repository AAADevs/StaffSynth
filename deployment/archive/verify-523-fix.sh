#!/bin/bash

# Quick verification script for 523 error
# Run this after fix-cloudflare-523.sh to see what's still wrong

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../_lib/paths.sh"

echo "=========================================="
echo "523 Error - Quick Verification"
echo "=========================================="
echo ""

cd /var/www/staffsynth || { echo "❌ Cannot access /var/www/staffsynth"; exit 1; }

# 1. Check if app is running
echo "1. PM2 Status:"
pm2 list | grep staffsynth || echo "   ❌ App NOT running in PM2"
echo ""

# 2. Check port 3000
echo "2. Port 3000 Status:"
if netstat -tuln 2>/dev/null | grep -q ":3000 "; then
    echo "   ✓ Port 3000 is listening"
    netstat -tulnp 2>/dev/null | grep ":3000 " | head -1
else
    echo "   ❌ Port 3000 is NOT listening"
fi
echo ""

# 3. Check local connection
echo "3. Local Connection Test:"
if curl -s -o /dev/null -w "%{http_code}" --max-time 5 http://localhost:3000 | grep -q "200\|301\|302"; then
    echo "   ✓ App responds locally"
else
    echo "   ❌ App does NOT respond locally"
    echo "   Testing: curl http://localhost:3000"
    curl -v --max-time 5 http://localhost:3000 2>&1 | head -10
fi
echo ""

# 4. Check firewall
echo "4. Firewall Status:"
if command -v firewall-cmd >/dev/null 2>&1; then
    if firewall-cmd --zone=cloudflare-node --list-all 2>/dev/null | grep -q "3000/tcp"; then
        echo "   ✓ Cloudflare firewall zone exists"
    else
        echo "   ⚠️  Cloudflare firewall zone may not be configured"
    fi
    if firewall-cmd --zone=public --list-ports 2>/dev/null | grep -q "3000"; then
        echo "   ⚠️  Port 3000 is in public zone (should be in cloudflare-node only)"
    fi
else
    echo "   ⚠️  firewalld not found"
fi
echo ""

# 5. Check server IP
echo "5. Server IP Address:"
# Get IPv4 address (not IPv6)
SERVER_IP=$(curl -4 -s ifconfig.me 2>/dev/null || curl -4 -s ipinfo.io/ip 2>/dev/null || hostname -I | grep -oE '([0-9]{1,3}\.){3}[0-9]{1,3}' | head -1)
if [ -z "$SERVER_IP" ]; then
    # Fallback: try to get from network interface
    SERVER_IP=$(ip -4 addr show | grep -oP '(?<=inet\s)\d+(\.\d+){3}' | grep -v '127.0.0.1' | head -1)
fi
if [ -z "$SERVER_IP" ]; then
    SERVER_IP="UNKNOWN - Check manually"
fi
echo "   Your server IPv4: $SERVER_IP"
echo "   ⚠️  Make sure Cloudflare A record points to this IPv4 address"
echo ""

# 6. Check recent logs
echo "6. Recent PM2 Logs (last 5 lines):"
pm2 logs staffsynth --lines 5 --nostream 2>&1 | tail -5
echo ""

# 7. Check .env
echo "7. .env Configuration:"
if [ -f ".env" ]; then
    if grep -q "NODE_ENV=production" .env; then
        echo "   ✓ NODE_ENV=production"
    else
        echo "   ❌ NODE_ENV not set to production"
    fi
    if grep -q "PORT=3000" .env; then
        echo "   ✓ PORT=3000"
    else
        echo "   ⚠️  PORT may not be set to 3000"
    fi
else
    echo "   ❌ .env file not found!"
fi
echo ""

echo "=========================================="
echo "Summary:"
echo "=========================================="
echo ""
echo "If app is NOT running:"
echo "  → pm2 start ecosystem.config.cjs"
echo ""
echo "If port 3000 is NOT listening:"
echo "  → Check PM2 logs: pm2 logs staffsynth"
echo "  → Restart: pm2 restart staffsynth"
echo ""
echo "If firewall is NOT configured:"
echo "  → sudo bash $SETUP_CLOUDFLARE_FIREWALL"
echo ""
echo "If DNS is wrong:"
echo "  → Update Cloudflare A record to: $SERVER_IP"
echo ""

