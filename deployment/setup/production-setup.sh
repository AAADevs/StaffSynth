#!/bin/bash

# Production Setup Script for Hostinger
# Run this on your Hostinger server after npm install

set -e

PROJECT_DIR="/var/www/staffsynth"
cd "$PROJECT_DIR"

echo "========================================="
echo "Production Setup for StaffSynth"
echo "========================================="
echo ""

# 1. Create .env file if it doesn't exist
echo "1. Setting up environment file..."
if [ ! -f ".env" ]; then
    echo "   Creating .env file..."
    cat > .env << 'EOF'
NODE_ENV=production
PORT=3000

# Security - CHANGE THIS!
SESSION_SECRET=CHANGE_ME_TO_RANDOM_STRING

# Database
# MongoDB Atlas (Cloud) - Recommended for production
MONGODB_URI=mongodb://adnandawoodkhan_db_user:s7ILlZlEpfmJLgSl@ac-0gqb4jv-shard-00-00.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-01.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-02.du8w5uq.mongodb.net:27017/staffsynth?replicaSet=atlas-2n03g4-shard-0&authSource=admin&tls=true&retryWrites=true&w=majority
export MONGODB_URI_NOSRV="mongodb://adnandawoodkhan_db_user:s7ILlZlEpfmJLgSl@ac-0gqb4jv-shard-00-00.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-01.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-02.du8w5uq.mongodb.net:27017/staffsynth?replicaSet=atlas-2n03g4-shard-0&authSource=admin&tls=true&retryWrites=true&w=majority"

# Email Configuration (Hostinger SMTP)
SMTP_HOST=smtp.hostinger.com
SMTP_PORT=465
SMTP_USER=info@staffsynth.com
SMTP_PASSWORD=Sailontheboat?4345@
SMTP_FROM=noreply@staffsynth.com

# Application URL - UPDATE WITH YOUR DOMAIN
BASE_URL=http://yourdomain.com
APP_URL=http://yourdomain.com
EOF
        echo "   ✓ Created basic .env file"
    fi
    echo ""
    echo "   ⚠ IMPORTANT: Edit .env file with your production settings!"
    echo "   Run: nano $PROJECT_DIR/.env"
    echo ""
    read -p "   Press Enter after you've configured .env file..."
else
    echo "   ✓ .env file already exists"
fi
echo ""

# 2. Build the application
echo "2. Building application for production..."
npm run build
if [ $? -eq 0 ]; then
    echo "   ✓ Build completed successfully"
else
    echo "   ✗ Build failed. Please check the errors above."
    exit 1
fi
echo ""

# 3. Install PM2 globally (if not installed)
echo "3. Setting up PM2 process manager..."
if ! command -v pm2 &> /dev/null; then
    echo "   Installing PM2..."
    npm install -g pm2
    echo "   ✓ PM2 installed"
else
    echo "   ✓ PM2 is already installed: $(pm2 --version)"
fi
echo ""

# 4. Create PM2 ecosystem file
echo "4. Creating PM2 ecosystem configuration..."
cat > ecosystem.config.js << 'EOF'
module.exports = {
  apps: [{
    name: 'staffsynth',
    script: './dist/index.js',
    instances: 1,
    exec_mode: 'fork',
    env: {
      NODE_ENV: 'production',
      PORT: 3000
    },
    error_file: './logs/pm2-error.log',
    out_file: './logs/pm2-out.log',
    log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
    merge_logs: true,
    autorestart: true,
    watch: false,
    max_memory_restart: '1G',
    node_args: '--max-old-space-size=1024'
  }]
};
EOF
echo "   ✓ Created ecosystem.config.js"
echo ""

# 5. Create logs directory
echo "5. Creating logs directory..."
mkdir -p logs
echo "   ✓ Logs directory created"
echo ""

# 6. Start application with PM2
echo "6. Starting application with PM2..."
pm2 start ecosystem.config.js
pm2 save
pm2 startup
echo ""
echo "   ✓ Application started with PM2"
echo "   ✓ PM2 configuration saved"
echo ""

# 7. Show status
echo "7. Application status:"
pm2 status
echo ""

echo "========================================="
echo "Setup Complete!"
echo "========================================="
echo ""
echo "Your application is now running with PM2!"
echo ""
echo "Useful PM2 commands:"
echo "  pm2 status          - Check application status"
echo "  pm2 logs            - View application logs"
echo "  pm2 restart staffsynth - Restart the application"
echo "  pm2 stop staffsynth    - Stop the application"
echo "  pm2 delete staffsynth  - Remove from PM2"
echo ""
echo "Next steps:"
echo "1. Configure your web server (nginx/apache) to proxy to port 3000"
echo "2. Set up SSL certificate (Let's Encrypt)"
echo "3. Configure firewall to allow port 3000 (if needed)"
echo "4. Test your application at: http://your-server-ip:3000"
echo ""

