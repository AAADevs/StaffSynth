#!/bin/bash

# ============================================
# Quick 523 Error Diagnostic
# ============================================

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../_lib/paths.sh"

PROJECT_DIR="/var/www/staffsynth"
PORT=3000

echo "Quick 523 Diagnostic"
echo "===================="
echo ""

cd "$PROJECT_DIR" 2>/dev/null || { echo "❌ Cannot access $PROJECT_DIR"; exit 1; }

# 1. Is app running?
echo "1. App Status:"
if pm2 list 2>/dev/null | grep -q "staffsynth.*online"; then
    echo "   ✓ Running"
else
    echo "   ❌ NOT running"
fi

# 2. Is port listening?
echo "2. Port $PORT:"
if netstat -tuln 2>/dev/null | grep -q ":${PORT} " || ss -tuln 2>/dev/null | grep -q ":${PORT} "; then
    echo "   ✓ Listening"
else
    echo "   ❌ NOT listening"
fi

# 3. Can we connect locally?
echo "3. Local Connection:"
if curl -m 3 http://localhost:${PORT} > /dev/null 2>&1; then
    echo "   ✓ Works"
else
    echo "   ❌ Fails"
fi

# 4. Firewall (if root)
if [ "$EUID" -eq 0 ]; then
    echo "4. Firewall:"
    if firewall-cmd --zone=cloudflare-node --list-all 2>/dev/null | grep -q "${PORT}/tcp"; then
        echo "   ✓ Configured"
    else
        echo "   ❌ NOT configured"
    fi
fi

echo ""
echo "Run 'bash $ARCHIVE_DIR/fix-cloudflare-523.sh' to auto-fix"

