#!/bin/bash

# Fix 502 Bad Gateway - Check if Node.js app is running

set -e

echo "========================================="
echo "Fixing 502 Bad Gateway Error"
echo "========================================="
echo ""

# Check if running as root
if [ "$EUID" -ne 0 ]; then 
    echo "⚠️  Some commands need root, but continuing..."
fi

# 1. Check if PM2 is running
echo "1. Checking PM2 status..."
echo "----------------------------------------"
if command -v pm2 &> /dev/null; then
    pm2 list
    echo ""
    
    # Check if staffsynth app is running
    if pm2 list | grep -q "staffsynth.*online"; then
        echo "   ✓ StaffSynth app is running in PM2"
    else
        echo "   ❌ StaffSynth app is NOT running in PM2"
        echo "   Attempting to start..."
        cd /var/www/staffsynth
        cd /var/www/staffsynth && pm2 start ecosystem.config.cjs || (cd /var/www/staffsynth && pm2 start dist/index.js --name staffsynth --cwd /var/www/staffsynth)
        sleep 3
        pm2 list
    fi
else
    echo "   ⚠️  PM2 is not installed"
fi
echo ""

# 2. Check if port 3000 is listening
echo "2. Checking if port 3000 is listening..."
echo "----------------------------------------"
if netstat -tuln | grep -q ":3000 "; then
    echo "   ✓ Port 3000 is listening"
    netstat -tulnp | grep ":3000 "
else
    echo "   ❌ Port 3000 is NOT listening"
    echo "   The Node.js app is not running or not listening on port 3000"
fi
echo ""

# 3. Test if app responds locally
echo "3. Testing if app responds on localhost:3000..."
echo "----------------------------------------"
HTTP_CODE=$(curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/health 2>/dev/null || echo "000")
if [ "$HTTP_CODE" = "200" ] || [ "$HTTP_CODE" = "404" ] || [ "$HTTP_CODE" = "401" ]; then
    echo "   ✓ App is responding (HTTP code: $HTTP_CODE)"
else
    echo "   ❌ App is NOT responding (HTTP code: $HTTP_CODE)"
    echo "   Trying to check what's on port 3000..."
    curl -v http://localhost:3000 2>&1 | head -10 || echo "   Connection refused"
fi
echo ""

# 4. Check Nginx error logs
echo "4. Recent Nginx error logs..."
echo "----------------------------------------"
if [ -f "/var/log/nginx/staffsynth-error.log" ]; then
    echo "   Last 10 lines:"
    tail -10 /var/log/nginx/staffsynth-error.log
else
    echo "   Checking general Nginx error log..."
    tail -10 /var/log/nginx/error.log 2>/dev/null || echo "   No error log found"
fi
echo ""

# 5. Check PM2 logs
echo "5. Recent PM2 logs for staffsynth..."
echo "----------------------------------------"
if command -v pm2 &> /dev/null; then
    pm2 logs staffsynth --lines 20 --nostream 2>/dev/null || echo "   Could not get PM2 logs"
fi
echo ""

# 6. Check if .env file exists and has correct PORT
echo "6. Checking application configuration..."
echo "----------------------------------------"
cd /var/www/staffsynth
if [ -f ".env" ]; then
    echo "   ✓ .env file exists"
    if grep -q "PORT=3000" .env; then
        echo "   ✓ PORT is set to 3000"
    else
        PORT=$(grep "^PORT=" .env | cut -d'=' -f2 || echo "not found")
        echo "   ⚠️  PORT in .env is: $PORT"
    fi
else
    echo "   ⚠️  .env file not found"
fi
echo ""

# 7. Check Nginx proxy configuration
echo "7. Checking Nginx proxy configuration..."
echo "----------------------------------------"
if [ -f "/etc/nginx/conf.d/staffsynth.conf" ]; then
    if grep -q "proxy_pass http://localhost:3000" /etc/nginx/conf.d/staffsynth.conf; then
        echo "   ✓ Nginx is configured to proxy to localhost:3000"
    else
        echo "   ⚠️  Nginx proxy_pass might be misconfigured"
        grep "proxy_pass" /etc/nginx/conf.d/staffsynth.conf || echo "   No proxy_pass found"
    fi
else
    echo "   ❌ Nginx config file not found"
fi
echo ""

# 8. Try to restart the app
echo "8. Attempting to restart the application..."
echo "----------------------------------------"
cd /var/www/staffsynth
if command -v pm2 &> /dev/null; then
    echo "   Restarting PM2 app..."
    pm2 restart staffsynth --update-env
    sleep 3
    echo "   Waiting for app to start..."
    sleep 2
    
    # Check again
    if netstat -tuln | grep -q ":3000 "; then
        echo "   ✓ Port 3000 is now listening"
    else
        echo "   ❌ Port 3000 is still not listening"
        echo "   Check PM2 logs: pm2 logs staffsynth"
    fi
else
    echo "   ⚠️  PM2 not available, cannot restart"
fi
echo ""

# 9. Final status check
echo "9. Final status check..."
echo "----------------------------------------"
echo "Nginx status:"
systemctl is-active nginx && echo "   ✓ Nginx is running" || echo "   ❌ Nginx is not running"

echo ""
echo "Port 3000 status:"
if netstat -tuln | grep -q ":3000 "; then
    echo "   ✓ Port 3000 is listening"
else
    echo "   ❌ Port 3000 is NOT listening"
fi

echo ""
echo "PM2 status:"
if command -v pm2 &> /dev/null; then
    pm2 list | grep staffsynth || echo "   ⚠️  StaffSynth not found in PM2"
fi
echo ""

echo "========================================="
echo "Diagnostic Complete"
echo "========================================="
echo ""
echo "If port 3000 is still not listening, try:"
echo "1. Check PM2 logs: pm2 logs staffsynth"
echo "2. Check if app builds: cd /var/www/staffsynth && npm run build"
echo "3. Manually start: cd /var/www/staffsynth && pm2 start ecosystem.config.cjs"
echo "4. Check MongoDB connection in logs"
echo ""

