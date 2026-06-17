#!/bin/bash

# Quick fix to create cloudflare-node zone if missing
# Run as: sudo bash deployment/firewall/quick-fix-firewall.sh

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../_lib/paths.sh"

set -e

if [ "$EUID" -ne 0 ]; then 
    echo "❌ This script must be run as root (use sudo)"
    exit 1
fi

echo "Creating cloudflare-node zone..."

# Check if zone exists
if firewall-cmd --permanent --get-zones 2>/dev/null | grep -q "cloudflare-node"; then
    echo "✓ Zone already exists"
else
    # Create the zone
    firewall-cmd --permanent --new-zone=cloudflare-node
    echo "✓ Zone created"
fi

# Reload to apply
firewall-cmd --reload

# Verify
echo ""
echo "Verifying zone..."
firewall-cmd --zone=cloudflare-node --list-all

echo ""
echo "✓ Done! Now run the full setup: sudo bash $SETUP_CLOUDFLARE_FIREWALL"

