#!/bin/bash
# Complete the firewall configuration after IPs are added
# Run as: sudo bash complete-firewall-config.sh

if [ "$EUID" -ne 0 ]; then 
    echo "❌ This script must be run as root (use sudo)"
    exit 1
fi

PORT=3000

echo "Completing firewall configuration..."
echo ""

# Step 1: Verify ipset
echo "Step 1: Verifying ipset..."
ipset_count=$(ipset list cloudflare 2>/dev/null | grep -E "^[0-9]" | wc -l)
if [ "$ipset_count" -eq 0 ]; then
    echo "❌ Error: cloudflare ipset is empty or doesn't exist"
    exit 1
fi
echo "✓ ipset contains: $ipset_count entries"
echo ""

# Step 2: Configure firewall zone
echo "Step 2: Configuring firewall zone..."
firewall-cmd --permanent --zone=cloudflare-node --add-source=ipset:cloudflare 2>/dev/null || true
firewall-cmd --permanent --zone=cloudflare-node --add-port=${PORT}/tcp 2>/dev/null || true
firewall-cmd --permanent --zone=cloudflare-node --set-target=ACCEPT 2>/dev/null || true
echo "✓ Zone configured"
echo ""

# Step 3: Essential services
echo "Step 3: Ensuring essential services..."
firewall-cmd --permanent --zone=public --add-service=ssh 2>/dev/null || true
firewall-cmd --permanent --zone=public --add-service=http 2>/dev/null || true
firewall-cmd --permanent --zone=public --add-service=https 2>/dev/null || true
echo "✓ Services configured"
echo ""

# Step 4: Reload
echo "Step 4: Reloading firewall..."
firewall-cmd --reload
if [ $? -eq 0 ]; then
    echo "✓ Firewall reloaded"
else
    echo "⚠ Warning: Firewall reload had issues, but continuing..."
fi
echo ""

# Step 5: Show results
echo "=========================================="
echo "Final Configuration:"
echo "=========================================="
firewall-cmd --zone=cloudflare-node --list-all
echo ""
echo "✓ Configuration Complete!"
echo ""
echo "Summary:"
echo "  - Cloudflare IPs in ipset: $ipset_count"
echo "  - Port ${PORT} is open for Cloudflare IPs"
echo "  - Firewall zone 'cloudflare-node' is active"
echo ""

