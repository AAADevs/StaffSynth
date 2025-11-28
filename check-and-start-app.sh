#!/bin/bash

# Check actual PORT configuration and start app

set -e

echo "========================================="
echo "Checking PORT Configuration"
echo "========================================="
echo ""

cd /var/www/staffsynth

# 1. Check .env file for PORT
echo "1. Checking .env file for PORT..."
echo "----------------------------------------"
if [ -f ".env" ]; then
    PORT_FROM_ENV=$(grep "^PORT=" .env | cut -d'=' -f2 | tr -d ' ' || echo "")
    if [ ! -z "$PORT_FROM_ENV" ]; then
        echo "   ✓ PORT found in .env: $PORT_FROM_ENV"
        ACTUAL_PORT=$PORT_FROM_ENV
    else
        echo "   ⚠️  PORT not found in .env, defaulting to 3000"
        ACTUAL_PORT=3000
    fi
else
    echo "   ⚠️  .env file not found, defaulting to 3000"
    ACTUAL_PORT=3000
fi
echo ""

# 2. Check ecosystem.config.cjs for PORT
echo "2. Checking ecosystem.config.cjs for PORT..."
echo "----------------------------------------"
if [ -f "ecosystem.config.cjs" ]; then
    PORT_FROM_PM2=$(grep -A 5 "env:" ecosystem.config.cjs | grep "PORT:" | awk '{print $2}' | tr -d ',' | tr -d "'" | tr -d '"' || echo "")
    if [ ! -z "$PORT_FROM_PM2" ]; then
        echo "   ✓ PORT found in PM2 config: $PORT_FROM_PM2"
        if [ "$PORT_FROM_PM2" != "$ACTUAL_PORT" ]; then
            echo "   ⚠️  PORT mismatch! .env has $ACTUAL_PORT but PM2 config has $PORT_FROM_PM2"
            echo "   Using PORT from .env: $ACTUAL_PORT"
        fi
    else
        echo "   ⚠️  PORT not found in PM2 config"
    fi
else
    echo "   ⚠️  ecosystem.config.cjs not found"
fi
echo ""

# 3. Check what port is actually being used
echo "3. Checking what ports are currently in use..."
echo "----------------------------------------"
echo "   Ports 3000-3010 status:"
for port in {3000..3010}; do
    if netstat -tuln | grep -q ":$port "; then
        echo "   ⚠️  Port $port is IN USE"
        netstat -tulnp | grep ":$port " | head -1
    else
        echo "   ✓ Port $port is available"
    fi
done
echo ""

# 4. Show the actual PORT that will be used
echo "4. Application will use PORT: $ACTUAL_PORT"
echo "----------------------------------------"
echo "   Make sure Nginx is configured to proxy to:"
echo "   proxy_pass http://localhost:$ACTUAL_PORT;"
echo ""

# 5. Check Nginx configuration
echo "5. Checking Nginx proxy configuration..."
echo "----------------------------------------"
if [ -f "/etc/nginx/conf.d/staffsynth.conf" ]; then
    NGINX_PORT=$(grep "proxy_pass" /etc/nginx/conf.d/staffsynth.conf | grep -o "localhost:[0-9]*" | cut -d':' -f2 || echo "")
    if [ ! -z "$NGINX_PORT" ]; then
        echo "   ✓ Nginx is configured to proxy to port: $NGINX_PORT"
        if [ "$NGINX_PORT" != "$ACTUAL_PORT" ]; then
            echo "   ❌ PORT MISMATCH!"
            echo "   Nginx expects port $NGINX_PORT but app will use $ACTUAL_PORT"
            echo "   You need to either:"
            echo "   1. Update .env to use PORT=$NGINX_PORT, OR"
            echo "   2. Update Nginx config to use port $ACTUAL_PORT"
        else
            echo "   ✓ Ports match!"
        fi
    else
        echo "   ⚠️  Could not determine Nginx proxy port"
    fi
else
    echo "   ⚠️  Nginx config file not found"
fi
echo ""

# 6. Show summary
echo "========================================="
echo "Summary"
echo "========================================="
echo "Application PORT: $ACTUAL_PORT"
echo ""
echo "To start the app:"
echo "  cd /var/www/staffsynth"
if [ "$ACTUAL_PORT" != "3000" ]; then
    echo "  cd /var/www/staffsynth && PORT=$ACTUAL_PORT pm2 start dist/index.js --name staffsynth --cwd /var/www/staffsynth"
else
    echo "  pm2 start ecosystem.config.cjs"
fi
echo ""
echo "To verify it's running:"
echo "  netstat -tuln | grep ':$ACTUAL_PORT '"
echo ""

