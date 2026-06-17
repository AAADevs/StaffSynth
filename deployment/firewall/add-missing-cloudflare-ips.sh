#!/bin/bash
# Quick script to add missing Cloudflare IPs to existing ipset
# Run as: sudo bash add-missing-cloudflare-ips.sh

if [ "$EUID" -ne 0 ]; then 
    echo "❌ This script must be run as root (use sudo)"
    exit 1
fi

CLOUDFLARE_DIR="/opt/cloudflare"

echo "Adding missing Cloudflare IP ranges..."
echo ""

# Download latest IPs if needed
if [ ! -f "$CLOUDFLARE_DIR/ips-v4" ]; then
    echo "Downloading Cloudflare IP ranges..."
    mkdir -p "$CLOUDFLARE_DIR"
    curl -4 -s https://www.cloudflare.com/ips-v4 -o "$CLOUDFLARE_DIR/ips-v4"
fi

count=0
failed=0

# Add each IP
while IFS= read -r line || [ -n "$line" ]; do
    line=$(echo "$line" | tr -d '\r\n' | xargs)
    if [ -z "$line" ] || [[ "$line" =~ ^# ]]; then
        continue
    fi
    
    if ipset add cloudflare "$line" 2>/dev/null; then
        count=$((count + 1))
        echo "  ✓ Added: $line"
    else
        # Check if already exists
        if ipset test cloudflare "$line" 2>/dev/null; then
            echo "  - Already exists: $line"
        else
            echo "  ✗ Failed: $line"
            failed=$((failed + 1))
        fi
    fi
done < "$CLOUDFLARE_DIR/ips-v4"

echo ""
echo "Summary:"
echo "  Added: $count"
echo "  Failed: $failed"
echo ""
echo "Current ipset size: $(ipset list cloudflare | grep '^Members:' -A 1000 | grep -E '^[0-9]' | wc -l)"
echo ""

