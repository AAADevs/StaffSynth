#!/bin/bash
# ============================================
# StaffSynth Ubuntu 22.04 LTS Setup Script
# Terminal-based setup (No Control Panel)
# ============================================

set -e  # Exit on error

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

PROJECT_DIR="/var/www/staffsynth"
DOMAIN="staffsynth.com"

echo -e "${BLUE}=========================================="
echo "StaffSynth Ubuntu 22.04 LTS Setup"
echo "Terminal-Based Configuration"
echo "==========================================${NC}"
echo ""

# Check if running as root
if [ "$EUID" -eq 0 ]; then 
   echo -e "${YELLOW}⚠️  WARNING: Running as root user.${NC}"
   echo -e "${YELLOW}   For production, it's recommended to use a non-root user with sudo.${NC}"
   echo -e "${YELLOW}   Continuing with root execution...${NC}"
   echo ""
   read -p "Press Enter to continue or Ctrl+C to exit and create a non-root user..."
   # Adjust sudo commands for root execution
   SUDO_CMD=""  # No sudo needed when running as root
else
   SUDO_CMD="sudo"  # Use sudo when running as regular user
fi

# Function to print step headers
print_step() {
    echo -e "${GREEN}Step $1: $2${NC}"
    echo "----------------------------------------"
}

# Step 1: Update system
print_step "1" "Updating system packages..."
sudo apt update && sudo apt upgrade -y
sudo apt install -y curl wget git build-essential software-properties-common ufw
echo -e "${GREEN}✓ System updated${NC}"
echo ""

# Step 2: Install Node.js
print_step "2" "Installing Node.js 20.x..."
if ! command -v node &> /dev/null; then
    curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
    sudo apt install -y nodejs
    echo -e "${GREEN}✓ Node.js installed: $(node --version)${NC}"
else
    NODE_VERSION=$(node --version)
    echo -e "${YELLOW}⚠ Node.js already installed: $NODE_VERSION${NC}"
    echo "   Continuing with existing installation..."
fi
echo ""

# Step 3: Install PM2
print_step "3" "Installing PM2 Process Manager..."
if ! command -v pm2 &> /dev/null; then
    sudo npm install -g pm2
    echo -e "${GREEN}✓ PM2 installed: $(pm2 --version)${NC}"
else
    echo -e "${YELLOW}⚠ PM2 already installed: $(pm2 --version)${NC}"
fi
echo ""

# Step 4: Setup project directory
print_step "4" "Setting up project directory..."
if [ ! -d "$PROJECT_DIR" ]; then
    echo -e "${RED}❌ Project directory not found at $PROJECT_DIR${NC}"
    echo ""
    echo "Please choose one of the following:"
    echo "1. Clone from Git repository"
    echo "2. Upload project files manually"
    echo ""
    read -p "Enter your choice (1 or 2): " choice
    
    if [ "$choice" = "1" ]; then
        read -p "Enter Git repository URL: " git_url
        sudo mkdir -p /var/www
        cd /var/www
        sudo git clone "$git_url" staffsynth
        sudo chown -R $USER:$USER /var/www/staffsynth
        cd /var/www/staffsynth
        echo -e "${GREEN}✓ Repository cloned${NC}"
    else
        echo "Please upload your project files to $PROJECT_DIR and run this script again."
        exit 1
    fi
else
    echo -e "${GREEN}✓ Project directory found${NC}"
    cd "$PROJECT_DIR"
fi
echo ""

# Step 5: Configure .env
print_step "5" "Configuring environment variables..."
if [ ! -f ".env" ]; then
    echo "Creating .env file..."
    cat > .env << 'ENVEOF'
NODE_ENV=production
PORT=3000

# Security - GENERATE A RANDOM STRING FOR THIS!
SESSION_SECRET=CHANGE_ME_TO_RANDOM_STRING

# Database (MongoDB Atlas)
MONGODB_URI=mongodb://adnandawoodkhan_db_user:s7ILlZlEpfmJLgSl@ac-0gqb4jv-shard-00-00.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-01.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-02.du8w5uq.mongodb.net:27017/staffsynth?replicaSet=atlas-2n03g4-shard-0&authSource=admin&tls=true&retryWrites=true&w=majority
export MONGODB_URI_NOSRV="mongodb://adnandawoodkhan_db_user:s7ILlZlEpfmJLgSl@ac-0gqb4jv-shard-00-00.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-01.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-02.du8w5uq.mongodb.net:27017/staffsynth?replicaSet=atlas-2n03g4-shard-0&authSource=admin&tls=true&retryWrites=true&w=majority"

