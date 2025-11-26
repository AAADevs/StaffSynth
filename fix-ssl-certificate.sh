#!/bin/bash

# Fix SSL Certificate for staffsynth.com
# This script removes the incorrect certificate and gets a new one for the correct domain

set -e

echo "========================================="
echo "Fixing SSL Certificate for staffsynth.com"
echo "========================================="
echo ""

# Check if running as root
if [ "$EUID" -ne 0 ]; then 
    echo "⚠️  This script needs to be run as root (use sudo)"
    exit 1
fi

DOMAIN="staffsynth.com"

echo "Domain: $DOMAIN"
echo ""

# 1. Check current certificates
echo "1. Checking current SSL certificates..."
certbot certificates
echo ""

# 2. Delete incorrect certificate (if exists)
echo "2. Removing incorrect certificate..."
if certbot delete --cert-name autoconfig.srv1149124.hstgr.cloud --non-interactive 2>/dev/null; then
    echo "   ✓ Removed incorrect certificate"
else
    echo "   ℹ️  No incorrect certificate found (or already removed)"
fi
echo ""

# 3. Check Nginx configuration
echo "3. Checking Nginx configuration..."
NGINX_CONF="/etc/nginx/conf.d/staffsynth.conf"
if [ ! -f "$NGINX_CONF" ]; then
    echo "   Creating Nginx configuration..."
    cat > "$NGINX_CONF" << NGINXEOF
server {
    listen 80;
    server_name $DOMAIN www.$DOMAIN;

    # Logging
    access_log /var/log/nginx/staffsynth-access.log;
    error_log /var/log/nginx/staffsynth-error.log;

    # Increase body size limit
    client_max_body_size 50M;

    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_cache_bypass \$http_upgrade;
        
        # Timeouts
        proxy_connect_timeout 60s;
        proxy_send_timeout 60s;
        proxy_read_timeout 60s;
    }

    # Health check
    location /health {
        access_log off;
        return 200 "healthy\n";
        add_header Content-Type text/plain;
    }
}
NGINXEOF
    echo "   ✓ Nginx configuration created"
else
    echo "   ✓ Nginx configuration exists"
    # Update server_name if needed
    if ! grep -q "server_name $DOMAIN" "$NGINX_CONF"; then
        sed -i "s/server_name.*/server_name $DOMAIN www.$DOMAIN;/" "$NGINX_CONF"
        echo "   ✓ Updated server_name in Nginx config"
    fi
fi
echo ""

# 4. Test Nginx configuration
echo "4. Testing Nginx configuration..."
if nginx -t; then
    echo "   ✓ Nginx configuration is valid"
    systemctl reload nginx
    echo "   ✓ Nginx reloaded"
else
    echo "   ❌ Nginx configuration has errors"
    exit 1
fi
echo ""

# 5. Ensure DNS is pointing to this server
echo "5. DNS Check..."
echo "   ⚠️  IMPORTANT: Make sure $DOMAIN DNS A record points to this server IP"
echo "   Current server IP: $(curl -s ifconfig.me 2>/dev/null || echo 'Unable to detect')"
echo ""
read -p "Press Enter to continue with SSL certificate setup, or Ctrl+C to check DNS first..."

# 6. Get SSL certificate for correct domain
echo "6. Obtaining SSL certificate for $DOMAIN..."
echo "   This will use Let's Encrypt to get a certificate"
echo ""

# Try to get certificate
if certbot --nginx -d $DOMAIN -d www.$DOMAIN --non-interactive --agree-tos --email admin@$DOMAIN --redirect 2>&1; then
    echo "   ✓ SSL certificate obtained and configured"
else
    echo "   ⚠️  Automatic SSL setup failed"
    echo ""
    echo "   Try running manually:"
    echo "   certbot --nginx -d $DOMAIN -d www.$DOMAIN"
    echo ""
    echo "   Or if DNS is not ready, you can skip SSL for now and run later:"
    echo "   certbot --nginx -d $DOMAIN -d www.$DOMAIN"
    exit 1
fi
echo ""

# 7. Verify certificate
echo "7. Verifying SSL certificate..."
if certbot certificates | grep -q "$DOMAIN"; then
    echo "   ✓ Certificate for $DOMAIN is installed"
else
    echo "   ⚠️  Certificate verification failed"
fi
echo ""

# 8. Test SSL renewal
echo "8. Testing SSL certificate renewal..."
if certbot renew --dry-run; then
    echo "   ✓ SSL renewal test successful"
else
    echo "   ⚠️  SSL renewal test failed (non-critical)"
fi
echo ""

# 9. Reload Nginx
echo "9. Reloading Nginx..."
systemctl reload nginx
echo "   ✓ Nginx reloaded with new certificate"
echo ""

# 10. Update .env
echo "10. Updating .env with correct domain..."
cd /var/www/staffsynth
if [ -f ".env" ]; then
    sed -i "s|^BASE_URL=.*|BASE_URL=https://$DOMAIN|" .env
    sed -i "s|^APP_URL=.*|APP_URL=https://$DOMAIN|" .env
    echo "   ✓ .env updated"
else
    echo "   ⚠️  .env file not found"
fi
echo ""

echo "========================================="
echo "SSL Certificate Fix Complete!"
echo "========================================="
echo ""
echo "Your application should now be accessible at:"
echo "  🔒 https://$DOMAIN"
echo ""
echo "Next steps:"
echo "1. Restart PM2 to pick up new BASE_URL:"
echo "   cd /var/www/staffsynth && pm2 restart staffsynth --update-env"
echo ""
echo "2. Test the application:"
echo "   curl -I https://$DOMAIN"
echo ""
echo "3. If you still see certificate errors:"
echo "   - Check DNS: dig $DOMAIN"
echo "   - Verify certificate: certbot certificates"
echo "   - Check Nginx config: nginx -t"
echo ""

