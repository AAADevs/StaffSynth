#!/bin/bash

# Complete Production Setup Script for Hostinger
# Run this script on your Hostinger server: bash hostinger-production-setup.sh

set -e

PROJECT_DIR="/var/www/staffsynth"
cd "$PROJECT_DIR"

echo "========================================="
echo "StaffSynth Production Setup"
echo "========================================="
echo ""

# 1. Backup existing .env if it exists
echo "1. Setting up environment file..."
if [ -f ".env" ]; then
    echo "   Backing up existing .env file..."
    cp .env .env.backup.$(date +%Y%m%d_%H%M%S)
    echo "   ✓ Existing .env backed up"
fi

# Create .env file
if [ ! -f ".env" ]; then
    echo "   Creating .env file..."
    cat > .env << 'ENVEOF'
NODE_ENV=production
PORT=3000

# Security - GENERATE A RANDOM STRING FOR THIS!
SESSION_SECRET=CHANGE_ME_TO_RANDOM_STRING

# Database
# MongoDB Atlas (Cloud) - Recommended for production
MONGODB_URI=mongodb://adnandawoodkhan_db_user:s7ILlZlEpfmJLgSl@ac-0gqb4jv-shard-00-00.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-01.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-02.du8w5uq.mongodb.net:27017/staffsynth?replicaSet=atlas-2n03g4-shard-0&authSource=admin&tls=true&retryWrites=true&w=majority
export MONGODB_URI_NOSRV="mongodb://adnandawoodkhan_db_user:s7ILlZlEpfmJLgSl@ac-0gqb4jv-shard-00-00.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-01.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-02.du8w5uq.mongodb.net:27017/staffsynth?replicaSet=atlas-2n03g4-shard-0&authSource=admin&tls=true&retryWrites=true&w=majority"

# Integrations (optional)
WHATSAPP_ACCESS_TOKEN=
WHATSAPP_PHONE_NUMBER_ID=
WHATSAPP_BUSINESS_ACCOUNT_ID=
WHATSAPP_WEBHOOK_VERIFY_TOKEN=
BIOMETRIC_DEVICE_IP=
BIOMETRIC_DEVICE_PORT=4370
BIOMETRIC_DEVICE_TYPE=GENERIC

# Object storage paths
PUBLIC_OBJECT_SEARCH_PATHS=public/uploads
PRIVATE_OBJECT_DIR=private

# Email Configuration (Hostinger SMTP)
SMTP_HOST=smtp.hostinger.com
SMTP_PORT=465
SMTP_USER=info@staffsynth.com
SMTP_PASSWORD=Sailontheboat?4345@
SMTP_FROM=noreply@staffsynth.com

# Application URL - UPDATE WITH YOUR DOMAIN!
BASE_URL=http://yourdomain.com
APP_URL=http://yourdomain.com
ENVEOF
    echo "   ✓ Created basic .env file"
fi
echo ""

# 2. Generate a secure SESSION_SECRET if not already set
echo "2. Generating secure SESSION_SECRET..."
if grep -q "SESSION_SECRET=CHANGE_ME" .env || grep -q "SESSION_SECRET=change-me" .env; then
    if command -v openssl &> /dev/null; then
        NEW_SECRET=$(openssl rand -base64 32 | tr -d '\n')
        # Escape special characters for sed
        ESCAPED_SECRET=$(echo "$NEW_SECRET" | sed 's/[[\.*^$()+?{|]/\\&/g')
        sed -i "s/SESSION_SECRET=.*/SESSION_SECRET=$ESCAPED_SECRET/" .env
        echo "   ✓ Generated secure SESSION_SECRET"
    else
        echo "   ⚠ openssl not found. Please manually set SESSION_SECRET in .env"
    fi
else
    echo "   ✓ SESSION_SECRET already configured"
fi
echo ""

# 3. Build the application
echo "3. Building application for production..."
if npm run build; then
    echo "   ✓ Build completed successfully"
