#!/bin/bash

# ============================================
# StaffSynth Production Deployment Script
# WITH Git Pull - Ensures latest code is deployed
# For Hostinger VPS with Cloudflare
# ============================================

set -e  # Exit on error

PROJECT_DIR="/var/www/staffsynth"
DOMAIN="staffsynth.com"
PORT=3000

echo "=========================================="
echo "StaffSynth Production Deployment"
echo "WITH Git Pull"
echo "=========================================="
echo ""

# Check if running as root for firewall setup
if [ "$EUID" -ne 0 ]; then 
    echo "⚠️  Some steps require root. Run with sudo for full setup."
    echo ""
fi

# Step 1: Navigate to project directory
echo "Step 1: Setting up project directory..."
cd "$PROJECT_DIR" || { echo "❌ Error: Cannot access $PROJECT_DIR"; exit 1; }
echo "✓ Working directory: $(pwd)"
echo ""

# Step 2: Check git status and stashes
echo "Step 2: Checking git status..."
git status
echo ""

# Check for stashes
STASH_COUNT=$(git stash list | wc -l)
if [ "$STASH_COUNT" -gt 0 ]; then
    echo "⚠️  Found $STASH_COUNT stash(es):"
    git stash list
    echo ""
    read -p "Do you want to apply stashed changes? (y/n): " -n 1 -r
    echo
    if [[ $REPLY =~ ^[Yy]$ ]]; then
        echo "   Applying stashed changes..."
        git stash pop || echo "   ⚠️  Could not apply stash (may have conflicts)"
    else
        echo "   Skipping stash application"
    fi
    echo ""
fi

# Step 3: Stash .env file to preserve server settings
echo "Step 3: Preserving .env file..."
if [ -f ".env" ]; then
    git stash push -m "Preserve server .env before pull" .env 2>/dev/null || true
    echo "✓ .env file stashed"
else
    echo "⚠️  .env file not found"
fi
echo ""

# Step 4: Pull latest code
echo "Step 4: Pulling latest code from git..."
git config pull.rebase false
git pull origin adnan-dev --no-edit
echo "✓ Latest code pulled"
echo ""

# Step 5: Restore .env file
echo "Step 5: Restoring .env file..."
git stash pop 2>/dev/null || echo "   No .env in stash (this is OK)"
echo "✓ .env file restored"
echo ""

# Step 6: Verify .env file exists and has correct settings
echo "Step 6: Verifying .env configuration..."
if [ ! -f ".env" ]; then
    echo "⚠️  .env file not found. Creating template..."
    cat > .env << 'ENVEOF'
NODE_ENV=production
PORT=3000

# Security - GENERATE A RANDOM STRING FOR THIS!
SESSION_SECRET=CHANGE_ME_TO_RANDOM_STRING

# Database (MUST include /staffsynth for production)
MONGODB_URI=mongodb://adnandawoodkhan_db_user:s7ILlZlEpfmJLgSl@ac-0gqb4jv-shard-00-00.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-01.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-02.du8w5uq.mongodb.net:27017/staffsynth?replicaSet=atlas-2n03g4-shard-0&authSource=admin&tls=true&retryWrites=true&w=majority

# Email Configuration
SMTP_HOST=smtp.hostinger.com
SMTP_PORT=465
SMTP_USER=info@staffsynth.com
SMTP_PASSWORD=Sailontheboat?4345@
SMTP_FROM=noreply@staffsynth.com

# Application URLs
BASE_URL=https://staffsynth.com
APP_URL=https://staffsynth.com
ENVEOF
    echo "✓ Created .env template"
    echo "⚠️  IMPORTANT: Edit .env file with production values!"
    echo "   Run: nano $PROJECT_DIR/.env"
    read -p "   Press Enter after configuring .env..."
else
    echo "✓ .env file exists"
fi

# Verify critical environment variables
if ! grep -q "NODE_ENV=production" .env 2>/dev/null; then
    echo "⚠️  Warning: NODE_ENV not set to production in .env"
fi

if ! grep -q "MONGODB_URI.*staffsynth" .env 2>/dev/null; then
    echo "⚠️  Warning: MONGODB_URI may not include /staffsynth database"
fi

# Set proper permissions
chmod 600 .env
echo "✓ .env permissions set to 600"
echo ""

# Step 7: Install/update dependencies
echo "Step 7: Installing dependencies..."
npm install
echo "✓ Dependencies updated"
echo ""

# Step 8: Clean previous builds
echo "Step 8: Cleaning previous builds..."
rm -rf dist/ node_modules/.cache .next
echo "✓ Build artifacts cleaned"
echo ""

# Step 9: Build application
echo "Step 9: Building application..."
echo "   This may take a few minutes..."
npm run build

if [ ! -f "dist/index.js" ]; then
    echo "❌ Error: Build failed - dist/index.js not found"
    exit 1
fi

echo "✓ Build completed successfully"
echo ""

# Step 10: Create logs directory
echo "Step 10: Setting up logs directory..."
mkdir -p logs
chmod 755 logs
echo "✓ Logs directory ready"
echo ""

# Step 11: Restart PM2
echo "Step 11: Restarting application with PM2..."
if command -v pm2 &> /dev/null; then
    pm2 restart staffsynth || pm2 start ecosystem.config.cjs
    pm2 save
    echo "✓ Application restarted"
else
    echo "⚠️  PM2 not found. Installing globally..."
    npm install -g pm2
    pm2 start ecosystem.config.cjs
    pm2 save
    echo "✓ PM2 installed and started"
fi
echo ""

# Step 12: Pre-warm application
echo "Step 12: Pre-warming application..."
echo "   Waiting for server to start..."
sleep 8

# Pre-warm with a request
if curl -m 30 -H "Host: ${DOMAIN}" http://localhost:${PORT} > /tmp/warm.html 2>/dev/null; then
    echo "   ✓ Application pre-warmed successfully"
    rm -f /tmp/warm.html
else
    echo "   ⚠️  Pre-warm request failed (may need more time)"
fi
echo ""

# Step 13: Verify deployment
echo "Step 13: Verifying deployment..."
echo ""

# Check PM2 status
echo "PM2 Status:"
pm2 status staffsynth || echo "⚠️  Process not found in PM2"

echo ""
echo "Recent Logs (last 10 lines):"
pm2 logs staffsynth --lines 10 --nostream || echo "⚠️  Could not retrieve logs"

echo ""
echo "Testing local connection:"
if curl -m 10 -H "Host: ${DOMAIN}" http://localhost:${PORT} | head -5 > /dev/null 2>&1; then
    echo "✓ Local connection successful"
else
    echo "⚠️  Local connection test failed"
fi

echo ""
echo "=========================================="
echo "Deployment Complete!"
echo "=========================================="
echo ""
echo "Next Steps:"
echo "1. Verify application: https://${DOMAIN}"
echo "2. Clear browser cache (Ctrl+Shift+R or Cmd+Shift+R)"
echo "3. Check logs: pm2 logs staffsynth"
echo "4. Monitor: pm2 monit"
echo ""
echo "Cloudflare Settings (if not already done):"
echo "  - SSL/TLS → Full (strict)"
echo "  - Always Use HTTPS → ON"
echo "  - DNS → Proxied (orange cloud)"
echo "  - Caching → Purge Everything (after deployment)"
echo ""
echo "Useful Commands:"
echo "  pm2 restart staffsynth  - Restart application"
echo "  pm2 logs staffsynth     - View logs"
echo "  pm2 status              - Check status"
echo "  pm2 monit               - Monitor resources"
echo ""

