#!/bin/bash

# Complete fix and start script for StaffSynth on Hostinger
# This script does everything needed to get the app running

set -e

echo "========================================="
echo "StaffSynth Complete Setup & Start"
echo "========================================="
echo ""

cd /var/www/staffsynth

# 1. Check and set PORT
echo "1. Checking PORT configuration..."
PORT=3000
if [ -f ".env" ]; then
    ENV_PORT=$(grep "^PORT=" .env | cut -d'=' -f2 | tr -d ' ' || echo "")
    if [ ! -z "$ENV_PORT" ]; then
        PORT=$ENV_PORT
        echo "   ✓ Using PORT from .env: $PORT"
    else
        echo "   ⚠️  PORT not in .env, using default: $PORT"
        echo "PORT=$PORT" >> .env
    fi
else
    echo "   ⚠️  .env not found, creating with PORT=$PORT"
    # Create .env file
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
    if [ -f ".env" ]; then
        echo "PORT=$PORT" >> .env
    fi
fi
echo ""

# 2. Check if app is built
echo "2. Checking if application is built..."
if [ ! -f "dist/index.js" ]; then
    echo "   Building application..."
    npm run build
    if [ ! -f "dist/index.js" ]; then
        echo "   ❌ Build failed!"
        exit 1
    fi
    echo "   ✓ Build successful"
else
    echo "   ✓ Application is built"
fi
echo ""

# 3. Stop any existing PM2 processes
echo "3. Cleaning up existing PM2 processes..."
pm2 delete staffsynth 2>/dev/null || pm2 stop staffsynth 2>/dev/null || true
pm2 kill 2>/dev/null || true
sleep 2
echo "   ✓ Cleanup complete"
echo ""

# 4. Update ecosystem.config.cjs with correct PORT
echo "4. Updating PM2 configuration..."
if [ -f "ecosystem.config.cjs" ]; then
    # Update PORT in ecosystem.config.cjs
    sed -i "s/PORT: [0-9]*/PORT: $PORT/" ecosystem.config.cjs
    echo "   ✓ Updated ecosystem.config.cjs with PORT=$PORT"
else
    echo "   Creating ecosystem.config.cjs..."
    cat > ecosystem.config.cjs << EOF
const path = require('path');

module.exports = {
  apps: [{
    name: 'staffsynth',
    script: path.join(__dirname, 'dist', 'index.js'),
    cwd: __dirname,
    instances: 1,
    exec_mode: 'fork',
    env: {
      NODE_ENV: 'production',
      PORT: $PORT
    },
    error_file: path.join(__dirname, 'logs', 'pm2-error.log'),
    out_file: path.join(__dirname, 'logs', 'pm2-out.log'),
    log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
    merge_logs: true,
    autorestart: true,
    watch: false,
    max_memory_restart: '1G',
    node_args: '--max-old-space-size=1024'
  }]
};
EOF
    echo "   ✓ Created ecosystem.config.cjs"
fi
echo ""

# 5. Create logs directory
echo "5. Creating logs directory..."
mkdir -p logs
echo "   ✓ Logs directory ready"
echo ""

# 6. Check Nginx configuration
echo "6. Checking Nginx configuration..."
if [ -f "/etc/nginx/conf.d/staffsynth.conf" ]; then
    NGINX_PORT=$(grep "proxy_pass" /etc/nginx/conf.d/staffsynth.conf | grep -o "localhost:[0-9]*" | cut -d':' -f2 || echo "")
    if [ ! -z "$NGINX_PORT" ] && [ "$NGINX_PORT" != "$PORT" ]; then
        echo "   ⚠️  Nginx is configured for port $NGINX_PORT but app uses $PORT"
        echo "   Updating Nginx configuration..."
        sed -i "s|proxy_pass http://localhost:[0-9]*|proxy_pass http://localhost:$PORT|" /etc/nginx/conf.d/staffsynth.conf
        nginx -t && systemctl reload nginx
        echo "   ✓ Nginx updated and reloaded"
    else
        echo "   ✓ Nginx is correctly configured for port $PORT"
    fi
else
    echo "   ⚠️  Nginx config not found, but continuing..."
fi
echo ""

# 7. Start PM2 app
echo "7. Starting PM2 application..."
pm2 start ecosystem.config.cjs
sleep 3
echo ""

# 8. Save PM2
echo "8. Saving PM2 process list..."
pm2 save
echo "   ✓ PM2 saved"
echo ""

# 9. Check status
echo "9. Checking application status..."
echo "----------------------------------------"
pm2 list
echo ""

# 10. Check if port is listening
echo "10. Checking if port $PORT is listening..."
sleep 2
if netstat -tuln | grep -q ":$PORT "; then
    echo "   ✓ Port $PORT is listening!"
    netstat -tulnp | grep ":$PORT " | head -1
else
    echo "   ❌ Port $PORT is NOT listening"
    echo "   Checking PM2 logs for errors..."
    pm2 logs staffsynth --lines 20 --nostream 2>&1 | tail -20
fi
echo ""

# 11. Test local connection
echo "11. Testing local connection..."
HTTP_CODE=$(curl -s -o /dev/null -w "%{http_code}" http://localhost:$PORT/health 2>/dev/null || echo "000")
if [ "$HTTP_CODE" = "200" ] || [ "$HTTP_CODE" = "404" ] || [ "$HTTP_CODE" = "401" ]; then
    echo "   ✓ Application is responding (HTTP $HTTP_CODE)"
else
    echo "   ⚠️  Application not responding (HTTP $HTTP_CODE)"
    echo "   Recent logs:"
    pm2 logs staffsynth --lines 10 --nostream 2>&1 | tail -10
fi
echo ""

# 12. Check Nginx status
echo "12. Checking Nginx status..."
if systemctl is-active --quiet nginx; then
    echo "   ✓ Nginx is running"
else
    echo "   ⚠️  Nginx is not running"
    systemctl start nginx
    systemctl enable nginx
    echo "   ✓ Nginx started"
fi
echo ""

echo "========================================="
echo "Setup Complete!"
echo "========================================="
echo ""
echo "Application Status:"
pm2 list | grep staffsynth || echo "   ⚠️  App not found"
echo ""
echo "Port $PORT status:"
if netstat -tuln | grep -q ":$PORT "; then
    echo "   ✓ Listening"
else
    echo "   ❌ Not listening - check logs: pm2 logs staffsynth --lines 50 --nostream"
fi
echo ""
echo "Useful commands:"
echo "  pm2 logs staffsynth --lines 50 --nostream  # View logs"
echo "  pm2 restart staffsynth --update-env        # Restart app"
echo "  pm2 list                                    # Check status"
echo "  systemctl status nginx                      # Check Nginx"
echo ""

