#!/bin/bash

# Quick PM2 status check without hanging

echo "========================================="
echo "PM2 Status Check"
echo "========================================="
echo ""

# 1. Check PM2 list
echo "1. PM2 Process List:"
echo "----------------------------------------"
pm2 list
echo ""

# 2. Check PM2 logs (non-streaming)
echo "2. Recent PM2 Logs (last 30 lines, non-streaming):"
echo "----------------------------------------"
pm2 logs staffsynth --lines 30 --nostream 2>&1 | tail -30
echo ""

# 3. Check PM2 error logs
echo "3. Recent PM2 Error Logs:"
echo "----------------------------------------"
pm2 logs staffsynth --err --lines 20 --nostream 2>&1 | tail -20
echo ""

# 4. Check PM2 info
echo "4. PM2 Process Info:"
echo "----------------------------------------"
pm2 info staffsynth 2>&1 | head -30
echo ""

# 5. Check if port 3000 is listening
echo "5. Port 3000 Status:"
echo "----------------------------------------"
if netstat -tuln | grep -q ":3000 "; then
    echo "   ✓ Port 3000 is listening"
    netstat -tulnp | grep ":3000 "
else
    echo "   ❌ Port 3000 is NOT listening"
    echo "   The app is not running or crashed"
fi
echo ""

# 6. Check PM2 monit (quick status)
echo "6. Quick Status Summary:"
echo "----------------------------------------"
pm2 jlist | jq -r '.[] | select(.name=="staffsynth") | "Name: \(.name)\nStatus: \(.pm2_env.status)\nRestarts: \(.pm2_env.restart_time)\nUptime: \(.pm2_env.pm_uptime)\nCPU: \(.monit.cpu)%\nMemory: \(.monit.memory/1024/1024 | floor)MB"' 2>/dev/null || pm2 describe staffsynth | head -15
echo ""

echo "========================================="
echo "Quick Commands:"
echo "========================================="
echo ""
echo "To view logs without hanging:"
echo "  pm2 logs staffsynth --lines 50 --nostream"
echo ""
echo "To restart the app:"
echo "  pm2 restart staffsynth --update-env"
echo ""
echo "To stop and start fresh:"
echo "  pm2 stop staffsynth"
echo "  pm2 start staffsynth"
echo ""
echo "To see real-time logs (press Ctrl+C to exit):"
echo "  pm2 logs staffsynth"
echo ""

