#!/bin/bash
# Fix DNS issues and pull from git
# Run as: sudo bash fix-dns-and-pull.sh

if [ "$EUID" -ne 0 ]; then 
    echo "❌ This script must be run as root (use sudo)"
    exit 1
fi

echo "Fixing DNS and pulling from git..."
echo ""

# Step 1: Check current DNS
echo "Step 1: Checking current DNS configuration..."
echo "Current /etc/resolv.conf:"
cat /etc/resolv.conf
echo ""

# Step 2: Test DNS resolution
echo "Step 2: Testing DNS resolution..."
if nslookup github.com >/dev/null 2>&1; then
    echo "✓ DNS is working"
    DNS_WORKING=true
else
    echo "✗ DNS is not working"
    DNS_WORKING=false
fi
echo ""

# Step 3: Fix DNS if needed
if [ "$DNS_WORKING" = false ]; then
    echo "Step 3: Fixing DNS configuration..."
    
    # Backup current resolv.conf
    if [ -f /etc/resolv.conf ]; then
        cp /etc/resolv.conf /etc/resolv.conf.backup.$(date +%Y%m%d_%H%M%S)
        echo "✓ Backed up /etc/resolv.conf"
    fi
    
    # Add Google DNS
    echo "nameserver 8.8.8.8" > /etc/resolv.conf
    echo "nameserver 8.8.4.4" >> /etc/resolv.conf
    echo "nameserver 1.1.1.1" >> /etc/resolv.conf
    
    # If systemd-resolved exists, configure it
    if systemctl is-active --quiet systemd-resolved 2>/dev/null; then
        echo "Configuring systemd-resolved..."
        mkdir -p /etc/systemd/resolved.conf.d
        cat > /etc/systemd/resolved.conf.d/dns_servers.conf <<EOF
[Resolve]
DNS=8.8.8.8 8.8.4.4 1.1.1.1
FallbackDNS=1.1.1.1
EOF
        systemctl restart systemd-resolved 2>/dev/null || true
    fi
    
    echo "✓ DNS configured with Google DNS (8.8.8.8, 8.8.4.4) and Cloudflare DNS (1.1.1.1)"
    echo ""
    
    # Wait a moment for DNS to update
    sleep 2
    
    # Test again
    echo "Testing DNS again..."
    if nslookup github.com >/dev/null 2>&1; then
        echo "✓ DNS is now working"
        DNS_WORKING=true
    else
        echo "⚠ DNS still not working, but continuing..."
    fi
    echo ""
fi

# Step 4: Try to pull from git
if [ "$DNS_WORKING" = true ]; then
    echo "Step 4: Pulling from git..."
    cd "$(dirname "$0")" || cd ~ || exit 1
    
    # Get current branch
    CURRENT_BRANCH=$(git branch --show-current 2>/dev/null || echo "adnan-dev")
    
    echo "Current branch: $CURRENT_BRANCH"
    echo "Pulling from origin/$CURRENT_BRANCH..."
    
    if git pull origin "$CURRENT_BRANCH" 2>&1; then
        echo ""
        echo "✓ Successfully pulled from git"
    else
        echo ""
        echo "⚠ Git pull failed, but DNS is working"
        echo "You can try manually: git pull origin $CURRENT_BRANCH"
    fi
else
    echo "Step 4: Skipping git pull (DNS not working)"
    echo ""
    echo "Manual steps to fix DNS:"
    echo "1. Check network connectivity: ping 8.8.8.8"
    echo "2. Check firewall: firewall-cmd --list-all"
    echo "3. Check if DNS port 53 is blocked"
    echo "4. Try: echo 'nameserver 8.8.8.8' | sudo tee /etc/resolv.conf"
fi

echo ""
echo "=========================================="
echo "Summary:"
echo "=========================================="
echo "DNS Status: $([ "$DNS_WORKING" = true ] && echo "✓ Working" || echo "✗ Not Working")"
echo "Git Status: $([ "$DNS_WORKING" = true ] && echo "Attempted" || echo "Skipped")"
echo ""
echo "Current DNS servers:"
cat /etc/resolv.conf | grep nameserver || echo "No nameservers found"
echo ""