else
    echo "   ✗ Build failed. Please check the errors above."
    exit 1
fi
echo ""

# 4. Install PM2 globally (if not installed)
echo "4. Setting up PM2 process manager..."
if ! command -v pm2 &> /dev/null; then
    echo "   Installing PM2..."
    npm install -g pm2
    echo "   ✓ PM2 installed: $(pm2 --version)"
else
    echo "   ✓ PM2 is already installed: $(pm2 --version)"
fi
echo ""

# 5. Create PM2 ecosystem file
echo "5. Creating PM2 ecosystem configuration..."
cat > ecosystem.config.cjs << 'PM2EOF'
const path = require('path');

module.exports = {
  apps: [{
    name: 'staffsynth',
    script: path.join(__dirname, 'dist', 'index.js'),
    cwd: __dirname,
    instances: 1,
    exec_mode: 'fork',
    env: {
      NODE_ENV: 'production',
      PORT: 3000
    },
    error_file: path.join(__dirname, 'logs', 'pm2-error.log'),
    out_file: path.join(__dirname, 'logs', 'pm2-out.log'),
    log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
    merge_logs: true,
    autorestart: true,
    watch: false,
    max_memory_restart: '1G',
    node_args: '--max-old-space-size=1024'
  }]
};
PM2EOF
echo "   ✓ Created ecosystem.config.cjs"
echo ""

# 6. Create logs directory
echo "6. Creating logs directory..."
mkdir -p logs
echo "   ✓ Logs directory created"
echo ""

# 7. Stop existing PM2 process if running
echo "7. Managing PM2 process..."
if pm2 list | grep -q "staffsynth"; then
    echo "   Stopping existing staffsynth process..."
    pm2 stop staffsynth || true
    pm2 delete staffsynth || true
    echo "   ✓ Existing process stopped"
fi

# Start application with PM2
echo "   Starting application with PM2..."
pm2 start ecosystem.config.cjs
pm2 save
echo "   ✓ Application started with PM2"
echo "   ✓ PM2 configuration saved"
echo ""

# 8. Set up PM2 startup script
echo "8. Setting up PM2 startup script..."
STARTUP_CMD=$(pm2 startup | grep -E "sudo|pm2" | tail -1)
if [ ! -z "$STARTUP_CMD" ]; then
    echo "   Run this command to enable PM2 on system startup:"
    echo "   $STARTUP_CMD"
    echo ""
    echo "   ⚠ You may need to run this manually as it requires sudo"
fi
echo ""

# 9. Show status
echo "9. Application status:"
pm2 status
echo ""

# 10. Show logs location
echo "10. Logs:"
echo "   Application logs: pm2 logs staffsynth"
echo "   Error logs: tail -f $PROJECT_DIR/logs/pm2-error.log"
echo "   Output logs: tail -f $PROJECT_DIR/logs/pm2-out.log"
echo ""

echo "========================================="
echo "Setup Complete!"
echo "========================================="
echo ""
echo "⚠ IMPORTANT: Edit .env file with your production settings!"
echo "   nano $PROJECT_DIR/.env"
echo ""
echo "Required updates in .env:"
echo "  - BASE_URL and APP_URL: Set to your domain"
echo "  - MONGODB_URI: Configure your MongoDB connection"
echo "  - SMTP_*: Configure your email service"
echo ""
echo "After updating .env, restart the application:"
echo "  pm2 restart staffsynth"
echo ""
echo "Useful PM2 commands:"
echo "  pm2 status              - Check application status"
echo "  pm2 logs staffsynth     - View application logs"
echo "  pm2 restart staffsynth  - Restart the application"
echo "  pm2 stop staffsynth     - Stop the application"
echo "  pm2 monit               - Monitor application resources"
echo ""
echo "Test your application:"
echo "  http://$(hostname -I | awk '{print $1}'):3000"
echo "  or"
echo "  http://your-domain.com:3000"
echo ""
