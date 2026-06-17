#!/bin/bash
# Comprehensive DNS fix and git pull script
# Run as: sudo bash fix-dns-complete.sh

set +e  # Don't exit on errors

if [ "$EUID" -ne 0 ]; then 
    echo "❌ This script must be run as root (use sudo)"
    exit 1
fi

echo "=========================================="
echo "Comprehensive DNS Fix and Git Pull"
echo "=========================================="
echo ""

# Step 1: Check network connectivity
echo "Step 1: Checking network connectivity..."
if ping -c 1 -W 2 8.8.8.8 >/dev/null 2>&1; then
    echo "✓ Can reach 8.8.8.8 (Google DNS)"
    NETWORK_OK=true
else
    echo "✗ Cannot reach 8.8.8.8 - network issue"
    NETWORK_OK=false
fi
echo ""

# Step 2: Check and fix firewall for DNS
echo "Step 2: Checking firewall for DNS (port 53)..."
if command -v firewall-cmd >/dev/null 2>&1; then
    # Allow DNS in firewall
    firewall-cmd --permanent --add-service=dns 2>/dev/null || true
    firewall-cmd --permanent --zone=public --add-port=53/udp 2>/dev/null || true
    firewall-cmd --permanent --zone=public --add-port=53/tcp 2>/dev/null || true
    firewall-cmd --reload 2>/dev/null || true
    echo "✓ Firewall configured for DNS"
else
    echo "- firewalld not found, skipping firewall config"
fi
echo ""

# Step 3: Backup and configure DNS
echo "Step 3: Configuring DNS servers..."
if [ -f /etc/resolv.conf ]; then
    cp /etc/resolv.conf /etc/resolv.conf.backup.$(date +%Y%m%d_%H%M%S)
    echo "✓ Backed up /etc/resolv.conf"
fi

# Try multiple DNS configurations
cat > /etc/resolv.conf <<EOF
# DNS servers configured by fix-dns-complete.sh
nameserver 8.8.8.8
nameserver 8.8.4.4
nameserver 1.1.1.1
nameserver 208.67.222.222
EOF

echo "✓ Configured DNS servers:"
cat /etc/resolv.conf
echo ""

# Step 4: Handle systemd-resolved if present
if systemctl is-active --quiet systemd-resolved 2>/dev/null; then
    echo "Step 4: Configuring systemd-resolved..."
    mkdir -p /etc/systemd/resolved.conf.d
    cat > /etc/systemd/resolved.conf.d/dns_servers.conf <<EOF
[Resolve]
DNS=8.8.8.8 8.8.4.4 1.1.1.1
FallbackDNS=208.67.222.222
DNSSEC=no
EOF
    systemctl restart systemd-resolved 2>/dev/null || true
    echo "✓ systemd-resolved configured"
    echo ""
fi

# Step 5: Wait and test DNS
echo "Step 5: Testing DNS resolution..."
sleep 3

DNS_WORKING=false
for dns_test in "github.com" "google.com" "cloudflare.com"; do
    if nslookup "$dns_test" >/dev/null 2>&1 || getent hosts "$dns_test" >/dev/null 2>&1; then
        echo "✓ DNS working (resolved $dns_test)"
        DNS_WORKING=true
        break
    fi
done

if [ "$DNS_WORKING" = false ]; then
    echo "✗ DNS still not working"
    echo ""
    echo "Trying alternative method: using /etc/hosts..."
    
    # Add github.com to hosts file as fallback
    if ! grep -q "github.com" /etc/hosts 2>/dev/null; then
        echo "# GitHub IPs (fallback if DNS fails)" >> /etc/hosts
        echo "140.82.112.3 github.com" >> /etc/hosts
        echo "140.82.112.4 github.com" >> /etc/hosts
        echo "✓ Added github.com to /etc/hosts"
    fi
    echo ""
fi

# Step 6: Try git pull
echo "Step 6: Attempting git pull..."
cd "$(dirname "$0")" 2>/dev/null || cd ~ 2>/dev/null || true

CURRENT_BRANCH=$(git branch --show-current 2>/dev/null || echo "adnan-dev")
echo "Current branch: $CURRENT_BRANCH"
echo ""

# Try git pull
if git pull origin "$CURRENT_BRANCH" 2>&1; then
    echo ""
    echo "✓ Successfully pulled from git!"
    GIT_SUCCESS=true
else
    echo ""
    echo "⚠ Git pull failed"
    GIT_SUCCESS=false
    
    # Show git remote info
    echo ""
    echo "Git remote information:"
    git remote -v 2>/dev/null || echo "No git remotes found"
    echo ""
    
    # Check if we can reach github via IP
    echo "Testing GitHub connectivity via IP..."
    if ping -c 1 -W 2 140.82.112.3 >/dev/null 2>&1; then
        echo "✓ Can reach GitHub IP (140.82.112.3)"
        echo ""
        echo "Alternative: You can manually update the remote URL to use IP:"
        echo "  git remote set-url origin ssh://git@140.82.112.3/adnandawoodkhan/staffsynth.git"
        echo "  (Note: This may not work if GitHub requires hostname verification)"
    else
        echo "✗ Cannot reach GitHub IP"
    fi
fi

# Step 7: Summary
echo ""
echo "=========================================="
echo "Summary"
echo "=========================================="
echo "Network connectivity: $([ "$NETWORK_OK" = true ] && echo "✓ OK" || echo "✗ Failed")"
echo "DNS resolution: $([ "$DNS_WORKING" = true ] && echo "✓ Working" || echo "✗ Not Working")"
echo "Git pull: $([ "$GIT_SUCCESS" = true ] && echo "✓ Success" || echo "✗ Failed")"
echo ""
echo "Current DNS servers:"
cat /etc/resolv.conf | grep -v "^#" | grep nameserver || echo "No nameservers configured"
echo ""

if [ "$GIT_SUCCESS" = false ]; then
    echo "=========================================="
    echo "Manual Options:"
    echo "=========================================="
    echo "1. Check if SSH keys are configured:"
    echo "   ssh -T git@github.com"
    echo ""
    echo "2. Try using HTTPS instead of SSH:"
    echo "   git remote set-url origin https://github.com/adnandawoodkhan/staffsynth.git"
    echo "   git pull origin $CURRENT_BRANCH"
    echo ""
    echo "3. Check firewall rules:"
    echo "   firewall-cmd --list-all"
    echo ""
    echo "4. Check network connectivity:"
    echo "   ping 8.8.8.8"
    echo "   ping github.com"
    echo ""
fi

echo "Done!"

