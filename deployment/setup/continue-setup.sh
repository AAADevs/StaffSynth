#!/bin/bash

# Continuation script for Hostinger production setup
# Run this on the server after .env is configured: bash continue-setup.sh

set -e

PROJECT_DIR="/var/www/staffsynth"
cd "$PROJECT_DIR"

echo "========================================="
echo "Continuing Production Setup"
echo "========================================="
echo ""

# 1. Build the application
echo "1. Building application for production..."
if npm run build; then
    echo "   ✓ Build completed successfully"
else
    echo "   ✗ Build failed. Please check the errors above."
    exit 1
fi
echo ""

# 2. Install PM2 globally (if not installed)
echo "2. Setting up PM2 process manager..."
if ! command -v pm2 &> /dev/null; then
    echo "   Installing PM2..."
    npm install -g pm2
    echo "   ✓ PM2 installed: $(pm2 --version)"
else
    echo "   ✓ PM2 is already installed: $(pm2 --version)"
fi
echo ""

# 3. Create PM2 ecosystem file
echo "3. Creating PM2 ecosystem configuration..."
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

# 4. Create logs directory
echo "4. Creating logs directory..."
mkdir -p logs
echo "   ✓ Logs directory created"
echo ""

# 5. Stop existing PM2 process if running
echo "5. Managing PM2 process..."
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

# 6. Set up PM2 startup script
echo "6. Setting up PM2 startup script..."
STARTUP_CMD=$(pm2 startup | grep -E "sudo|pm2" | tail -1)
if [ ! -z "$STARTUP_CMD" ]; then
    echo "   ⚠ Run this command to enable PM2 on system startup:"
    echo "   $STARTUP_CMD"
    echo ""
    echo "   (You may need to run this manually as it requires sudo)"
fi
echo ""

# 7. Show status
echo "7. Application status:"
pm2 status
echo ""

# 8. Show logs location
echo "8. Logs:"
echo "   Application logs: pm2 logs staffsynth"
echo "   Error logs: tail -f $PROJECT_DIR/logs/pm2-error.log"
echo "   Output logs: tail -f $PROJECT_DIR/logs/pm2-out.log"
echo ""

echo "========================================="
echo "Build and PM2 Setup Complete!"
echo "========================================="
echo ""
echo "Your application should now be running on port 3000"
echo ""
echo "Test your application:"
echo "  http://$(hostname -I | awk '{print $1}'):3000"
echo ""
echo "Useful PM2 commands:"
echo "  pm2 status              - Check application status"
echo "  pm2 logs staffsynth     - View application logs"
echo "  pm2 restart staffsynth  - Restart the application"
echo "  pm2 stop staffsynth     - Stop the application"
echo "  pm2 monit               - Monitor application resources"
echo ""
echo "Next step: Configure Nginx web server (optional but recommended)"
echo ""

