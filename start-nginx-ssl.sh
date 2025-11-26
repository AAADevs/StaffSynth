#!/bin/bash

# Start Nginx and verify SSL configuration

set -e

echo "========================================="
echo "Starting Nginx and Verifying SSL"
echo "========================================="
echo ""

# Check if running as root
if [ "$EUID" -ne 0 ]; then 
    echo "⚠️  This script needs to be run as root (use sudo)"
    exit 1
fi

# 1. Check Nginx status
echo "1. Checking Nginx status..."
if systemctl is-active --quiet nginx; then
    echo "   ✓ Nginx is already running"
else
    echo "   Starting Nginx..."
    systemctl start nginx
    systemctl enable nginx
    echo "   ✓ Nginx started and enabled"
fi
echo ""

# 2. Test Nginx configuration
echo "2. Testing Nginx configuration..."
if nginx -t; then
    echo "   ✓ Nginx configuration is valid"
else
    echo "   ❌ Nginx configuration has errors"
    exit 1
fi
echo ""

# 3. Reload Nginx
echo "3. Reloading Nginx..."
systemctl reload nginx
echo "   ✓ Nginx reloaded"
echo ""

# 4. Check Nginx status
echo "4. Nginx service status:"
systemctl status nginx --no-pager -l | head -10
echo ""

# 5. Verify SSL certificate in Nginx config
echo "5. Checking SSL configuration in Nginx..."
NGINX_CONF="/etc/nginx/conf.d/staffsynth.conf"
if [ -f "$NGINX_CONF" ]; then
    if grep -q "ssl_certificate" "$NGINX_CONF"; then
        echo "   ✓ SSL certificate configured in Nginx"
        echo "   Certificate paths:"
        grep "ssl_certificate" "$NGINX_CONF" | head -2
    else
        echo "   ⚠️  SSL certificate not found in Nginx config"
        echo "   You may need to run: certbot --nginx -d staffsynth.com -d www.staffsynth.com"
    fi
else
    echo "   ⚠️  Nginx config file not found at $NGINX_CONF"
fi
echo ""

# 6. Check if ports are listening
echo "6. Checking if Nginx is listening on ports 80 and 443..."
if netstat -tuln | grep -q ":80 "; then
    echo "   ✓ Port 80 (HTTP) is listening"
else
    echo "   ⚠️  Port 80 is not listening"
fi

if netstat -tuln | grep -q ":443 "; then
    echo "   ✓ Port 443 (HTTPS) is listening"
else
    echo "   ⚠️  Port 443 is not listening"
fi
echo ""

# 7. Test HTTP and HTTPS
echo "7. Testing HTTP and HTTPS endpoints..."
HTTP_CODE=$(curl -s -o /dev/null -w "%{http_code}" http://localhost || echo "000")
HTTPS_CODE=$(curl -s -o /dev/null -w "%{http_code}" -k https://localhost 2>/dev/null || echo "000")

if [ "$HTTP_CODE" = "200" ] || [ "$HTTP_CODE" = "301" ] || [ "$HTTP_CODE" = "302" ]; then
    echo "   ✓ HTTP is responding (code: $HTTP_CODE)"
else
    echo "   ⚠️  HTTP not responding (code: $HTTP_CODE)"
fi

if [ "$HTTPS_CODE" = "200" ] || [ "$HTTPS_CODE" = "301" ] || [ "$HTTPS_CODE" = "302" ]; then
    echo "   ✓ HTTPS is responding (code: $HTTPS_CODE)"
else
    echo "   ⚠️  HTTPS not responding (code: $HTTPS_CODE)"
fi
echo ""

echo "========================================="
echo "Nginx Status Check Complete!"
echo "========================================="
echo ""
echo "If SSL is not configured in Nginx, run:"
echo "  sudo certbot --nginx -d staffsynth.com -d www.staffsynth.com"
echo ""
echo "To check Nginx logs:"
echo "  sudo tail -f /var/log/nginx/staffsynth-error.log"
echo "  sudo tail -f /var/log/nginx/staffsynth-access.log"
echo ""

