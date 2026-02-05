#!/bin/bash

# Script to update server .env file to use MongoDB Atlas and Hostinger SMTP
# Run this on your Hostinger server

echo "========================================="
echo "Updating Server .env to Atlas & Hostinger"
echo "========================================="
echo ""

cd /var/www/staffsynth

# Backup current .env
echo "1. Backing up current .env..."
cp .env .env.backup.$(date +%Y%m%d_%H%M%S)
echo "   ✓ Backup created"
echo ""

# Update MONGODB_URI to Atlas
echo "2. Updating MONGODB_URI to Atlas..."
if grep -q "^MONGODB_URI=" .env; then
    sed -i 's|^MONGODB_URI=.*|MONGODB_URI=mongodb://adnandawoodkhan_db_user:s7ILlZlEpfmJLgSl@ac-0gqb4jv-shard-00-00.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-01.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-02.du8w5uq.mongodb.net:27017/staffsynth?replicaSet=atlas-2n03g4-shard-0\&authSource=admin\&tls=true\&retryWrites=true\&w=majority|' .env
    echo "   ✓ MONGODB_URI updated to Atlas"
else
    echo "   MONGODB_URI=mongodb://adnandawoodkhan_db_user:s7ILlZlEpfmJLgSl@ac-0gqb4jv-shard-00-00.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-01.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-02.du8w5uq.mongodb.net:27017/staffsynth?replicaSet=atlas-2n03g4-shard-0&authSource=admin&tls=true&retryWrites=true&w=majority" >> .env
    echo "   ✓ MONGODB_URI added"
fi
echo ""

# Update SMTP settings to Hostinger
echo "3. Updating SMTP settings to Hostinger..."
if grep -q "^SMTP_HOST=" .env; then
    sed -i 's|^SMTP_HOST=.*|SMTP_HOST=smtp.hostinger.com|' .env
    echo "   ✓ SMTP_HOST updated"
else
    echo "SMTP_HOST=smtp.hostinger.com" >> .env
    echo "   ✓ SMTP_HOST added"
fi

if grep -q "^SMTP_PORT=" .env; then
    sed -i 's|^SMTP_PORT=.*|SMTP_PORT=465|' .env
    echo "   ✓ SMTP_PORT updated"
else
    echo "SMTP_PORT=465" >> .env
    echo "   ✓ SMTP_PORT added"
fi

if grep -q "^SMTP_USER=" .env; then
    sed -i 's|^SMTP_USER=.*|SMTP_USER=info@staffsynth.com|' .env
    echo "   ✓ SMTP_USER updated"
else
    echo "SMTP_USER=info@staffsynth.com" >> .env
    echo "   ✓ SMTP_USER added"
fi

if grep -q "^SMTP_PASSWORD=" .env; then
    sed -i 's|^SMTP_PASSWORD=.*|SMTP_PASSWORD=Sailontheboat?4345@|' .env
    echo "   ✓ SMTP_PASSWORD updated"
else
    echo "SMTP_PASSWORD=Sailontheboat?4345@" >> .env
    echo "   ✓ SMTP_PASSWORD added"
fi

if grep -q "^SMTP_FROM=" .env; then
    sed -i 's|^SMTP_FROM=.*|SMTP_FROM=noreply@staffsynth.com|' .env
    echo "   ✓ SMTP_FROM updated"
else
    echo "SMTP_FROM=noreply@staffsynth.com" >> .env
    echo "   ✓ SMTP_FROM added"
fi
echo ""

# Verify changes
echo "4. Verifying changes..."
echo "   MONGODB_URI:"
grep "^MONGODB_URI=" .env | sed 's|://[^:]*:[^@]*@|://****:****@|'
echo ""
echo "   SMTP Settings:"
grep "^SMTP_" .env
echo ""

echo "========================================="
echo "Update Complete!"
echo "========================================="
echo ""
echo "Next: Restart PM2 to apply changes"
echo "  pm2 restart staffsynth"
echo "  pm2 logs staffsynth --lines 20"
echo ""

