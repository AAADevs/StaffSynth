#!/bin/bash

# Simple Cloudflare firewall setup
# Run as: sudo bash setup-firewall-simple.sh

set -e

if [ "$EUID" -ne 0 ]; then 
    echo "❌ This script must be run as root (use sudo)"
    exit 1
fi

PORT=3000
CLOUDFLARE_DIR="/opt/cloudflare"

echo "Setting up Cloudflare Firewall (Simple Method)..."
echo ""

# Step 1: Download IPs if needed
echo "Step 1: Downloading Cloudflare IP ranges..."
mkdir -p "$CLOUDFLARE_DIR"
curl -4 -s https://www.cloudflare.com/ips-v4 -o "$CLOUDFLARE_DIR/ips-v4"
echo "✓ Downloaded"
echo ""

# Step 2: Destroy and recreate ipset
echo "Step 2: Creating ipset..."
ipset destroy cloudflare 2>/dev/null || true
ipset create cloudflare hash:net family inet
echo "✓ ipset created"
echo ""

# Step 3: Add IPs using a more reliable method
echo "Step 3: Adding IP ranges..."
count=0
total=$(wc -l < "$CLOUDFLARE_DIR/ips-v4" | tr -d ' ')
echo "   Total ranges to add: $total"
echo "   Adding (this may take 10-20 seconds)..."
echo ""

# Use a simpler loop with progress
while IFS= read -r line || [ -n "$line" ]; do
    # Skip empty lines and comments
    line=$(echo "$line" | tr -d '\r\n' | xargs)
    if [ -z "$line" ] || [[ "$line" =~ ^# ]]; then
        continue
    fi
    
    # Add to ipset
    if ipset add cloudflare "$line" 2>/dev/null; then
        ((count++))
        if [ $((count % 5)) -eq 0 ]; then
            echo -n "."
        fi
    fi
done < "$CLOUDFLARE_DIR/ips-v4"

echo ""
echo "✓ Added $count IP ranges"
echo ""

# Step 4: Verify
echo "Step 4: Verifying ipset..."
actual_count=$(ipset list cloudflare | grep -E "^[0-9]" | wc -l)
echo "   ipset contains: $actual_count entries"
echo ""

# Step 5: Configure firewall
echo "Step 5: Configuring firewall zone..."
firewall-cmd --permanent --zone=cloudflare-node --add-source=ipset:cloudflare
firewall-cmd --permanent --zone=cloudflare-node --add-port=${PORT}/tcp
firewall-cmd --permanent --zone=cloudflare-node --set-target=ACCEPT
echo "✓ Zone configured"
echo ""

# Step 6: Essential services
echo "Step 6: Ensuring essential services..."
firewall-cmd --permanent --zone=public --add-service=ssh 2>/dev/null || true
firewall-cmd --permanent --zone=public --add-service=http 2>/dev/null || true
firewall-cmd --permanent --zone=public --add-service=https 2>/dev/null || true
echo "✓ Services configured"
echo ""

# Step 7: Reload
echo "Step 7: Reloading firewall..."
firewall-cmd --reload
echo "✓ Firewall reloaded"
echo ""

# Step 8: Show results
echo "=========================================="
echo "Configuration:"
echo "=========================================="
firewall-cmd --zone=cloudflare-node --list-all
echo ""
echo "✓ Setup Complete!"
echo ""

