#!/bin/bash

# ============================================
# Cloudflare 523 Error Fix Script
# "Origin is unreachable" - Expert Solution
# ============================================

# Don't exit on error - we want to continue diagnostics
set +e

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../_lib/paths.sh"

PROJECT_DIR="/var/www/staffsynth"
DOMAIN="staffsynth.com"
PORT=3000

echo "=========================================="
echo "Cloudflare 523 Error - Expert Fix"
echo "=========================================="
echo ""

# Check if running as root for some operations
NEEDS_ROOT=false
if [ "$EUID" -ne 0 ]; then
    echo "⚠️  Some checks require root. Running what we can..."
    NEEDS_ROOT=true
fi

cd "$PROJECT_DIR" || { echo "❌ Cannot access $PROJECT_DIR"; exit 1; }

# Step 1: Check if app is running
echo "Step 1: Checking if application is running..."
echo "----------------------------------------"
if command -v pm2 &> /dev/null; then
    if pm2 list | grep -q "staffsynth.*online"; then
        echo "✓ PM2 process 'staffsynth' is running"
        PM2_STATUS=$(pm2 jlist | grep -A 10 '"name":"staffsynth"' | grep '"pm2_env":{"status"' | cut -d'"' -f4)
        echo "  Status: $PM2_STATUS"
    else
        echo "❌ PM2 process 'staffsynth' is NOT running"
        APP_NOT_RUNNING=true
    fi
else
    echo "⚠️  PM2 not found"
    APP_NOT_RUNNING=true
fi
echo ""

# Step 2: Check if port is listening
echo "Step 2: Checking if port $PORT is listening..."
echo "----------------------------------------"
if command -v netstat &> /dev/null; then
    if netstat -tuln 2>/dev/null | grep -q ":${PORT} "; then
        echo "✓ Port $PORT is listening"
        LISTENING_PID=$(netstat -tulpn 2>/dev/null | grep ":${PORT} " | awk '{print $7}' | cut -d'/' -f1)
        echo "  Process ID: $LISTENING_PID"
    else
        echo "❌ Port $PORT is NOT listening"
        PORT_NOT_LISTENING=true
    fi
elif command -v ss &> /dev/null; then
    if ss -tuln 2>/dev/null | grep -q ":${PORT} "; then
        echo "✓ Port $PORT is listening"
    else
        echo "❌ Port $PORT is NOT listening"
        PORT_NOT_LISTENING=true
    fi
else
    echo "⚠️  Cannot check port (netstat/ss not available)"
fi
echo ""

# Step 3: Test local connection
echo "Step 3: Testing local HTTP connection..."
echo "----------------------------------------"
if curl -m 5 -H "Host: ${DOMAIN}" http://localhost:${PORT} > /tmp/test-523.html 2>&1; then
    if grep -q "<!DOCTYPE html>" /tmp/test-523.html 2>/dev/null || grep -q "<html" /tmp/test-523.html 2>/dev/null; then
        echo "✓ Local HTTP connection successful"
        echo "✓ Application is responding"
        LOCAL_WORKS=true
    else
        echo "⚠️  Connection works but response may be invalid"
        cat /tmp/test-523.html | head -10
    fi
else
    echo "❌ Local HTTP connection failed"
    LOCAL_WORKS=false
    cat /tmp/test-523.html 2>/dev/null | head -10
fi
rm -f /tmp/test-523.html
echo ""

# Step 4: Check firewall (requires root)
echo "Step 4: Checking firewall configuration..."
echo "----------------------------------------"
if [ "$EUID" -eq 0 ]; then
    if firewall-cmd --zone=cloudflare-node --list-all 2>/dev/null | grep -q "ports:.*${PORT}/tcp"; then
        echo "✓ Firewall zone 'cloudflare-node' exists"
        echo "✓ Port $PORT is open to Cloudflare"
    else
        echo "❌ Firewall not configured for Cloudflare"
        echo "  Running firewall setup..."
        if [ -f "$SETUP_CLOUDFLARE_FIREWALL" ]; then
            bash "$SETUP_CLOUDFLARE_FIREWALL"
        else
            echo "  ⚠️  setup-cloudflare-firewall.sh not found"
            echo "  Please run: sudo bash $SETUP_CLOUDFLARE_FIREWALL"
        fi
    fi
    
    # Check if port is open in public zone (should NOT be)
    if firewall-cmd --zone=public --list-ports 2>/dev/null | grep -q "${PORT}/tcp"; then
        echo "⚠️  Port $PORT is also open in public zone (security risk)"
        echo "  Removing from public zone..."
        firewall-cmd --permanent --zone=public --remove-port=${PORT}/tcp 2>/dev/null || true
        firewall-cmd --reload
        echo "  ✓ Removed from public zone"
    fi
