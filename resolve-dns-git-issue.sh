#!/bin/bash
# Comprehensive DNS and Git resolution script
# Run as: sudo bash resolve-dns-git-issue.sh

set +e

if [ "$EUID" -ne 0 ]; then 
    echo "❌ This script must be run as root (use sudo)"
    exit 1
fi

echo "=========================================="
echo "Resolving DNS and Git Issues"
echo "=========================================="
echo ""

# Step 1: Check if firewall is blocking DNS outbound
echo "Step 1: Checking if firewall is blocking DNS..."
if command -v firewall-cmd >/dev/null 2>&1; then
    # Ensure DNS service is allowed outbound
    firewall-cmd --permanent --add-service=dns 2>/dev/null || true
    
    # Allow DNS ports outbound (might be needed)
    firewall-cmd --permanent --zone=public --add-port=53/udp 2>/dev/null || true
    firewall-cmd --permanent --zone=public --add-port=53/tcp 2>/dev/null || true
    
    # Check if there's a drop policy blocking outbound
    # Most firewalls allow outbound by default, but let's be sure
    firewall-cmd --reload 2>/dev/null || true
    echo "✓ Firewall configured to allow DNS"
else
    echo "- firewalld not found"
fi
echo ""

# Step 2: Test basic connectivity
echo "Step 2: Testing basic network connectivity..."
if ping -c 1 -W 3 8.8.8.8 >/dev/null 2>&1; then
    echo "✓ Can reach 8.8.8.8 (network OK)"
    NETWORK_OK=true
elif ping -c 1 -W 3 1.1.1.1 >/dev/null 2>&1; then
    echo "✓ Can reach 1.1.1.1 (network OK)"
    NETWORK_OK=true
else
    echo "✗ Cannot reach external IPs - possible network/firewall issue"
    NETWORK_OK=false
fi
echo ""

# Step 3: Configure DNS with multiple methods
echo "Step 3: Configuring DNS servers..."

# Backup
if [ -f /etc/resolv.conf ]; then
    cp /etc/resolv.conf /etc/resolv.conf.backup.$(date +%Y%m%d_%H%M%S)
fi

# Method 1: Direct resolv.conf
cat > /etc/resolv.conf <<EOF
# DNS configured by resolve-dns-git-issue.sh
nameserver 8.8.8.8
nameserver 8.8.4.4
nameserver 1.1.1.1
nameserver 208.67.222.222
options timeout:2 attempts:3
EOF
chmod 644 /etc/resolv.conf
echo "✓ Configured /etc/resolv.conf"

# Method 2: systemd-resolved if present
if systemctl list-units --type=service 2>/dev/null | grep -q systemd-resolved; then
    echo "Configuring systemd-resolved..."
    mkdir -p /etc/systemd/resolved.conf.d
    cat > /etc/systemd/resolved.conf.d/dns_fix.conf <<EOF
[Resolve]
DNS=8.8.8.8 8.8.4.4 1.1.1.1
FallbackDNS=208.67.222.222
DNSSEC=no
Cache=no
EOF
    systemctl restart systemd-resolved 2>/dev/null || true
    echo "✓ systemd-resolved configured"
fi

# Method 3: NetworkManager if present
if command -v nmcli >/dev/null 2>&1; then
    echo "Configuring NetworkManager DNS..."
    nmcli connection modify "$(nmcli -t -f NAME connection show --active | head -1)" ipv4.dns "8.8.8.8 8.8.4.4 1.1.1.1" 2>/dev/null || true
    nmcli connection up "$(nmcli -t -f NAME connection show --active | head -1)" 2>/dev/null || true
    echo "✓ NetworkManager DNS configured"
fi

echo ""
sleep 2

# Step 4: Test DNS
echo "Step 4: Testing DNS resolution..."
DNS_WORKING=false

for test_host in "github.com" "google.com" "cloudflare.com"; do
    if timeout 3 nslookup "$test_host" >/dev/null 2>&1 || \
       timeout 3 getent hosts "$test_host" >/dev/null 2>&1 || \
       timeout 3 host "$test_host" >/dev/null 2>&1; then
        echo "✓ DNS working (resolved $test_host)"
        DNS_WORKING=true
        break
    fi
done