# Email Configuration
SMTP_HOST=smtp.hostinger.com
SMTP_PORT=465
SMTP_USER=info@staffsynth.com
SMTP_PASSWORD=CHANGE_ME
SMTP_FROM=noreply@staffsynth.com

# Application URLs - UPDATE WITH YOUR DOMAIN!
BASE_URL=https://staffsynth.com
APP_URL=https://staffsynth.com

# Object storage paths
PUBLIC_OBJECT_SEARCH_PATHS=public/uploads
PRIVATE_OBJECT_DIR=private
ENVEOF
    chmod 600 .env
    echo -e "${GREEN}✓ .env file created${NC}"
    echo ""
    echo -e "${YELLOW}⚠️  IMPORTANT: Edit .env file with your actual values!${NC}"
    echo "   Required changes:"
    echo "   - SESSION_SECRET (generate with: openssl rand -base64 32)"
    echo "   - MONGODB_URI (your MongoDB connection string)"
    echo "   - SMTP_PASSWORD (your email password)"
    echo "   - BASE_URL and APP_URL (your domain)"
    echo ""
    read -p "Press Enter to open .env file for editing (Ctrl+X to save and exit in nano)..."
    nano .env
else
    echo -e "${GREEN}✓ .env file already exists${NC}"
    echo -e "${YELLOW}⚠️  Please verify your .env configuration is correct${NC}"
    read -p "Press Enter to continue or Ctrl+C to edit .env file first..."
fi

# Generate SESSION_SECRET if still default
if grep -q "SESSION_SECRET=CHANGE_ME" .env; then
    echo ""
    echo "Generating secure SESSION_SECRET..."
    NEW_SECRET=$(openssl rand -base64 32)
    sed -i "s/SESSION_SECRET=CHANGE_ME_TO_RANDOM_STRING/SESSION_SECRET=$NEW_SECRET/" .env
    echo -e "${GREEN}✓ SESSION_SECRET generated${NC}"
fi
echo ""

# Step 6: Install dependencies
print_step "6" "Installing npm dependencies..."
if [ ! -d "node_modules" ]; then
    npm install
    echo -e "${GREEN}✓ Dependencies installed${NC}"
else
    echo -e "${YELLOW}⚠ node_modules exists, running npm install to update...${NC}"
    npm install
    echo -e "${GREEN}✓ Dependencies updated${NC}"
fi
echo ""

# Step 7: Build application
print_step "7" "Building application..."
npm run build

if [ ! -f "dist/index.js" ]; then
    echo -e "${RED}❌ Build failed! dist/index.js not found${NC}"
    exit 1
fi
echo -e "${GREEN}✓ Build successful${NC}"
echo ""

# Step 8: Setup firewall
print_step "8" "Configuring UFW firewall..."
sudo ufw --force enable

# Allow SSH first (critical!)
sudo ufw allow 22/tcp comment 'SSH'

# Allow HTTP and HTTPS
sudo ufw allow 80/tcp comment 'HTTP'
sudo ufw allow 443/tcp comment 'HTTPS'

# Allow application port (for direct access or Cloudflare)
sudo ufw allow 3000/tcp comment 'StaffSynth App'

echo -e "${GREEN}✓ Firewall configured${NC}"
echo "Current firewall status:"
sudo ufw status numbered
echo ""

# Step 9: Setup PM2
print_step "9" "Setting up PM2 process manager..."
mkdir -p logs

# Create PM2 ecosystem file
cat > ecosystem.config.cjs << 'EOF'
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

echo -e "${GREEN}✓ PM2 ecosystem file created${NC}"

# Stop existing PM2 process if running
pm2 delete staffsynth 2>/dev/null || true

# Start application
pm2 start ecosystem.config.cjs
pm2 save

echo -e "${GREEN}✓ Application started with PM2${NC}"

# Setup PM2 startup script
echo ""
echo "Setting up PM2 to start on system boot..."
STARTUP_CMD=$(pm2 startup | grep -oP 'sudo.*$')
if [ ! -z "$STARTUP_CMD" ]; then
    echo "Run this command to enable PM2 startup:"
    echo -e "${YELLOW}$STARTUP_CMD${NC}"
    read -p "Press Enter to run it now (requires sudo password)..."
    eval $STARTUP_CMD
    echo -e "${GREEN}✓ PM2 startup configured${NC}"
