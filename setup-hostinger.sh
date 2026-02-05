#!/bin/bash

# Hostinger Server Git Setup Script
# Run this script on your Hostinger server to set up git and clone the repository

set -e

echo "========================================="
echo "Hostinger Server Git Setup"
echo "========================================="
echo ""

# Check if git is installed
echo "1. Checking if git is installed..."
if ! command -v git &> /dev/null; then
    echo "   Git not found. Installing git..."
    if command -v yum &> /dev/null; then
        yum install -y git
    elif command -v apt-get &> /dev/null; then
        apt-get update && apt-get install -y git
    else
        echo "   Error: Cannot determine package manager. Please install git manually."
        exit 1
    fi
else
    echo "   ✓ Git is already installed: $(git --version)"
fi
echo ""

# Configure git (if not already configured)
echo "2. Configuring git..."
if [ -z "$(git config --global user.name)" ]; then
    git config --global user.name "StaffSynth Server"
    echo "   ✓ Set git user.name"
fi
if [ -z "$(git config --global user.email)" ]; then
    git config --global user.email "server@staffsynth.com"
    echo "   ✓ Set git user.email"
fi
echo ""

# Create project directory
PROJECT_DIR="/var/www/staffsynth"
echo "3. Setting up project directory..."
if [ -d "$PROJECT_DIR" ]; then
    echo "   Directory $PROJECT_DIR already exists."
    read -p "   Do you want to remove it and start fresh? (y/n): " -n 1 -r
    echo
    if [[ $REPLY =~ ^[Yy]$ ]]; then
        rm -rf "$PROJECT_DIR"
        echo "   ✓ Removed existing directory"
    else
        echo "   Keeping existing directory. Skipping clone."
        exit 0
    fi
fi

mkdir -p "$PROJECT_DIR"
cd "$PROJECT_DIR"
echo "   ✓ Created directory: $PROJECT_DIR"
echo ""

# Clone the repository
echo "4. Cloning repository..."
REPO_URL="https://github.com/adnandawoodkhan/staffsynth.git"
git clone "$REPO_URL" .
echo "   ✓ Repository cloned successfully"
echo ""

# Checkout the correct branch (adnan-dev based on git config)
echo "5. Checking out branch..."
CURRENT_BRANCH=$(git branch --show-current 2>/dev/null || echo "main")
echo "   Current branch: $CURRENT_BRANCH"
echo "   Available branches:"
git branch -a | head -5
echo ""

# Install dependencies
echo "6. Installing dependencies..."
if [ -f "package.json" ]; then
    if ! command -v node &> /dev/null; then
        echo "   Node.js not found. Installing Node.js..."
        # Install Node.js 20 (LTS)
        curl -fsSL https://rpm.nodesource.com/setup_20.x | bash -
        yum install -y nodejs
    fi
    echo "   Node.js version: $(node --version)"
    echo "   npm version: $(npm --version)"
    echo "   Installing npm packages..."
    npm install
    echo "   ✓ Dependencies installed"
else
    echo "   ⚠ package.json not found. Skipping npm install."
fi
echo ""

# Create .env file
echo "7. Setting up environment file..."
if [ ! -f ".env" ]; then
    cat > .env << 'ENVEOF'
NODE_ENV=production
PORT=3000
SESSION_SECRET=CHANGE_ME_TO_RANDOM_STRING
MONGODB_URI=mongodb://adnandawoodkhan_db_user:s7ILlZlEpfmJLgSl@ac-0gqb4jv-shard-00-00.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-01.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-02.du8w5uq.mongodb.net:27017/staffsynth?replicaSet=atlas-2n03g4-shard-0&authSource=admin&tls=true&retryWrites=true&w=majority
SMTP_HOST=smtp.hostinger.com
SMTP_PORT=465
SMTP_USER=info@staffsynth.com
SMTP_PASSWORD=Sailontheboat?4345@
SMTP_FROM=noreply@staffsynth.com
BASE_URL=https://staffsynth.com
APP_URL=https://staffsynth.com
ENVEOF
    echo "   ✓ Created .env file template"
    echo "   ⚠ IMPORTANT: Edit .env file with your production settings!"
else
    echo "   .env file already exists"
fi
echo ""

echo "========================================="
echo "Setup Complete!"
echo "========================================="
echo ""
echo "Project location: $PROJECT_DIR"
echo ""
echo "Next steps:"
echo "1. Edit .env file with your production settings:"
echo "   nano $PROJECT_DIR/.env"
echo ""
echo "2. Update BASE_URL and APP_URL to your domain"
echo "3. Configure database connection"
echo "4. Set up SMTP credentials"
echo "5. Build and start the application:"
echo "   cd $PROJECT_DIR"
echo "   npm run build"
echo "   npm start"
echo ""

