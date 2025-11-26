#!/bin/bash

# Stop Apache and Start Nginx

set -e

echo "========================================="
echo "Stopping Apache and Starting Nginx"
echo "========================================="
echo ""

# Check if running as root
if [ "$EUID" -ne 0 ]; then 
    echo "⚠️  This script needs to be run as root (use sudo)"
    exit 1
fi

# 1. Check what's using ports 80 and 443
echo "1. Checking what's using ports 80 and 443..."
echo "----------------------------------------"
if netstat -tuln | grep -q ":80 "; then
    echo "   Port 80 is in use by:"
    netstat -tulnp | grep ":80 " | head -3
fi
if netstat -tuln | grep -q ":443 "; then
    echo "   Port 443 is in use by:"
    netstat -tulnp | grep ":443 " | head -3
fi
echo ""

# 2. Stop Apache
echo "2. Stopping Apache (httpd)..."
echo "----------------------------------------"
if systemctl is-active --quiet httpd; then
    echo "   Apache is running, stopping it..."
    systemctl stop httpd
    systemctl disable httpd
    echo "   ✓ Apache stopped and disabled"
else
    echo "   ✓ Apache is not running"
fi
echo ""

# 3. Verify ports are free
echo "3. Verifying ports 80 and 443 are free..."
echo "----------------------------------------"
sleep 2
if netstat -tuln | grep -q ":80 "; then
    echo "   ⚠️  Port 80 is still in use!"
    netstat -tulnp | grep ":80 "
    echo "   Trying to find and kill the process..."
    PID=$(netstat -tulnp | grep ":80 " | awk '{print $7}' | cut -d'/' -f1 | head -1)
    if [ ! -z "$PID" ]; then
        echo "   Killing process $PID..."
        kill -9 $PID 2>/dev/null || true
        sleep 1
    fi
else
    echo "   ✓ Port 80 is free"
fi

if netstat -tuln | grep -q ":443 "; then
    echo "   ⚠️  Port 443 is still in use!"
    netstat -tulnp | grep ":443 "
    echo "   Trying to find and kill the process..."
    PID=$(netstat -tulnp | grep ":443 " | awk '{print $7}' | cut -d'/' -f1 | head -1)
    if [ ! -z "$PID" ]; then
        echo "   Killing process $PID..."
        kill -9 $PID 2>/dev/null || true
        sleep 1
    fi
else
    echo "   ✓ Port 443 is free"
fi
echo ""

# 4. Create Nginx cache directory if missing
echo "4. Creating Nginx cache directory..."
echo "----------------------------------------"
mkdir -p /var/cache/nginx
if [ -d "/var/cache/nginx" ]; then
    chown -R nginx:nginx /var/cache/nginx 2>/dev/null || chown -R www-data:www-data /var/cache/nginx 2>/dev/null || true
    echo "   ✓ Cache directory created"
else
    echo "   ⚠️  Could not create cache directory"
fi
echo ""

# 5. Test Nginx configuration
echo "5. Testing Nginx configuration..."
echo "----------------------------------------"
if nginx -t; then
    echo "   ✓ Nginx configuration is valid"
else
    echo "   ❌ Nginx configuration has errors"
    exit 1
fi
echo ""

# 6. Start Nginx
echo "6. Starting Nginx..."
echo "----------------------------------------"
systemctl start nginx
systemctl enable nginx
sleep 2

if systemctl is-active --quiet nginx; then
    echo "   ✓ Nginx started successfully"
else
    echo "   ❌ Nginx failed to start"
    echo "   Checking error logs..."
    journalctl -u nginx.service -n 10 --no-pager
    exit 1
fi
echo ""

# 7. Verify Nginx is listening
echo "7. Verifying Nginx is listening on ports 80 and 443..."
echo "----------------------------------------"
sleep 1
if netstat -tuln | grep -q ":80 "; then
    echo "   ✓ Port 80 is listening"
    netstat -tulnp | grep ":80 " | head -1
else
    echo "   ⚠️  Port 80 is not listening"
fi

if netstat -tuln | grep -q ":443 "; then
    echo "   ✓ Port 443 is listening"
    netstat -tulnp | grep ":443 " | head -1
else
    echo "   ⚠️  Port 443 is not listening"
fi
echo ""

# 8. Check Nginx status
echo "8. Nginx service status:"
echo "----------------------------------------"
systemctl status nginx --no-pager -l | head -10
echo ""

echo "========================================="
echo "Setup Complete!"
echo "========================================="
echo ""
echo "Nginx should now be running and serving:"
echo "  🌐 http://staffsynth.com"
echo "  🔒 https://staffsynth.com"
echo ""
echo "To prevent Apache from starting on boot:"
echo "  sudo systemctl disable httpd"
echo ""
echo "To check Nginx logs:"
echo "  sudo tail -f /var/log/nginx/staffsynth-access.log"
echo "  sudo tail -f /var/log/nginx/staffsynth-error.log"
echo ""