else
    echo "⚠️  Cannot check firewall (requires root)"
    echo "  Run with sudo to check firewall"
fi
echo ""

# Step 5: Check server IP and DNS
echo "Step 5: Checking server IP and DNS..."
echo "----------------------------------------"
SERVER_IP=$(curl -4 -s ifconfig.me 2>/dev/null || curl -4 -s ipinfo.io/ip 2>/dev/null || hostname -I | awk '{print $1}')
if [ -n "$SERVER_IP" ]; then
    echo "✓ Server public IP: $SERVER_IP"
    echo ""
    echo "⚠️  IMPORTANT: Verify DNS settings in Cloudflare:"
    echo "  1. Go to Cloudflare Dashboard → DNS"
    echo "  2. Check A record for ${DOMAIN}"
    echo "  3. Should point to: $SERVER_IP"
    echo "  4. Should be 'Proxied' (orange cloud)"
else
    echo "⚠️  Could not determine server IP"
fi
echo ""

# Step 6: Check .env configuration
echo "Step 6: Checking .env configuration..."
echo "----------------------------------------"
if [ -f ".env" ]; then
    echo "✓ .env file exists"
    if grep -q "NODE_ENV=production" .env; then
        echo "✓ NODE_ENV=production"
    else
        echo "⚠️  NODE_ENV not set to production"
    fi
    if grep -q "MONGODB_URI.*staffsynth" .env; then
        echo "✓ MONGODB_URI includes /staffsynth database"
    else
        echo "⚠️  MONGODB_URI may not include /staffsynth"
    fi
    if grep -q "MONGODB_URI.*s7ILlZlEpfmJLgSl" .env; then
        echo "✓ Database password is correct"
    else
        echo "⚠️  Database password may be incorrect"
    fi
else
    echo "❌ .env file not found - this will cause app to crash!"
    echo "  Creating .env template..."
    cat > .env << 'ENVEOF'
NODE_ENV=production
PORT=3000
SESSION_SECRET=CHANGE_ME_TO_RANDOM_STRING
MONGODB_URI=mongodb://adnandawoodkhan_db_user:s7ILlZlEpfmJLgSl@ac-0gqb4jv-shard-00-00.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-01.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-02.du8w5uq.mongodb.net:27017/staffsynth?replicaSet=atlas-2n03g4-shard-0&authSource=admin&tls=true&retryWrites=true&w=majority
SMTP_HOST=smtp.hostinger.com
SMTP_PORT=465
SMTP_USER=info@staffsynth.com
SMTP_PASSWORD=Sailontheboat?4345@
SMTP_FROM=noreply@staffsynth.com
BASE_URL=https://staffsynth.com
APP_URL=https://staffsynth.com
ENVEOF
    chmod 600 .env
    echo "  ✓ Created .env template - PLEASE EDIT WITH CORRECT VALUES!"
fi
echo ""

# Step 7: Check application logs
echo "Step 7: Checking application logs..."
echo "----------------------------------------"
if [ -f "logs/pm2-error.log" ]; then
    ERROR_COUNT=$(tail -50 logs/pm2-error.log | grep -i "error\|exception\|failed\|crash" | wc -l)
    if [ "$ERROR_COUNT" -gt 0 ]; then
        echo "⚠️  Found $ERROR_COUNT potential errors in recent logs"
        echo "  Recent errors:"
        tail -20 logs/pm2-error.log | grep -i "error\|exception\|failed" | tail -5
    else
        echo "✓ No recent errors in error log"
    fi
