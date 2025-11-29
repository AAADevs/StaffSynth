#!/bin/bash

# ============================================
# Cloudflare Firewall Setup Script
# For Hostinger VPS - Run as root
# ============================================

set -e

PORT=3000

if [ "$EUID" -ne 0 ]; then 
    echo "❌ This script must be run as root (use sudo)"
    exit 1
fi

echo "=========================================="
echo "Setting up Cloudflare Firewall Rules"
echo "=========================================="
echo ""

# Step 1: Create Cloudflare directory
echo "Step 1: Creating Cloudflare IP directory..."
mkdir -p /opt/cloudflare
cd /opt/cloudflare
echo "✓ Directory created: /opt/cloudflare"
echo ""

# Step 2: Download Cloudflare IP ranges
echo "Step 2: Downloading Cloudflare IP ranges..."
curl -4 -s https://www.cloudflare.com/ips-v4 -o ips-v4
if [ $? -eq 0 ]; then
    echo "✓ IPv4 ranges downloaded"
else
    echo "❌ Failed to download IPv4 ranges"
    exit 1
fi

curl -6 -s https://www.cloudflare.com/ips-v6 -o ips-v6 2>/dev/null || echo "⚠️  IPv6 ranges not available (optional)"
echo ""

# Step 3: Create or update ipset
echo "Step 3: Creating Cloudflare IP set..."
ipset destroy cloudflare 2>/dev/null || true
ipset create cloudflare hash:net family inet

# Add IPv4 IPs
count=0
while IFS= read -r ip; do
    if [ -n "$ip" ]; then
        ipset add cloudflare "$ip" 2>/dev/null || true
        ((count++))
    fi
done < ips-v4

echo "✓ Added $count IPv4 ranges to ipset"

# Add IPv6 IPs if available
if [ -f ips-v6 ]; then
    ipset destroy cloudflare6 2>/dev/null || true
    ipset create cloudflare6 hash:net family inet6 2>/dev/null || echo "⚠️  IPv6 not supported"
    
    if [ $? -eq 0 ]; then
        count6=0
        while IFS= read -r ip; do
            if [ -n "$ip" ]; then
                ipset add cloudflare6 "$ip" 2>/dev/null || true
                ((count6++))
            fi
        done < ips-v6
        echo "✓ Added $count6 IPv6 ranges to ipset"
    fi
fi
echo ""

# Step 4: Create firewall zone
echo "Step 4: Creating firewall zone..."
if firewall-cmd --permanent --get-zones | grep -q "cloudflare-node"; then
    echo "✓ Zone 'cloudflare-node' already exists"
else
    if firewall-cmd --permanent --new-zone=cloudflare-node; then
        echo "✓ Zone 'cloudflare-node' created"
    else
        echo "❌ Failed to create zone"
        exit 1
    fi
fi
firewall-cmd --reload
echo ""

# Step 5: Configure zone
echo "Step 5: Configuring firewall zone..."
firewall-cmd --permanent --zone=cloudflare-node --add-source=ipset:cloudflare
firewall-cmd --permanent --zone=cloudflare-node --add-port=${PORT}/tcp
firewall-cmd --permanent --zone=cloudflare-node --set-target=ACCEPT
echo "✓ Zone configured"
echo ""

# Step 6: Ensure essential services
echo "Step 6: Ensuring essential services..."
firewall-cmd --permanent --zone=public --add-service=dns
firewall-cmd --permanent --zone=public --add-service=ssh
firewall-cmd --permanent --zone=public --add-service=http
firewall-cmd --permanent --zone=public --add-service=https
echo "✓ Essential services allowed"
echo ""

# Step 7: Reload firewall
echo "Step 7: Applying firewall rules..."
firewall-cmd --reload
echo "✓ Firewall rules applied"
echo ""

# Step 8: Verify configuration
echo "Step 8: Verifying configuration..."
echo "Cloudflare zone rules:"
firewall-cmd --zone=cloudflare-node --list-all

echo ""
echo "Public zone services:"
firewall-cmd --zone=public --list-services

echo ""
echo "=========================================="
echo "Firewall Setup Complete!"
echo "=========================================="
echo ""
echo "Port ${PORT} is now open to Cloudflare IPs only"
echo "Other IPs will be blocked"
echo ""
echo "To update Cloudflare IPs in the future, run this script again"
echo ""