fi
echo ""

# Step 10: Setup Nginx
print_step "10" "Setting up Nginx reverse proxy..."
if ! command -v nginx &> /dev/null; then
    sudo apt install -y nginx
    echo -e "${GREEN}✓ Nginx installed${NC}"
else
    echo -e "${YELLOW}⚠ Nginx already installed${NC}"
fi

# Create Nginx configuration
sudo tee /etc/nginx/sites-available/staffsynth > /dev/null << NGINXEOF
server {
    listen 80;
    server_name $DOMAIN www.$DOMAIN;

    # Increase timeouts for long-running requests
    proxy_read_timeout 300s;
    proxy_connect_timeout 75s;

    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_cache_bypass \$http_upgrade;
    }
}
NGINXEOF

# Enable site
sudo ln -sf /etc/nginx/sites-available/staffsynth /etc/nginx/sites-enabled/

# Remove default site
sudo rm -f /etc/nginx/sites-enabled/default

# Test and reload Nginx
if sudo nginx -t; then
    sudo systemctl reload nginx
    sudo systemctl enable nginx
    echo -e "${GREEN}✓ Nginx configured and reloaded${NC}"
else
    echo -e "${RED}❌ Nginx configuration test failed!${NC}"
    exit 1
fi
echo ""

# Step 11: Initialize database
print_step "11" "Initializing database (subscription plans)..."
if NODE_ENV=production npm run init:subscription-plans 2>/dev/null; then
    echo -e "${GREEN}✓ Database initialized${NC}"
else
    echo -e "${YELLOW}⚠ Database initialization skipped (may already be initialized)${NC}"
fi
echo ""

# Step 12: Final verification
print_step "12" "Verifying deployment..."
echo "Checking services..."

# Check PM2
if pm2 list | grep -q "staffsynth.*online"; then
    echo -e "${GREEN}✓ PM2: Application is running${NC}"
else
    echo -e "${RED}❌ PM2: Application is not running${NC}"
fi

# Check Nginx
if sudo systemctl is-active --quiet nginx; then
    echo -e "${GREEN}✓ Nginx: Service is active${NC}"
else
    echo -e "${RED}❌ Nginx: Service is not active${NC}"
fi

# Check port 3000
if sudo netstat -tuln | grep -q ":3000"; then
    echo -e "${GREEN}✓ Port 3000: Application is listening${NC}"
else
    echo -e "${RED}❌ Port 3000: Not listening${NC}"
fi

# Test local connection
echo ""
echo "Testing local connection..."
if curl -f -s -m 5 -H "Host: $DOMAIN" http://localhost:3000 > /dev/null; then
    echo -e "${GREEN}✓ Local connection test: SUCCESS${NC}"
else
    echo -e "${YELLOW}⚠ Local connection test: Application may still be starting...${NC}"
fi
echo ""

# Final instructions
echo -e "${BLUE}=========================================="
echo "Setup Complete!"
echo "==========================================${NC}"
echo ""
echo -e "${GREEN}Next Steps:${NC}"
echo ""
echo "1. ${YELLOW}Setup SSL Certificate (Let's Encrypt):${NC}"
echo "   sudo apt install -y certbot python3-certbot-nginx"
echo "   sudo certbot --nginx -d $DOMAIN -d www.$DOMAIN"
echo ""
echo "2. ${YELLOW}Verify deployment:${NC}"
echo "   pm2 status"
echo "   pm2 logs staffsynth"
echo "   curl -H 'Host: $DOMAIN' http://localhost:3000"
echo ""
echo "3. ${YELLOW}Useful commands:${NC}"
echo "   pm2 restart staffsynth    # Restart application"
echo "   pm2 logs staffsynth       # View logs"
echo "   sudo systemctl status nginx  # Check Nginx"
echo "   sudo ufw status           # Check firewall"
echo ""
echo "4. ${YELLOW}Update application:${NC}"
echo "   cd $PROJECT_DIR"
echo "   git pull"
echo "   npm install"
echo "   npm run build"
echo "   pm2 restart staffsynth"
echo ""
echo -e "${GREEN}Your application should now be accessible at:${NC}"
echo "   http://$DOMAIN (after DNS propagation)"
echo "   https://$DOMAIN (after SSL setup)"
echo ""

