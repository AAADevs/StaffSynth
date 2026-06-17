#!/bin/bash

# Script to resolve git divergence on server
# Run this on your Hostinger server

echo "========================================="
echo "Resolving Git Divergence"
echo "========================================="
echo ""

cd /var/www/staffsynth

# 1. Check current status
echo "1. Checking git status..."
git status
echo ""

# 2. Stash any local changes to .env (we want to keep server's .env)
echo "2. Stashing local .env changes..."
git stash push -m "Stash server .env file" .env 2>/dev/null || true
echo ""

# 3. Configure git to use merge strategy
echo "3. Configuring git merge strategy..."
git config pull.rebase false
echo ""

# 4. Pull with merge
echo "4. Pulling latest code with merge..."
git pull origin adnan-dev --no-edit
echo ""

# 5. Restore .env from stash if it exists
echo "5. Restoring .env file..."
git stash pop 2>/dev/null || echo "   No .env in stash (this is OK)"
echo ""

# 6. Show final status
echo "6. Final git status:"
git status
echo ""

echo "========================================="
echo "Git divergence resolved!"
echo "========================================="
echo ""
echo "Next steps:"
echo "1. Verify your .env file has correct MONGODB_URI and SMTP settings"
echo "2. Rebuild if needed: npm run build"
echo "3. Restart PM2: pm2 restart staffsynth"
echo ""

