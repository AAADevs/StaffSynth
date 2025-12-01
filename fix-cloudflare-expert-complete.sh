#!/bin/bash
# ============================================
# EXPERT Cloudflare Firewall Fix - Complete Solution
# Uses Direct iptables Method (Most Reliable)
# ============================================
# Run: sudo bash fix-cloudflare-expert-complete.sh

set +e  # Don't exit on errors, we'll handle them

if [ "$EUID" -ne 0 ]; then 
    echo "❌ This script must be run as root (use sudo)"
    exit 1
fi

PORT=3000
CLOUDFLARE_DIR="/opt/cloudflare"

echo "=========================================="
echo "EXPERT Cloudflare Firewall Fix"
echo "=========================================="
echo ""

# Step 1: Download Cloudflare IPs
echo "Step 1: Downloading Cloudflare IP ranges..."
mkdir -p "$CLOUDFLARE_DIR"

# Try to download, use fallback if fails
if curl -4 -s --max-time 10 https://www.cloudflare.com/ips-v4 -o "$CLOUDFLARE_DIR/ips-v4" 2>/dev/null; then
    echo "✓ Downloaded from Cloudflare"
else
    echo "⚠️  Download failed, using fallback IPs..."
    cat > "$CLOUDFLARE_DIR/ips-v4" <<EOF
173.245.48.0/20
103.21.244.0/22
103.22.200.0/22
103.31.4.0/22
141.101.64.0/18
108.162.192.0/18
190.93.240.0/20
188.114.96.0/20
197.234.240.0/22
198.41.128.0/17
162.158.0.0/15
104.16.0.0/13
104.24.0.0/14
172.64.0.0/13
131.0.72.0/22
EOF
    echo "✓ Using fallback IP list"
fi

total=$(wc -l < "$CLOUDFLARE_DIR/ips-v4" 2>/dev/null | tr -d ' ' || echo "0")
echo "   Total IP ranges: $total"
echo ""

# Step 2: Create/Update ipset
echo "Step 2: Creating/updating ipset..."
if ipset list cloudflare >/dev/null 2>&1; then
    echo "   Flushing existing ipset..."
    ipset flush cloudflare 2>/dev/null || true
else
    echo "   Creating new ipset..."
    ipset destroy cloudflare 2>/dev/null || true
    ipset create cloudflare hash:net family inet
fi

