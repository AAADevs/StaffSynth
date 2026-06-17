#!/bin/bash

# ============================================
# Deployment Verification Script
# ============================================

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../_lib/paths.sh"

PROJECT_DIR="/var/www/staffsynth"
DOMAIN="staffsynth.com"
PORT=3000

echo "=========================================="
echo "Deployment Verification"
echo "=========================================="
echo ""

cd "$PROJECT_DIR" || { echo "❌ Cannot access $PROJECT_DIR"; exit 1; }

# Check 1: .env file
echo "1. Checking .env file..."
if [ -f ".env" ]; then
    echo "   ✓ .env exists"
    if grep -q "NODE_ENV=production" .env; then
        echo "   ✓ NODE_ENV=production"
    else
        echo "   ⚠️  NODE_ENV not set to production"
    fi
    if grep -q "MONGODB_URI" .env; then
        echo "   ✓ MONGODB_URI configured"
        if grep -q "MONGODB_URI.*staffsynth" .env; then
            echo "   ✓ Database name includes 'staffsynth'"
        else
            echo "   ⚠️  Database name may not be 'staffsynth'"
        fi
    else
        echo "   ❌ MONGODB_URI not found"
    fi
else
    echo "   ❌ .env file not found"
fi
echo ""

# Check 2: Build artifacts
echo "2. Checking build artifacts..."
if [ -f "dist/index.js" ]; then
    echo "   ✓ dist/index.js exists"
    SIZE=$(du -h dist/index.js | cut -f1)
    echo "   ✓ Size: $SIZE"
else
    echo "   ❌ dist/index.js not found - build may have failed"
fi

if [ -d "dist/public" ]; then
    echo "   ✓ dist/public directory exists"
else
    echo "   ⚠️  dist/public not found"
fi
echo ""

# Check 3: PM2 process
echo "3. Checking PM2 process..."
if command -v pm2 &> /dev/null; then
    if pm2 list | grep -q "staffsynth"; then
        echo "   ✓ PM2 process 'staffsynth' is running"
        STATUS=$(pm2 jlist | grep -A 5 '"name":"staffsynth"' | grep '"pm2_env":{"status"' | cut -d'"' -f4)
        echo "   ✓ Status: $STATUS"
    else
        echo "   ❌ PM2 process 'staffsynth' not found"
    fi
else
    echo "   ⚠️  PM2 not installed"
fi
echo ""

# Check 4: Port availability
echo "4. Checking port ${PORT}..."
if netstat -tuln 2>/dev/null | grep -q ":${PORT} "; then
    echo "   ✓ Port ${PORT} is listening"
else
    echo "   ⚠️  Port ${PORT} not listening"
fi
echo ""

# Check 5: Local HTTP test
echo "5. Testing local HTTP connection..."
if curl -m 10 -H "Host: ${DOMAIN}" http://localhost:${PORT} > /tmp/test.html 2>/dev/null; then
    if grep -q "<!DOCTYPE html>" /tmp/test.html 2>/dev/null || grep -q "<html" /tmp/test.html 2>/dev/null; then
        echo "   ✓ Local HTTP connection successful"
        echo "   ✓ Returns HTML content"
    else
        echo "   ⚠️  Connection successful but no HTML detected"
    fi
    rm -f /tmp/test.html
else
    echo "   ❌ Local HTTP connection failed"
fi
echo ""

# Check 6: MongoDB connection (from logs)
echo "6. Checking MongoDB connection..."
if [ -f "logs/pm2-out.log" ]; then
    if grep -q "MongoDB connected successfully" logs/pm2-out.log; then
        echo "   ✓ MongoDB connection successful (from logs)"
    else
        echo "   ⚠️  MongoDB connection status unknown"
    fi
else
    echo "   ⚠️  Log file not found"
fi
echo ""

# Check 7: Recent errors
echo "7. Checking for recent errors..."
if [ -f "logs/pm2-error.log" ]; then
    ERROR_COUNT=$(tail -100 logs/pm2-error.log | grep -i "error\|exception\|failed" | wc -l)
    if [ "$ERROR_COUNT" -eq 0 ]; then
        echo "   ✓ No recent errors found"
    else
        echo "   ⚠️  Found $ERROR_COUNT potential errors in last 100 log lines"
        echo "   Check: tail -50 logs/pm2-error.log"
    fi
else
    echo "   ⚠️  Error log file not found"
fi
echo ""

# Check 8: Firewall (if root)
echo "8. Checking firewall configuration..."
if [ "$EUID" -eq 0 ]; then
    if firewall-cmd --zone=cloudflare-node --list-all 2>/dev/null | grep -q "ports:.*${PORT}/tcp"; then
        echo "   ✓ Firewall zone 'cloudflare-node' configured"
        echo "   ✓ Port ${PORT} open to Cloudflare"
    else
        echo "   ⚠️  Firewall may not be configured for Cloudflare"
        echo "   Run: sudo bash $SETUP_CLOUDFLARE_FIREWALL"
    fi
else
    echo "   ⚠️  Cannot check firewall (requires root)"
fi
echo ""

# Summary
echo "=========================================="
echo "Verification Complete"
echo "=========================================="
echo ""
echo "Next Steps:"
echo "1. Test external access: https://${DOMAIN}"
echo "2. Check PM2 logs: pm2 logs staffsynth"
echo "3. Monitor resources: pm2 monit"
echo ""

