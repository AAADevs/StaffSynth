#!/bin/bash

# Nginx and SSL Setup Script for Hostinger
# This script sets up Nginx as reverse proxy and configures SSL
# Run: bash setup-nginx-ssl.sh

set -e

echo "========================================="
echo "Nginx & SSL Setup for StaffSynth"
echo "========================================="
echo ""

# Check if running as root
if [ "$EUID" -ne 0 ]; then 
    echo "⚠️  This script needs to be run as root (use sudo)"
    exit 1
fi

# Get domain name
echo "Enter your domain name (e.g., staffsynth.com):"
read DOMAIN

if [ -z "$DOMAIN" ]; then
    echo "❌ Domain name is required"
    exit 1
fi

echo ""
echo "Setting up for domain: $DOMAIN"
echo ""

# 1. Install Nginx
echo "1. Installing Nginx..."
if command -v nginx &> /dev/null; then
    echo "   ✓ Nginx is already installed"
else
    if command -v yum &> /dev/null; then
        yum install -y nginx
    elif command -v apt-get &> /dev/null; then
        apt-get update
        apt-get install -y nginx
    else
        echo "   ❌ Could not determine package manager"
        exit 1
    fi
    echo "   ✓ Nginx installed"
fi
echo ""

# 2. Create Nginx configuration
echo "2. Creating Nginx configuration..."
NGINX_CONF="/etc/nginx/conf.d/staffsynth.conf"

cat > "$NGINX_CONF" << NGINXEOF
server {
    listen 80;
    server_name $DOMAIN www.$DOMAIN;

    # Logging
    access_log /var/log/nginx/staffsynth-access.log;
    error_log /var/log/nginx/staffsynth-error.log;

    # Increase body size limit for file uploads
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

    # Health check endpoint
    location /health {
        access_log off;
        return 200 "healthy\n";
        add_header Content-Type text/plain;
    }
}
NGINXEOF

echo "   ✓ Nginx configuration created at $NGINX_CONF"
echo ""

# 3. Test Nginx configuration
echo "3. Testing Nginx configuration..."
if nginx -t; then
    echo "   ✓ Nginx configuration is valid"
else
    echo "   ❌ Nginx configuration has errors"
    exit 1
fi
echo ""

# 4. Start and enable Nginx
echo "4. Starting Nginx..."
systemctl start nginx
systemctl enable nginx
echo "   ✓ Nginx started and enabled"
echo ""

# 5. Configure firewall
echo "5. Configuring firewall..."
if command -v firewall-cmd &> /dev/null; then
    firewall-cmd --permanent --add-service=http
    firewall-cmd --permanent --add-service=https
    firewall-cmd --reload
    echo "   ✓ Firewall configured (firewalld)"
elif command -v ufw &> /dev/null; then
    ufw allow 'Nginx Full'
    echo "   ✓ Firewall configured (ufw)"
else
    echo "   ⚠️  Could not configure firewall automatically"
    echo "   Please manually allow ports 80 and 443"
fi
echo ""

# 6. Install Certbot for SSL
echo "6. Installing Certbot for SSL..."
if command -v certbot &> /dev/null; then
    echo "   ✓ Certbot is already installed"
else
    if command -v yum &> /dev/null; then
        yum install -y certbot python3-certbot-nginx
    elif command -v apt-get &> /dev/null; then
        apt-get install -y certbot python3-certbot-nginx
    fi
    echo "   ✓ Certbot installed"
fi
echo ""

# 7. Get SSL certificate
echo "7. Obtaining SSL certificate..."
echo "   This will prompt you for email and agreement to terms"
echo "   Make sure your domain DNS is pointing to this server!"
echo ""
read -p "Press Enter to continue with SSL setup, or Ctrl+C to skip..."

certbot --nginx -d $DOMAIN -d www.$DOMAIN --non-interactive --agree-tos --email admin@$DOMAIN --redirect

if [ $? -eq 0 ]; then
    echo "   ✓ SSL certificate obtained and configured"
else
    echo "   ⚠️  SSL certificate setup failed"
    echo "   You can run manually: certbot --nginx -d $DOMAIN -d www.$DOMAIN"
fi
echo ""

# 8. Test SSL renewal
echo "8. Testing SSL certificate renewal..."
certbot renew --dry-run
if [ $? -eq 0 ]; then
    echo "   ✓ SSL renewal test successful"
else
    echo "   ⚠️  SSL renewal test failed"
fi
echo ""

# 9. Reload Nginx
echo "9. Reloading Nginx..."
systemctl reload nginx
echo "   ✓ Nginx reloaded"
echo ""

# 10. Update .env with domain
echo "10. Updating .env with domain..."
cd /var/www/staffsynth
if [ -f ".env" ]; then
    sed -i "s|^BASE_URL=.*|BASE_URL=https://$DOMAIN|" .env
    sed -i "s|^APP_URL=.*|APP_URL=https://$DOMAIN|" .env
    echo "   ✓ .env updated with domain"
else
    echo "   ⚠️  .env file not found"
fi
echo ""

echo "========================================="
echo "Nginx & SSL Setup Complete!"
echo "========================================="
echo ""
echo "Your application is now accessible at:"
echo "  🌐 http://$DOMAIN"
echo "  🔒 https://$DOMAIN"
echo ""
echo "Next steps:"
echo "1. Update your DNS records to point to this server"
echo "2. Test the application: https://$DOMAIN"
echo "3. Restart PM2 to pick up new BASE_URL:"
echo "   cd /var/www/staffsynth && pm2 restart staffsynth --update-env"
echo ""
echo "Useful commands:"
echo "  sudo systemctl status nginx    - Check Nginx status"
echo "  sudo nginx -t                  - Test Nginx config"
echo "  sudo certbot renew             - Renew SSL certificate"
echo "  sudo certbot certificates      - List SSL certificates"
echo ""