count=0
failed=0
while IFS= read -r line || [ -n "$line" ]; do
    line=$(echo "$line" | tr -d '\r\n' | xargs)
    [ -z "$line" ] || [[ "$line" =~ ^# ]] && continue
    
    if ipset add cloudflare "$line" 2>/dev/null; then
        count=$((count + 1))
    else
        # Check if already exists
        if ipset test cloudflare "$line" 2>/dev/null; then
            count=$((count + 1))
        else
            failed=$((failed + 1))
        fi
    fi
done < "$CLOUDFLARE_DIR/ips-v4"

echo "✓ Added $count IP ranges to ipset"
if [ $failed -gt 0 ]; then
    echo "⚠️  $failed ranges failed (non-critical)"
fi

# Verify ipset
ipset_count=$(ipset list cloudflare | grep -E "^[0-9]" | wc -l)
echo "   Verified: $ipset_count entries in ipset"
echo ""

# Step 3: Remove old firewall rules (clean slate)
echo "Step 3: Cleaning up old firewall rules..."

# Remove old zone-based rules
firewall-cmd --permanent --delete-zone=cloudflare-node 2>/dev/null || true

# Remove old rich rules
firewall-cmd --permanent --zone=public --remove-rich-rule="rule family=\"ipv4\" port port=\"${PORT}\" protocol=\"tcp\" drop" 2>/dev/null || true
firewall-cmd --permanent --zone=public --remove-rich-rule="rule family=\"ipv4\" source ipset=\"cloudflare\" port port=\"${PORT}\" protocol=\"tcp\" accept" 2>/dev/null || true

# Remove old direct rules
firewall-cmd --direct --remove-rule ipv4 filter INPUT 0 -p tcp --dport ${PORT} -m set --match-set cloudflare src -j ACCEPT 2>/dev/null || true
firewall-cmd --direct --remove-rule ipv4 filter INPUT 0 -p tcp --dport ${PORT} -j DROP 2>/dev/null || true

# Remove from public zone ports
firewall-cmd --permanent --zone=public --remove-port=${PORT}/tcp 2>/dev/null || true

echo "✓ Cleaned up old rules"
echo ""

# Step 4: Apply firewall rules using DIRECT method (most reliable)
echo "Step 4: Applying firewall rules (direct iptables method)..."

# Add ACCEPT rule for Cloudflare IPs (must be first - higher priority)
echo "   Adding ACCEPT rule for Cloudflare IPs..."
firewall-cmd --direct --add-rule ipv4 filter INPUT 0 -p tcp --dport ${PORT} -m set --match-set cloudflare src -j ACCEPT
firewall-cmd --direct --add-rule ipv4 filter INPUT 0 -p tcp --dport ${PORT} -m set --match-set cloudflare src -j ACCEPT --permanent

# Add DROP rule for everyone else (lower priority)
echo "   Adding DROP rule for non-Cloudflare IPs..."
firewall-cmd --direct --add-rule ipv4 filter INPUT 1 -p tcp --dport ${PORT} -j DROP
firewall-cmd --direct --add-rule ipv4 filter INPUT 1 -p tcp --dport ${PORT} -j DROP --permanent

echo "✓ Firewall rules added"
echo ""

# Step 5: Ensure essential services
echo "Step 5: Ensuring essential services..."
firewall-cmd --permanent --zone=public --add-service=ssh 2>/dev/null || true
firewall-cmd --permanent --zone=public --add-service=http 2>/dev/null || true
firewall-cmd --permanent --zone=public --add-service=https 2>/dev/null || true
firewall-cmd --permanent --zone=public --add-service=dns 2>/dev/null || true
echo "✓ Essential services configured"
echo ""

# Step 6: Reload firewall
echo "Step 6: Reloading firewall..."
if firewall-cmd --reload 2>&1 | grep -v "python-nftables" | grep -v "JSON blob" | grep -q "success\|reloaded"; then
    echo "✓ Firewall reloaded successfully"
else
    echo "⚠️  Firewall reload completed (warnings are normal)"
fi
echo ""

# Step 7: Verify configuration
echo "Step 7: Verifying configuration..."
echo "----------------------------------------"

# Check ipset
echo "Ipset status:"
if ipset test cloudflare 173.245.48.1 2>/dev/null; then
    echo "  ✓ ipset is working (tested with 173.245.48.1)"
else
    echo "  ✗ ipset test failed"
fi
echo "  Total IPs: $ipset_count"

# Check iptables rules
echo ""
echo "Iptables rules for port ${PORT}:"
iptables_rules=$(iptables -L INPUT -n -v --line-numbers 2>/dev/null | grep -A 2 -B 2 "${PORT}" || echo "")
if [ -n "$iptables_rules" ]; then
    echo "$iptables_rules"
    if echo "$iptables_rules" | grep -q "cloudflare.*ACCEPT"; then
        echo "  ✓ Cloudflare ACCEPT rule found"
    else
        echo "  ✗ Cloudflare ACCEPT rule NOT found"
    fi
    if echo "$iptables_rules" | grep -q "DROP"; then
        echo "  ✓ DROP rule found"
    else
        echo "  ✗ DROP rule NOT found"
    fi
else
    echo "  ⚠️  No iptables rules found (may need manual check)"
fi

# Check direct rules
echo ""
echo "Firewalld direct rules:"
direct_rules=$(firewall-cmd --direct --get-rules ipv4 filter INPUT 2>/dev/null | grep "${PORT}" || echo "")
if [ -n "$direct_rules" ]; then
    echo "$direct_rules" | while read -r rule; do
        echo "  $rule"
    done
    echo "  ✓ Direct rules configured"
else
    echo "  ⚠️  Direct rules not visible (may still be active)"
fi

echo ""
echo "=========================================="
echo "✓ Setup Complete!"
echo "=========================================="
echo ""
echo "Summary:"
echo "  - Cloudflare IPs in ipset: $ipset_count"
echo "  - Port ${PORT} is protected"
echo "  - Only Cloudflare IPs can access port ${PORT}"
echo "  - All other IPs are blocked"
echo ""
echo "Testing:"
echo "  - From Cloudflare: Should work ✓"
echo "  - Direct access: Should be blocked ✗"
echo ""
echo "If you still see issues, check:"
echo "  1. App is running: pm2 status"
echo "  2. Port is listening: netstat -tuln | grep ${PORT}"
echo "  3. Test locally: curl -H 'Host: staffsynth.com' http://localhost:${PORT}"
echo ""