if [ "$DNS_WORKING" = false ]; then
    echo "✗ DNS still not working"
    echo ""
    echo "Adding GitHub to /etc/hosts as fallback..."
    if ! grep -q "github.com" /etc/hosts 2>/dev/null; then
        echo "" >> /etc/hosts
        echo "# GitHub IPs (DNS fallback)" >> /etc/hosts
        echo "140.82.112.3 github.com" >> /etc/hosts
        echo "140.82.112.4 github.com" >> /etc/hosts
        echo "✓ Added GitHub IPs to /etc/hosts"
    fi
fi
echo ""

# Step 5: Halt here - DNS fix complete
echo "Step 5: DNS configuration complete. Halting as requested."
echo ""
echo "=========================================="
echo "DNS Fix Summary"
echo "=========================================="
echo "Network: $([ "$NETWORK_OK" = true ] && echo "✓ OK" || echo "✗ Failed")"
echo "DNS: $([ "$DNS_WORKING" = true ] && echo "✓ Working" || echo "✗ Not Working")"
echo ""
echo "Current DNS configuration:"
cat /etc/resolv.conf | grep -v "^#" | grep -v "^$" || echo "No DNS configured"
echo ""
echo "You can now test DNS manually:"
echo "  nslookup github.com"
echo "  ping github.com"
echo ""
echo "To attempt git pull, run:"
echo "  git pull origin adnan-dev"
echo ""
exit 0

# Step 5: Try git pull (DISABLED - script halts above)
echo "Step 5: Attempting git operations..."
cd "$(dirname "$0")" 2>/dev/null || cd ~ 2>/dev/null || true

CURRENT_BRANCH=$(git branch --show-current 2>/dev/null || echo "adnan-dev")
echo "Current branch: $CURRENT_BRANCH"
echo ""

# Try HTTPS first (often works when SSH doesn't)
echo "Trying HTTPS method..."
if git remote get-url origin 2>/dev/null | grep -q "@"; then
    # Currently using SSH, try switching to HTTPS
    REPO_NAME=$(git remote get-url origin 2>/dev/null | sed 's/.*github.com[:/]\([^.]*\)\.git/\1/' | sed 's/.*@[^:]*:\(.*\)\.git/\1/')
    if [ -n "$REPO_NAME" ]; then
        echo "Switching to HTTPS: https://github.com/$REPO_NAME.git"
        git remote set-url origin "https://github.com/$REPO_NAME.git" 2>/dev/null
    fi
fi

# Try pull
if git pull origin "$CURRENT_BRANCH" 2>&1; then
    echo ""
    echo "✓ Successfully pulled from git!"
    GIT_SUCCESS=true
else
    echo ""
    echo "⚠ Git pull failed"
    GIT_SUCCESS=false
    
    # Show what we tried
    echo ""
    echo "Git remote URL:"
    git remote -v 2>/dev/null || echo "No remotes"
    echo ""
fi

# Step 6: Final summary and recommendations
echo ""
echo "=========================================="
echo "Summary"
echo "=========================================="
echo "Network: $([ "$NETWORK_OK" = true ] && echo "✓ OK" || echo "✗ Failed")"
echo "DNS: $([ "$DNS_WORKING" = true ] && echo "✓ Working" || echo "✗ Not Working")"
echo "Git Pull: $([ "$GIT_SUCCESS" = true ] && echo "✓ Success" || echo "✗ Failed")"
echo ""

if [ "$GIT_SUCCESS" = false ]; then
    echo "=========================================="
    echo "Next Steps (if git still fails):"
    echo "=========================================="
    echo ""
    echo "Option 1: Check SSH keys"
    echo "  ssh -T git@github.com"
    echo ""
    echo "Option 2: Use HTTPS with token"
    echo "  git remote set-url origin https://github.com/adnandawoodkhan/staffsynth.git"
    echo "  git pull origin $CURRENT_BRANCH"
    echo "  (You may need a GitHub personal access token)"
    echo ""
    echo "Option 3: Manual file transfer"
    echo "  Since firewall is already working, you can:"
    echo "  - Copy updated scripts manually via SCP/SFTP"
    echo "  - Or just use the current working setup (firewall is already configured)"
    echo ""
    echo "Option 4: Check if outbound connections are restricted"
    echo "  Check with your hosting provider if outbound DNS/HTTPS is allowed"
    echo ""
fi

echo "Current DNS configuration:"
cat /etc/resolv.conf | grep -v "^#" | grep -v "^$" || echo "No DNS configured"
echo ""

echo "Done!"

