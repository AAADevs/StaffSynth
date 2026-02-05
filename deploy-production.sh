#!/bin/bash

# ============================================
# StaffSynth Production Deployment Script
# For Hostinger VPS with Cloudflare
# ============================================

set -e  # Exit on error

PROJECT_DIR="/var/www/staffsynth"
DOMAIN="staffsynth.com"
PORT=3000

echo "=========================================="
echo "StaffSynth Production Deployment"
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

# Step 2: Verify .env file exists
echo "Step 2: Checking .env configuration..."
if [ ! -f ".env" ]; then
    echo "⚠️  .env file not found. Creating template..."
    cat > .env << 'ENVEOF'
NODE_ENV=production
PORT=3000

# Security - GENERATE A RANDOM STRING FOR THIS!
SESSION_SECRET=CHANGE_ME_TO_RANDOM_STRING

# Database (MUST include /staffsynth for production)
MONGODB_URI=mongodb://adnandawoodkhan_db_user:s7ILlZlEpfmJLgSl@ac-0gqb4jv-shard-00-00.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-01.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-02.du8w5uq.mongodb.net:27017/staffsynth?replicaSet=atlas-2n03g4-shard-0&authSource=admin&tls=true&retryWrites=true&w=majority
export MONGODB_URI_NOSRV="mongodb://adnandawoodkhan_db_user:s7ILlZlEpfmJLgSl@ac-0gqb4jv-shard-00-00.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-01.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-02.du8w5uq.mongodb.net:27017/staffsynth?replicaSet=atlas-2n03g4-shard-0&authSource=admin&tls=true&retryWrites=true&w=majority"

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

# Step 3: Install/update dependencies
echo "Step 3: Installing dependencies..."
if [ ! -d "node_modules" ]; then
    npm install
    echo "✓ Dependencies installed"
else
    npm install
    echo "✓ Dependencies updated"
fi
echo ""

# Step 4: Clean previous builds
echo "Step 4: Cleaning previous builds..."
rm -rf dist/ node_modules/.cache .next
echo "✓ Build artifacts cleaned"
echo ""

# Step 5: Build application
echo "Step 5: Building application..."
echo "   This may take a few minutes..."
npm run build

if [ ! -f "dist/index.js" ]; then
    echo "❌ Error: Build failed - dist/index.js not found"
    exit 1
fi

echo "✓ Build completed successfully"
echo ""

# Step 6: Create logs directory
echo "Step 6: Setting up logs directory..."
mkdir -p logs
chmod 755 logs
echo "✓ Logs directory ready"
echo ""

# Step 7: Setup firewall (requires root)
echo "Step 7: Configuring firewall for Cloudflare..."
if [ "$EUID" -eq 0 ]; then
    # Create Cloudflare IP set directory
    mkdir -p /opt/cloudflare
    cd /opt/cloudflare
    
    # Download Cloudflare IP ranges
    echo "   Downloading Cloudflare IP ranges..."
    curl -4 -s https://www.cloudflare.com/ips-v4 -o ips-v4 || echo "⚠️  Could not download Cloudflare IPs"
    curl -6 -s https://www.cloudflare.com/ips-v6 -o ips-v6 2>/dev/null || echo "⚠️  IPv6 IPs not available"
    
    # Create or update ipset
    ipset destroy cloudflare 2>/dev/null || true
    ipset create cloudflare hash:net family inet 2>/dev/null || ipset create cloudflare hash:net
    
    # Add IPv4 IPs
    if [ -f ips-v4 ]; then
        while IFS= read -r ip; do
            ipset add cloudflare "$ip" 2>/dev/null || true
        done < ips-v4
        echo "   ✓ Added Cloudflare IPv4 ranges"
    fi
    
    # Create firewall zone for Cloudflare
    firewall-cmd --permanent --new-zone=cloudflare-node 2>/dev/null || true
    firewall-cmd --reload
    
    # Configure zone
    firewall-cmd --permanent --zone=cloudflare-node --add-source=ipset:cloudflare
    firewall-cmd --permanent --zone=cloudflare-node --add-port=${PORT}/tcp
    firewall-cmd --permanent --zone=cloudflare-node --set-target=ACCEPT
    
    # Ensure DNS and SSH are allowed
    firewall-cmd --permanent --zone=public --add-service=dns
    firewall-cmd --permanent --zone=public --add-service=ssh
    
    firewall-cmd --reload
    echo "   ✓ Firewall configured for Cloudflare"
else
    echo "   ⚠️  Skipping firewall setup (requires root)"
    echo "   Run this script with sudo to configure firewall"
fi

cd "$PROJECT_DIR"
echo ""

# Step 8: Stop existing PM2 process
echo "Step 8: Managing PM2 process..."
if command -v pm2 &> /dev/null; then
    pm2 delete staffsynth 2>/dev/null || true
    echo "   ✓ Stopped existing process"
else
    echo "   ⚠️  PM2 not found. Installing globally..."
    npm install -g pm2
    echo "   ✓ PM2 installed"
fi
echo ""

# Step 9: Start application with PM2
echo "Step 9: Starting application with PM2..."
# Ensure we're in the project directory
cd "$PROJECT_DIR"

if [ -f "ecosystem.config.cjs" ]; then
    # Use ecosystem config with cwd set
    pm2 start ecosystem.config.cjs
    echo "   ✓ Started with ecosystem.config.cjs"
elif [ -f "ecosystem.config.js" ]; then
    # Fallback to .js config
    pm2 start ecosystem.config.js
    echo "   ✓ Started with ecosystem.config.js"
else
    # Fallback: Start directly with absolute path resolution
    ABSOLUTE_PROJECT_DIR=$(cd "$PROJECT_DIR" && pwd)
    pm2 start "$ABSOLUTE_PROJECT_DIR/dist/index.js" \
        --name "staffsynth" \
        --cwd "$ABSOLUTE_PROJECT_DIR" \
        --env production \
        --log-date-format "YYYY-MM-DD HH:mm:ss Z" \
        --error "$ABSOLUTE_PROJECT_DIR/logs/pm2-error.log" \
        --output "$ABSOLUTE_PROJECT_DIR/logs/pm2-out.log" \
        --max-memory-restart 1G \
        --node-args "--max-old-space-size=1024"
    echo "   ✓ Started with direct command"
fi

pm2 save
echo "   ✓ PM2 configuration saved"
echo ""

# Step 10: Pre-warm application
echo "Step 10: Pre-warming application..."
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

# Step 11: Verify deployment
echo "Step 11: Verifying deployment..."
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
echo "2. Check logs: pm2 logs staffsynth"
echo "3. Monitor: pm2 monit"
echo ""
echo "Cloudflare Settings (if not already done):"
echo "  - SSL/TLS → Full (strict)"
echo "  - Always Use HTTPS → ON"
echo "  - DNS → Proxied (orange cloud)"
echo ""
echo "Useful Commands:"
echo "  pm2 restart staffsynth  - Restart application"
echo "  pm2 logs staffsynth     - View logs"
echo "  pm2 status              - Check status"
echo "  pm2 monit               - Monitor resources"
echo ""

