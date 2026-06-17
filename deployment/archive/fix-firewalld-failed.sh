#!/bin/bash

# ============================================
# Fix firewalld FAILED State
# ============================================

set -e

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../_lib/paths.sh"

if [ "$EUID" -ne 0 ]; then 
    echo "❌ This script must be run as root (use sudo)"
    exit 1
fi

echo "=========================================="
echo "Diagnosing firewalld FAILED State"
echo "=========================================="
echo ""

# Step 1: Check current status
echo "Step 1: Checking firewalld status..."
systemctl status firewalld --no-pager -l || true
echo ""

# Step 2: Check configuration for errors
echo "Step 2: Checking firewall configuration for errors..."
if firewall-offline-cmd --check-config 2>&1; then
    echo "✓ Configuration check passed"
else
    echo "⚠️  Configuration errors found (see above)"
fi
echo ""

# Step 3: Try to get more details
echo "Step 3: Getting detailed error information..."
journalctl -u firewalld -n 50 --no-pager | tail -20
echo ""

# Step 4: Check if there are invalid zones or sources
echo "Step 4: Checking for problematic zones..."
firewall-cmd --get-zones 2>&1 || true
echo ""

# Step 5: Try to stop firewalld
echo "Step 5: Stopping firewalld..."
systemctl stop firewalld
sleep 2
echo "✓ firewalld stopped"
echo ""

# Step 6: Check and fix configuration files
echo "Step 6: Checking configuration files..."
if [ -f /etc/firewalld/firewalld.conf ]; then
    echo "✓ Main config exists"
fi

# Check for invalid zone files
echo "Checking zone files..."
if [ -d /etc/firewalld/zones ]; then
    for zone_file in /etc/firewalld/zones/*.xml; do
        if [ -f "$zone_file" ]; then
            zone_name=$(basename "$zone_file" .xml)
            echo "  Checking zone: $zone_name"
            # Try to validate XML
            if command -v xmllint >/dev/null 2>&1; then
                if xmllint --noout "$zone_file" 2>/dev/null; then
                    echo "    ✓ Valid XML"
                else
                    echo "    ⚠️  Invalid XML in $zone_file"
                fi
            fi
        fi
    done
fi
echo ""

# Step 7: Remove potentially problematic cloudflare-node zone if it exists partially
echo "Step 7: Cleaning up any partial cloudflare-node zone..."
if [ -f /etc/firewalld/zones/cloudflare-node.xml ]; then
    echo "  Found cloudflare-node.xml, backing up and removing..."
    cp /etc/firewalld/zones/cloudflare-node.xml /etc/firewalld/zones/cloudflare-node.xml.backup 2>/dev/null || true
    rm -f /etc/firewalld/zones/cloudflare-node.xml
    echo "  ✓ Removed"
fi
echo ""

# Step 8: Validate configuration again
echo "Step 8: Validating configuration after cleanup..."
if firewall-offline-cmd --check-config 2>&1; then
    echo "✓ Configuration is now valid"
else
    echo "⚠️  Still has errors, but continuing..."
fi
echo ""

# Step 9: Start firewalld
echo "Step 9: Starting firewalld..."
if systemctl start firewalld; then
    sleep 2
    if systemctl is-active --quiet firewalld; then
        echo "✓ firewalld started successfully"
    else
        echo "❌ firewalld failed to start"
        echo "Checking logs..."
        journalctl -u firewalld -n 20 --no-pager
        exit 1
    fi
else
    echo "❌ Failed to start firewalld"
    exit 1
fi
echo ""

# Step 10: Verify it's working
echo "Step 10: Verifying firewalld is working..."
if firewall-cmd --state 2>/dev/null | grep -q "running"; then
    echo "✓ firewalld is running"
else
    echo "❌ firewalld is not running properly"
    exit 1
fi
echo ""

# Step 11: Now create the cloudflare-node zone
echo "Step 11: Creating cloudflare-node zone..."
if firewall-cmd --permanent --get-zones 2>/dev/null | grep -q "cloudflare-node"; then
    echo "✓ Zone already exists"
else
    if firewall-cmd --permanent --new-zone=cloudflare-node; then
        echo "✓ Zone created successfully"
    else
        echo "❌ Failed to create zone"
        exit 1
    fi
fi

# Reload to apply
firewall-cmd --reload
echo "✓ Firewall reloaded"
echo ""

# Step 12: Verify zone exists
echo "Step 12: Verifying zone..."
if firewall-cmd --zone=cloudflare-node --list-all 2>/dev/null; then
    echo ""
    echo "=========================================="
    echo "✓ SUCCESS! firewalld is fixed and zone created"
    echo "=========================================="
    echo ""
    echo "Now you can run: sudo bash $SETUP_CLOUDFLARE_FIREWALL"
else
    echo "⚠️  Zone created but verification failed"
    echo "Try: sudo firewall-cmd --zone=cloudflare-node --list-all"
fi

