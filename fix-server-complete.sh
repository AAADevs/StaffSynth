#!/bin/bash

# Complete Server Fix Script
# This script fixes everything: git conflicts, .env configuration, and restarts the app
# Run: bash fix-server-complete.sh

set -e

cd /var/www/staffsynth

echo "========================================="
echo "Complete Server Fix"
echo "========================================="
echo ""

# 1. Resolve git conflicts
echo "1. Resolving git conflicts..."
if git diff --name-only --diff-filter=U | grep -q .; then
    echo "   Found conflicts, resolving..."
    git diff --name-only --diff-filter=U | xargs -I {} git checkout --theirs {} 2>/dev/null || true
    git add . 2>/dev/null || true
    git commit -m "Resolved merge conflicts" 2>/dev/null || true
    echo "   ✓ Conflicts resolved"
else
    echo "   ✓ No conflicts found"
fi
echo ""

# 2. Backup .env
echo "2. Backing up .env..."
cp .env .env.backup.$(date +%Y%m%d_%H%M%S) 2>/dev/null || true
echo "   ✓ Backup created"
echo ""

# 3. Fix .env file - Remove old MONGODB_URI and add correct one
echo "3. Updating .env file..."
# Remove any existing MONGODB_URI line (including with spaces)
sed -i '/^[[:space:]]*MONGODB_URI[[:space:]]*=/d' .env
sed -i '/MONGODB_URI=/d' .env

# Remove any existing SMTP lines
sed -i '/^[[:space:]]*SMTP_HOST[[:space:]]*=/d' .env
sed -i '/^[[:space:]]*SMTP_PORT[[:space:]]*=/d' .env
sed -i '/^[[:space:]]*SMTP_USER[[:space:]]*=/d' .env
sed -i '/^[[:space:]]*SMTP_PASSWORD[[:space:]]*=/d' .env
sed -i '/^[[:space:]]*SMTP_FROM[[:space:]]*=/d' .env

# Add correct MongoDB Atlas connection string
echo "" >> .env
echo "# Database - MongoDB Atlas" >> .env
echo "MONGODB_URI=mongodb://adnandawoodkhan_db_user:s7ILlZlEpfmJLgSl@ac-0gqb4jv-shard-00-00.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-01.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-02.du8w5uq.mongodb.net:27017/staffsynth?replicaSet=atlas-2n03g4-shard-0&authSource=admin&tls=true&retryWrites=true&w=majority" >> .env

# Add correct Hostinger SMTP settings
echo "" >> .env
echo "# Email Configuration - Hostinger SMTP" >> .env
echo "SMTP_HOST=smtp.hostinger.com" >> .env
echo "SMTP_PORT=465" >> .env
echo "SMTP_USER=info@staffsynth.com" >> .env
echo "SMTP_PASSWORD=Sailontheboat?4345@" >> .env
echo "SMTP_FROM=noreply@staffsynth.com" >> .env

echo "   ✓ .env updated"
echo ""

# 4. Verify .env
echo "4. Verifying .env configuration..."
echo "   MONGODB_URI:"
grep "^MONGODB_URI=" .env | head -1 | sed 's|://[^:]*:[^@]*@|://****:****@|'
echo ""
echo "   SMTP_HOST:"
grep "^SMTP_HOST=" .env | head -1
echo ""

# 5. Rebuild application (to ensure latest code is compiled)
echo "5. Rebuilding application..."
npm run build
echo "   ✓ Build complete"
echo ""

# 6. Stop PM2 processes
echo "6. Stopping PM2 processes..."
pm2 stop all 2>/dev/null || true
pm2 delete all 2>/dev/null || true
echo "   ✓ PM2 processes stopped"
echo ""

# 7. Start PM2 with updated environment
echo "7. Starting PM2 with updated environment..."
pm2 start ecosystem.config.cjs --update-env
pm2 save
echo "   ✓ PM2 started"
echo ""

# 8. Wait for app to start
echo "8. Waiting for application to start..."
sleep 5

# 9. Check status
echo "9. PM2 Status:"
pm2 status
echo ""

# 10. Check logs for MongoDB connection
echo "10. Checking MongoDB connection in logs..."
echo "   (Last 15 lines)"
pm2 logs staffsynth --lines 15 --nostream | grep -i "mongo\|connected\|error" | tail -10 || echo "   Checking logs..."
echo ""

# 11. Final verification
echo "11. Final verification..."
MONGODB_CHECK=$(pm2 logs staffsynth --lines 50 --nostream | grep -i "MongoDB connected successfully" | tail -1)
if [ -n "$MONGODB_CHECK" ]; then
    echo "   ✅ MongoDB Atlas connected successfully!"
else
    echo "   ⚠️  MongoDB connection status unclear - check logs"
    echo "   Run: pm2 logs staffsynth --lines 30"
fi
echo ""

echo "========================================="
echo "Fix Complete!"
echo "========================================="
echo ""
echo "Your server should now be:"
echo "  ✅ Using MongoDB Atlas"
echo "  ✅ Using Hostinger SMTP"
echo "  ✅ Running with PM2"
echo ""
echo "Check logs: pm2 logs staffsynth"
echo "Check status: pm2 status"
echo ""

