#!/bin/bash

# Diagnose Nginx startup issues

set -e

echo "========================================="
echo "Nginx Diagnostic Script"
echo "========================================="
echo ""

# Check if running as root
if [ "$EUID" -ne 0 ]; then 
    echo "⚠️  This script needs to be run as root (use sudo)"
    exit 1
fi

# 1. Check Nginx error logs
echo "1. Recent Nginx error logs:"
echo "----------------------------------------"
journalctl -u nginx.service -n 20 --no-pager || tail -20 /var/log/nginx/error.log 2>/dev/null || echo "No error logs found"
echo ""

# 2. Test Nginx configuration
echo "2. Testing Nginx configuration:"
echo "----------------------------------------"
nginx -t 2>&1 || true
echo ""

# 3. Check if port 80/443 are already in use
echo "3. Checking if ports 80 and 443 are in use:"
echo "----------------------------------------"
if netstat -tuln | grep -q ":80 "; then
    echo "   ⚠️  Port 80 is already in use:"
    netstat -tuln | grep ":80 "
fi
if netstat -tuln | grep -q ":443 "; then
    echo "   ⚠️  Port 443 is already in use:"
    netstat -tuln | grep ":443 "
fi
if ! netstat -tuln | grep -q ":80 " && ! netstat -tuln | grep -q ":443 "; then
    echo "   ✓ Ports 80 and 443 are available"
fi
echo ""

# 4. Check Nginx config files
echo "4. Checking Nginx configuration files:"
echo "----------------------------------------"
echo "Main config: /etc/nginx/nginx.conf"
if [ -f "/etc/nginx/nginx.conf" ]; then
    echo "   ✓ Main config exists"
    # Check for syntax issues
    if nginx -t -c /etc/nginx/nginx.conf 2>&1 | grep -q "syntax is ok"; then
        echo "   ✓ Main config syntax is OK"
    fi
else
    echo "   ❌ Main config missing!"
fi

echo ""
echo "Site config: /etc/nginx/conf.d/staffsynth.conf"
if [ -f "/etc/nginx/conf.d/staffsynth.conf" ]; then
    echo "   ✓ Site config exists"
    echo "   Contents:"
    cat /etc/nginx/conf.d/staffsynth.conf
else
    echo "   ⚠️  Site config not found"
fi
echo ""

# 5. Check for conflicting web servers
echo "5. Checking for other web servers:"
echo "----------------------------------------"
if systemctl is-active --quiet httpd; then
    echo "   ⚠️  Apache (httpd) is running - this may conflict with Nginx"
    systemctl status httpd --no-pager | head -5
fi
if systemctl is-active --quiet apache2; then
    echo "   ⚠️  Apache2 is running - this may conflict with Nginx"
    systemctl status apache2 --no-pager | head -5
fi
if ! systemctl is-active --quiet httpd && ! systemctl is-active --quiet apache2; then
    echo "   ✓ No conflicting web servers found"
fi
echo ""

# 6. Check Nginx process
echo "6. Checking for existing Nginx processes:"
echo "----------------------------------------"
if pgrep -x nginx > /dev/null; then
    echo "   ⚠️  Nginx processes found:"
    ps aux | grep nginx | grep -v grep
else
    echo "   ✓ No Nginx processes running"
fi
echo ""

# 7. Check SELinux (if applicable)
echo "7. Checking SELinux status:"
echo "----------------------------------------"
if command -v getenforce &> /dev/null; then
    SELINUX_STATUS=$(getenforce 2>/dev/null || echo "Unknown")
    echo "   SELinux: $SELINUX_STATUS"
    if [ "$SELINUX_STATUS" = "Enforcing" ]; then
        echo "   ⚠️  SELinux is enforcing - may need to allow Nginx"
    fi
else
    echo "   ✓ SELinux not installed"
fi
echo ""

# 8. Check file permissions
echo "8. Checking Nginx directory permissions:"
echo "----------------------------------------"
if [ -d "/var/log/nginx" ]; then
    ls -ld /var/log/nginx
else
    echo "   ⚠️  /var/log/nginx directory missing"
fi

if [ -d "/var/cache/nginx" ]; then
    ls -ld /var/cache/nginx
else
    echo "   ⚠️  /var/cache/nginx directory missing - creating..."
    mkdir -p /var/cache/nginx
    chown -R nginx:nginx /var/cache/nginx 2>/dev/null || chown -R www-data:www-data /var/cache/nginx 2>/dev/null || true
fi
echo ""

# 9. Try to start Nginx with verbose output
echo "9. Attempting to start Nginx with verbose output:"
echo "----------------------------------------"
systemctl start nginx 2>&1 || true
sleep 2
systemctl status nginx --no-pager -l | head -15 || true
echo ""

echo "========================================="
echo "Diagnostic Complete"
echo "========================================="
echo ""
echo "Common fixes:"
echo "1. If port 80/443 is in use, stop the conflicting service"
echo "2. If Apache is running, stop it: sudo systemctl stop httpd"
echo "3. Create missing directories:"
echo "   sudo mkdir -p /var/cache/nginx"
echo "   sudo chown -R nginx:nginx /var/cache/nginx"
echo "4. Fix SELinux if needed:"
echo "   sudo setsebool -P httpd_can_network_connect 1"
echo ""

