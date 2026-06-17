#!/bin/bash
# ============================================
# Deploy Setup Script to Hostinger Server
# ============================================

set -e

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../_lib/paths.sh"
SETUP_SCRIPT="$SETUP_DIR/ubuntu-22-setup.sh"
REMOTE_SETUP_PATH="/var/www/staffsynth/deployment/setup/ubuntu-22-setup.sh"

# Colors
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

echo "=========================================="
echo "Hostinger Server Deployment Helper"
echo "=========================================="
echo ""

# Check if script exists locally
if [ ! -f "$SETUP_SCRIPT" ]; then
    echo -e "${RED}❌ ubuntu-22-setup.sh not found at $SETUP_SCRIPT${NC}"
    exit 1
fi

# Get server details
read -p "Enter Hostinger server IP address: " SERVER_IP
read -p "Enter SSH username (usually 'root'): " SSH_USER
read -p "Enter SSH port (default 22): " SSH_PORT
SSH_PORT=${SSH_PORT:-22}

echo ""
echo -e "${YELLOW}Choose connection method:${NC}"
echo "1. SSH with password"
echo "2. SSH with key file"
read -p "Enter choice (1 or 2): " SSH_METHOD

SSH_CMD=""
if [ "$SSH_METHOD" = "2" ]; then
    read -p "Enter path to SSH key file: " SSH_KEY
    SSH_CMD="ssh -i $SSH_KEY -p $SSH_PORT $SSH_USER@$SERVER_IP"
else
    SSH_CMD="ssh -p $SSH_PORT $SSH_USER@$SERVER_IP"
fi

echo ""
echo -e "${GREEN}Step 1: Testing SSH connection...${NC}"
if $SSH_CMD "echo 'Connection successful'" 2>/dev/null; then
    echo -e "${GREEN}✓ SSH connection successful${NC}"
else
    echo -e "${RED}❌ SSH connection failed. Please check:${NC}"
    echo "   - Server IP address"
    echo "   - Username"
    echo "   - SSH key/password"
    echo "   - Firewall settings"
    exit 1
fi

echo ""
echo -e "${GREEN}Step 2: Creating project directory on server...${NC}"
$SSH_CMD "sudo mkdir -p /var/www/staffsynth/deployment/setup && sudo chown -R $SSH_USER:$SSH_USER /var/www/staffsynth" || true

echo ""
echo -e "${GREEN}Step 3: Uploading setup script...${NC}"
if [ "$SSH_METHOD" = "2" ]; then
    scp -i "$SSH_KEY" -P "$SSH_PORT" "$SETUP_SCRIPT" $SSH_USER@$SERVER_IP:$REMOTE_SETUP_PATH
else
    scp -P "$SSH_PORT" "$SETUP_SCRIPT" $SSH_USER@$SERVER_IP:$REMOTE_SETUP_PATH
fi

echo -e "${GREEN}✓ Script uploaded${NC}"

echo ""
echo -e "${GREEN}Step 4: Making script executable...${NC}"
$SSH_CMD "chmod +x $REMOTE_SETUP_PATH"

echo ""
echo -e "${YELLOW}=========================================="
echo "Setup script is ready on the server!"
echo "==========================================${NC}"
echo ""
echo "You can now:"
echo "1. SSH into the server:"
echo "   $SSH_CMD"
echo ""
echo "2. Run the setup script:"
echo "   cd /var/www/staffsynth"
echo "   bash deployment/setup/ubuntu-22-setup.sh"
echo ""
echo "OR run it directly via SSH:"
read -p "Do you want to run the script now? (y/n): " RUN_NOW

if [ "$RUN_NOW" = "y" ] || [ "$RUN_NOW" = "Y" ]; then
    echo ""
    echo -e "${GREEN}Running setup script on server...${NC}"
    echo -e "${YELLOW}Note: The script will prompt you for inputs.${NC}"
    echo ""
    $SSH_CMD "cd /var/www/staffsynth && bash deployment/setup/ubuntu-22-setup.sh"
else
    echo ""
    echo "To run the script later, SSH into your server and run:"
    echo "  cd /var/www/staffsynth"
    echo "  bash deployment/setup/ubuntu-22-setup.sh"
fi

