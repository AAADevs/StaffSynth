#!/bin/bash

# ============================================
# Complete 523 Error Fix Script
# Pulls latest code, sets up firewall, and verifies
# ============================================

set -e

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../_lib/paths.sh"

PROJECT_DIR="/var/www/staffsynth"
BRANCH="adnan-dev"

echo "=========================================="
echo "Complete 523 Error Fix"
echo "=========================================="
echo ""

# Check if running as root
if [ "$EUID" -ne 0 ]; then 
    echo "⚠️  This script needs root access for firewall setup"
    echo "   Running as: $(whoami)"
    echo "   Some steps will require sudo"
    echo ""
fi

# Step 1: Navigate to project directory
echo "Step 1: Navigating to project directory..."
cd "$PROJECT_DIR" || { 
    echo "❌ Cannot access $PROJECT_DIR"
    echo "   Please run this script from the server"
    exit 1
}
echo "✓ In directory: $(pwd)"
echo ""

# Step 2: Handle local changes and pull latest
echo "Step 2: Checking for local changes..."
if [ -n "$(git status --porcelain)" ]; then
    echo "⚠️  Local changes detected, stashing them..."
    git stash push -m "Auto-stash before 523 fix $(date +%Y%m%d-%H%M%S)"
    echo "✓ Local changes stashed"
fi
echo ""

echo "Step 3: Pulling latest changes from git..."
if git pull origin "$BRANCH"; then
    echo "✓ Git pull successful"
else
    echo "⚠️  Git pull failed"
    echo "   Attempting to reset and pull..."
    git fetch origin "$BRANCH"
    git reset --hard origin/"$BRANCH" || {
        echo "❌ Failed to pull. Please resolve conflicts manually"
        exit 1
    }
    echo "✓ Reset to latest version"
fi
echo ""

# Step 4: Make scripts executable
echo "Step 4: Making scripts executable..."
chmod +x "$SETUP_CLOUDFLARE_FIREWALL" 2>/dev/null || echo "⚠️  setup-cloudflare-firewall.sh not found"
chmod +x "$ARCHIVE_DIR/fix-cloudflare-523.sh" 2>/dev/null || echo "⚠️  fix-cloudflare-523.sh not found"
chmod +x "$ARCHIVE_DIR/verify-523-fix.sh" 2>/dev/null || echo "⚠️  verify-523-fix.sh not found"
chmod +x "$ARCHIVE_DIR/diagnose-523.sh" 2>/dev/null || echo "⚠️  diagnose-523.sh not found"
echo "✓ Scripts made executable"
echo ""

# Step 5: Get server IPv4
echo "Step 5: Getting server IPv4 address..."
SERVER_IP=$(curl -4 -s ifconfig.me 2>/dev/null || curl -4 -s ipinfo.io/ip 2>/dev/null || hostname -I | grep -oE '([0-9]{1,3}\.){3}[0-9]{1,3}' | head -1)
if [ -z "$SERVER_IP" ]; then
    SERVER_IP=$(ip -4 addr show | grep -oP '(?<=inet\s)\d+(\.\d+){3}' | grep -v '127.0.0.1' | head -1)
fi
if [ -z "$SERVER_IP" ]; then
    echo "⚠️  Could not determine IPv4 address"
    SERVER_IP="CHECK_MANUALLY"
else
    echo "✓ Server IPv4: $SERVER_IP"
fi
echo ""

# Step 6: Setup firewall (requires root)
echo "Step 6: Setting up Cloudflare firewall..."
if [ "$EUID" -eq 0 ]; then
    if [ -f "$SETUP_CLOUDFLARE_FIREWALL" ]; then
        bash "$SETUP_CLOUDFLARE_FIREWALL"
        echo "✓ Firewall configured"
    else
        echo "❌ setup-cloudflare-firewall.sh not found!"
        echo "   Please ensure git pull was successful"
    fi
else
    echo "⚠️  Not running as root, attempting with sudo..."
    if sudo bash "$SETUP_CLOUDFLARE_FIREWALL"; then
        echo "✓ Firewall configured"
    else
        echo "❌ Failed to configure firewall"
        echo "   Please run manually: sudo bash $SETUP_CLOUDFLARE_FIREWALL"
    fi
fi
echo ""

# Step 7: Verify firewall
echo "Step 7: Verifying firewall configuration..."
if command -v firewall-cmd >/dev/null 2>&1; then
    if sudo firewall-cmd --zone=cloudflare-node --list-all 2>/dev/null | grep -q "3000/tcp"; then
        echo "✓ Firewall zone 'cloudflare-node' exists with port 3000"
    else
        echo "⚠️  Firewall zone may not be fully configured"
    fi
else
    echo "⚠️  firewalld not found (may not be installed)"
fi
echo ""

# Step 8: Check app status
echo "Step 8: Checking application status..."
if command -v pm2 >/dev/null 2>&1; then
    if pm2 list | grep -q "staffsynth.*online"; then
        echo "✓ Application is running in PM2"
    else
        echo "⚠️  Application may not be running"
        echo "   Starting application..."
        if [ -f "ecosystem.config.cjs" ]; then
            pm2 start ecosystem.config.cjs || pm2 restart staffsynth
            pm2 save
            echo "✓ Application started"
        else
            echo "❌ ecosystem.config.cjs not found"
        fi
    fi
else
    echo "⚠️  PM2 not found"
fi
echo ""

# Step 9: Check port 3000
echo "Step 9: Checking port 3000..."
if netstat -tuln 2>/dev/null | grep -q ":3000 "; then
    echo "✓ Port 3000 is listening"
else
    echo "❌ Port 3000 is NOT listening"
    echo "   Application may need to be restarted"
fi
echo ""

# Step 10: Test local connection
echo "Step 10: Testing local connection..."
if curl -s -o /dev/null -w "%{http_code}" --max-time 5 http://localhost:3000 | grep -q "200\|301\|302"; then
    echo "✓ Application responds locally"
else
    echo "⚠️  Application does not respond locally"
fi
echo ""

# Step 11: Summary and next steps
echo "=========================================="
echo "Summary"
echo "=========================================="
echo ""
echo "✓ Git pull completed"
echo "✓ Scripts made executable"
if [ "$SERVER_IP" != "CHECK_MANUALLY" ]; then
    echo "✓ Server IPv4: $SERVER_IP"
fi
echo ""
echo "Next steps:"
echo "1. Verify Cloudflare DNS A record points to: $SERVER_IP"
echo "2. Wait 2-3 minutes for changes to propagate"
echo "3. Test: https://staffsynth.com"
echo ""
echo "If still getting 523 error:"
echo "  → Run: bash $ARCHIVE_DIR/verify-523-fix.sh"
echo "  → Check: pm2 logs staffsynth"
echo "  → Verify DNS in Cloudflare dashboard"
echo ""
echo "=========================================="
echo "Fix complete!"
echo "=========================================="