else
    echo "⚠️  Error log file not found"
fi

if [ -f "logs/pm2-out.log" ]; then
    if grep -q "MongoDB connected successfully" logs/pm2-out.log; then
        echo "✓ MongoDB connection successful (from logs)"
    else
        echo "⚠️  MongoDB connection status unknown"
    fi
else
    echo "⚠️  Output log file not found"
fi
echo ""

# Step 8: Fix issues
echo "Step 8: Attempting to fix issues..."
echo "----------------------------------------"

FIXED=false

# Fix 1: Start app if not running
if [ "$APP_NOT_RUNNING" = true ] || [ "$PORT_NOT_LISTENING" = true ]; then
    echo "  Fixing: Starting application..."
    
    # Ensure we're in project directory
    cd "$PROJECT_DIR"
    
    # Check if build exists
    if [ ! -f "dist/index.js" ]; then
        echo "  ⚠️  dist/index.js not found. Building..."
        npm run build
    fi
    
    # Stop existing process
    pm2 delete staffsynth 2>/dev/null || true
    
    # Start with ecosystem config if available
    if [ -f "ecosystem.config.cjs" ]; then
        cd "$PROJECT_DIR"
        pm2 start ecosystem.config.cjs
        echo "  ✓ Started with ecosystem.config.cjs"
    else
        # Fallback: direct start
        ABSOLUTE_DIR=$(cd "$PROJECT_DIR" && pwd)
        pm2 start "$ABSOLUTE_DIR/dist/index.js" \
            --name "staffsynth" \
            --cwd "$ABSOLUTE_DIR" \
            --env production \
            --error "$ABSOLUTE_DIR/logs/pm2-error.log" \
            --output "$ABSOLUTE_DIR/logs/pm2-out.log"
        echo "  ✓ Started directly"
    fi
    
    pm2 save
    echo "  ✓ Waiting for app to start..."
    sleep 5
    FIXED=true
fi

# Fix 2: Setup firewall if needed (only if local doesn't work)
if [ "$EUID" -eq 0 ]; then
    if [ ! "$LOCAL_WORKS" = true ] || ! firewall-cmd --zone=cloudflare-node --list-all 2>/dev/null | grep -q "${PORT}/tcp"; then
        if [ -f "$SETUP_CLOUDFLARE_FIREWALL" ]; then
            echo "  Fixing: Setting up firewall..."
            bash "$SETUP_CLOUDFLARE_FIREWALL"
            FIXED=true
        fi
    fi
fi

if [ "$FIXED" = true ]; then
    echo "  ✓ Fixes applied"
else
    echo "  ✓ No fixes needed"
fi
echo ""

# Step 9: Final verification
echo "Step 9: Final verification..."
echo "----------------------------------------"
sleep 3

# Check PM2 status
if pm2 list | grep -q "staffsynth.*online"; then
    echo "✓ PM2 process is running"
else
    echo "❌ PM2 process still not running"
    echo "  Check logs: pm2 logs staffsynth"
fi

# Test local connection again
if curl -m 5 -H "Host: ${DOMAIN}" http://localhost:${PORT} > /dev/null 2>&1; then
    echo "✓ Local connection successful"
    echo ""
    echo "=========================================="
    echo "✓ Application is now running!"
    echo "=========================================="
    echo ""
    echo "Next steps:"
    echo "1. Wait 1-2 minutes for Cloudflare to detect the server"
    echo "2. Test: https://${DOMAIN}"
    echo "3. If still 523, check Cloudflare DNS:"
    echo "   - A record should point to: $SERVER_IP"
    echo "   - Should be 'Proxied' (orange cloud)"
    echo ""
else
    echo "❌ Local connection still failing"
    echo ""
    echo "Troubleshooting:"
    echo "1. Check logs: pm2 logs staffsynth"
    echo "2. Check if port is in use: netstat -tulpn | grep :${PORT}"
    echo "3. Verify .env file exists and is configured"
    echo "4. Check MongoDB connection"
    echo ""
fi

echo "Useful commands:"
echo "  pm2 logs staffsynth --lines 50"
echo "  pm2 status"
echo "  pm2 restart staffsynth"
echo ""

