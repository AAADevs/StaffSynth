#!/bin/bash

# Start PM2 app for StaffSynth

set -e

echo "========================================="
echo "Starting StaffSynth PM2 App"
echo "========================================="
echo ""

# Check if running as root
if [ "$EUID" -ne 0 ]; then 
    echo "⚠️  Some commands may need root, but continuing..."
fi

cd /var/www/staffsynth

# 1. Check if dist folder exists
echo "1. Checking if application is built..."
echo "----------------------------------------"
if [ -f "dist/index.js" ]; then
    echo "   ✓ Application is built (dist/index.js exists)"
else
    echo "   ⚠️  Application not built, building now..."
    npm run build
    if [ -f "dist/index.js" ]; then
        echo "   ✓ Build successful"
    else
        echo "   ❌ Build failed"
        exit 1
    fi
fi
echo ""

# 2. Check if .env exists
echo "2. Checking environment configuration..."
echo "----------------------------------------"
if [ -f ".env" ]; then
    echo "   ✓ .env file exists"
    if grep -q "MONGODB_URI" .env; then
        echo "   ✓ MongoDB URI is configured"
    else
        echo "   ⚠️  MongoDB URI not found in .env"
    fi
    if grep -q "PORT=3000" .env; then
        echo "   ✓ PORT is set to 3000"
    else
        echo "   ⚠️  PORT not set to 3000 in .env"
    fi
else
    echo "   ❌ .env file not found!"
    echo "   Creating .env template..."
    cat > .env << 'ENVEOF'
NODE_ENV=production
PORT=3000
SESSION_SECRET=CHANGE_ME_TO_RANDOM_STRING
MONGODB_URI=mongodb://adnandawoodkhan_db_user:s7ILlZlEpfmJLgSl@ac-0gqb4jv-shard-00-00.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-01.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-02.du8w5uq.mongodb.net:27017/staffsynth?replicaSet=atlas-2n03g4-shard-0&authSource=admin&tls=true&retryWrites=true&w=majority

# Provide an explicit non-SRV fallback for environments where SRV/TXT DNS lookups fail.
# This will be used by scripts (like the biometric cleanup) which attempt a fallback connection.
export MONGODB_URI_NOSRV="mongodb://adnandawoodkhan_db_user:s7ILlZlEpfmJLgSl@ac-0gqb4jv-shard-00-00.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-01.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-02.du8w5uq.mongodb.net:27017/staffsynth?replicaSet=atlas-2n03g4-shard-0&authSource=admin&tls=true&retryWrites=true&w=majority"
SMTP_HOST=smtp.hostinger.com
SMTP_PORT=465
SMTP_USER=info@staffsynth.com
SMTP_PASSWORD=Sailontheboat?4345@
SMTP_FROM=noreply@staffsynth.com
BASE_URL=https://staffsynth.com
APP_URL=https://staffsynth.com
ENVEOF
    echo "   ✓ Created .env template"
    echo "   ⚠️  Please edit .env with your configuration"
fi
echo ""

# 3. Check if ecosystem.config.cjs exists
echo "3. Checking PM2 configuration..."
echo "----------------------------------------"
if [ -f "ecosystem.config.cjs" ]; then
    echo "   ✓ ecosystem.config.cjs exists"
    PM2_CONFIG="ecosystem.config.cjs"
elif [ -f "ecosystem.config.js" ]; then
    echo "   ✓ ecosystem.config.js exists"
    PM2_CONFIG="ecosystem.config.js"
else
    echo "   ⚠️  No PM2 config file found, will use direct start"
    PM2_CONFIG=""
fi
echo ""

# 4. Stop any existing PM2 processes with same name
echo "4. Cleaning up any existing processes..."
echo "----------------------------------------"
if pm2 list | grep -q "staffsynth"; then
    echo "   Found existing process, stopping..."
    pm2 delete staffsynth 2>/dev/null || pm2 stop staffsynth 2>/dev/null || true
    sleep 2
fi
echo "   ✓ Cleanup complete"
echo ""

# 5. Start PM2 app
echo "5. Starting PM2 application..."
echo "----------------------------------------"
if [ ! -z "$PM2_CONFIG" ]; then
    echo "   Using PM2 config: $PM2_CONFIG"
    pm2 start $PM2_CONFIG
else
    echo "   Starting directly with dist/index.js"
    # Ensure we're in the project directory
    ABSOLUTE_DIR=$(pwd)
    pm2 start "$ABSOLUTE_DIR/dist/index.js" \
        --name staffsynth \
        --cwd "$ABSOLUTE_DIR" \
        --error "$ABSOLUTE_DIR/logs/pm2-error.log" \
        --output "$ABSOLUTE_DIR/logs/pm2-out.log"
fi

sleep 3
echo ""

# 6. Check PM2 status
echo "6. Checking PM2 status..."
echo "----------------------------------------"
pm2 list
echo ""

# 7. Check if port 3000 is listening
echo "7. Checking if port 3000 is listening..."
echo "----------------------------------------"
sleep 2
if netstat -tuln | grep -q ":3000 "; then
    echo "   ✓ Port 3000 is listening"
    netstat -tulnp | grep ":3000 "
else
    echo "   ❌ Port 3000 is NOT listening"
    echo "   Checking PM2 logs for errors..."
    pm2 logs staffsynth --lines 20 --nostream 2>&1 | tail -20
fi
echo ""

# 8. Save PM2 process list
echo "8. Saving PM2 process list..."
echo "----------------------------------------"
pm2 save
echo "   ✓ PM2 process list saved"
echo ""

# 9. Show recent logs
echo "9. Recent application logs..."
echo "----------------------------------------"
pm2 logs staffsynth --lines 15 --nostream 2>&1 | tail -15
echo ""

echo "========================================="
echo "Startup Complete!"
echo "========================================="
echo ""
echo "PM2 Status:"
pm2 list | grep staffsynth || echo "   ⚠️  App not found in PM2 list"
echo ""
echo "If the app is not running, check logs:"
echo "  pm2 logs staffsynth --lines 50 --nostream"
echo ""
echo "To view real-time logs (press Ctrl+C to exit):"
echo "  pm2 logs staffsynth"
echo ""
echo "To restart:"
echo "  pm2 restart staffsynth --update-env"
echo ""

