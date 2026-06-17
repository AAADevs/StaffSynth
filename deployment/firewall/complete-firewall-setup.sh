#!/bin/bash

# Complete the Cloudflare firewall setup
# Run as: sudo bash complete-firewall-setup.sh

set -e

if [ "$EUID" -ne 0 ]; then 
    echo "❌ This script must be run as root (use sudo)"
    exit 1
fi

PORT=3000
CLOUDFLARE_DIR="/opt/cloudflare"

echo "Completing Cloudflare Firewall Setup..."
echo ""

# Step 1: Check if ipset exists and flush it
echo "Step 1: Preparing ipset..."
if ipset list cloudflare >/dev/null 2>&1; then
    echo "   Flushing existing ipset..."
    ipset flush cloudflare
else
    echo "   Creating new ipset..."
    ipset create cloudflare hash:net family inet
fi
echo ""

# Step 2: Add all IPv4 IPs
echo "Step 2: Adding Cloudflare IPv4 ranges..."
if [ ! -f "$CLOUDFLARE_DIR/ips-v4" ]; then
    echo "   Downloading IPv4 ranges..."
    mkdir -p "$CLOUDFLARE_DIR"
    curl -4 -s https://www.cloudflare.com/ips-v4 -o "$CLOUDFLARE_DIR/ips-v4"
fi

count=0
failed=0
while IFS= read -r ip; do
    if [ -n "$ip" ] && [[ ! "$ip" =~ ^# ]]; then
        if ipset add cloudflare "$ip" 2>/dev/null; then
            ((count++))
        else
            ((failed++))
        fi
    fi
done < "$CLOUDFLARE_DIR/ips-v4"

echo "   ✓ Added $count IPv4 ranges"
if [ $failed -gt 0 ]; then
    echo "   ⚠️  $failed ranges failed (may already exist)"
fi
echo ""

# Step 3: Verify ipset
echo "Step 3: Verifying ipset..."
ipset_count=$(ipset list cloudflare | grep -c "Members:" || echo "0")
actual_count=$(ipset list cloudflare | grep -E "^[0-9]" | wc -l)
echo "   ipset contains: $actual_count entries"
echo ""

# Step 4: Configure firewall zone
echo "Step 4: Configuring firewall zone..."
firewall-cmd --permanent --zone=cloudflare-node --add-source=ipset:cloudflare
firewall-cmd --permanent --zone=cloudflare-node --add-port=${PORT}/tcp
firewall-cmd --permanent --zone=cloudflare-node --set-target=ACCEPT
echo "   ✓ Zone configured"
echo ""

# Step 5: Ensure essential services in public zone
echo "Step 5: Ensuring essential services..."
firewall-cmd --permanent --zone=public --add-service=dns 2>/dev/null || true
firewall-cmd --permanent --zone=public --add-service=ssh 2>/dev/null || true
firewall-cmd --permanent --zone=public --add-service=http 2>/dev/null || true
firewall-cmd --permanent --zone=public --add-service=https 2>/dev/null || true
echo "   ✓ Essential services allowed"
echo ""

# Step 6: Reload firewall
echo "Step 6: Applying firewall rules..."
firewall-cmd --reload
echo "   ✓ Firewall reloaded"
echo ""

# Step 7: Verify configuration
echo "Step 7: Verifying configuration..."
echo ""
echo "Cloudflare zone configuration:"
firewall-cmd --zone=cloudflare-node --list-all
echo ""

echo "ipset status:"
ipset list cloudflare | head -10
echo "   ... (showing first 10 entries)"
echo ""

echo "=========================================="
echo "✓ Setup Complete!"
echo "=========================================="
echo ""
echo "Port ${PORT} is now open to Cloudflare IPs only"
echo "Other IPs will be blocked"
echo ""

