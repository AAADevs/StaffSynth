#!/bin/bash

# Script to test MongoDB Atlas connection and verify app is running
# Run this on your Hostinger server

echo "========================================="
echo "Testing MongoDB Atlas Connection"
echo "========================================="
echo ""

cd /var/www/staffsynth

# 1. Check if .env file exists and has MONGODB_URI
echo "1. Checking .env file..."
if [ -f ".env" ]; then
    if grep -q "MONGODB_URI" .env; then
        echo "   ✓ MONGODB_URI found in .env"
        # Show the URI (masked for security)
        MONGODB_URI=$(grep "^MONGODB_URI=" .env | cut -d'=' -f2-)
        if [[ $MONGODB_URI == mongodb+srv://* ]]; then
            echo "   ✓ MongoDB Atlas connection string format detected"
        else
            echo "   ⚠ Warning: Connection string doesn't start with 'mongodb+srv://'"
        fi
    else
        echo "   ✗ MONGODB_URI not found in .env"
        echo "   Please add: MONGODB_URI=mongodb+srv://username:password@cluster.mongodb.net/staffsynth"
    fi
else
    echo "   ✗ .env file not found"
fi
echo ""

# 2. Pull latest code
echo "2. Pulling latest code from git..."
git pull origin adnan-dev
echo ""

# 3. Rebuild if needed (check if dist/index.js is newer than source files)
echo "3. Checking if rebuild is needed..."
if [ ! -f "dist/index.js" ] || [ "server/db.ts" -nt "dist/index.js" ]; then
    echo "   Rebuilding application..."
    npm run build
    echo "   ✓ Build complete"
else
    echo "   ✓ Build is up to date"
fi
echo ""

# 4. Stop and restart PM2
echo "4. Restarting PM2..."
pm2 stop staffsynth 2>/dev/null || true
pm2 delete staffsynth 2>/dev/null || true
pm2 start ecosystem.config.cjs
pm2 save
echo "   ✓ PM2 restarted"
echo ""

# 5. Wait a moment for app to start
echo "5. Waiting for application to start..."
sleep 3

# 6. Check PM2 status
echo "6. PM2 Status:"
pm2 status
echo ""

# 7. Check logs for MongoDB connection
echo "7. Checking MongoDB connection in logs..."
echo "   (Last 10 lines of output log)"
pm2 logs staffsynth --lines 10 --nostream | grep -i "mongo\|error\|connected" || echo "   No MongoDB-related messages in recent logs"
echo ""

# 8. Test if app is responding
echo "8. Testing application response..."
if curl -s -o /dev/null -w "%{http_code}" http://localhost:3000 | grep -q "200\|301\|302"; then
    echo "   ✓ Application is responding on port 3000"
    SERVER_IP=$(hostname -I | awk '{print $1}')
    echo "   Access your app at: http://$SERVER_IP:3000"
else
    echo "   ⚠ Application may not be responding yet"
    echo "   Check logs: pm2 logs staffsynth"
fi
echo ""

echo "========================================="
echo "Test Complete!"
echo "========================================="
echo ""
echo "Next steps:"
echo "1. Check full logs: pm2 logs staffsynth"
echo "2. If MongoDB connection fails, verify your MONGODB_URI in .env"
echo "3. Make sure your MongoDB Atlas IP whitelist includes your server IP"
echo "4. Test in browser: http://$(hostname -I | awk '{print $1}'):3000"
echo ""

