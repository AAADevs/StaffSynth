#!/bin/bash

# Fix Hostinger Git Setup
# Run this in your Hostinger terminal

echo "========================================="
echo "Diagnosing and Fixing Git Setup"
echo "========================================="
echo ""

# Check current directory
echo "1. Current directory:"
pwd
echo ""

# Check if directory exists and what's in it
echo "2. Checking /var/www/staffsynth directory:"
if [ -d "/var/www/staffsynth" ]; then
    echo "   Directory exists"
    echo "   Contents:"
    ls -la /var/www/staffsynth/ | head -20
    echo ""
    
    # Check if it's a git repository
    if [ -d "/var/www/staffsynth/.git" ]; then
        echo "   ✓ This is a git repository"
        cd /var/www/staffsynth
        echo "   Current branch: $(git branch --show-current 2>/dev/null || echo 'unknown')"
        echo "   Remote URL: $(git config --get remote.origin.url 2>/dev/null || echo 'none')"
    else
        echo "   ⚠ This is NOT a git repository"
    fi
else
    echo "   Directory does not exist"
fi
echo ""

# If package.json doesn't exist, try to fix
if [ ! -f "/var/www/staffsynth/package.json" ]; then
    echo "3. package.json not found. Attempting to fix..."
    echo ""
    
    cd /var/www
    
    # Remove existing directory if it's empty or broken
    if [ -d "staffsynth" ]; then
        echo "   Removing existing directory..."
        rm -rf staffsynth
    fi
    
    # Clone fresh
    echo "   Cloning repository fresh..."
    git clone https://github.com/adnandawoodkhan/staffsynth.git staffsynth
    
    if [ $? -eq 0 ]; then
        echo "   ✓ Repository cloned successfully"
        cd staffsynth
        
        # Checkout the correct branch
        echo "   Checking out adnan-dev branch..."
        git checkout adnan-dev 2>/dev/null || git checkout main
        
        # Verify package.json exists
        if [ -f "package.json" ]; then
            echo "   ✓ package.json found!"
            echo "   File location: $(pwd)/package.json"
        else
            echo "   ✗ package.json still not found after clone"
            echo "   Listing all files:"
            ls -la
        fi
    else
        echo "   ✗ Failed to clone repository"
        echo "   Please check your internet connection and git access"
    fi
else
    echo "3. package.json found! ✓"
    echo "   Location: /var/www/staffsynth/package.json"
fi
echo ""

echo "========================================="
echo "Next Steps"
echo "========================================="
echo ""
echo "If package.json is now found, run:"
echo "  cd /var/www/staffsynth"
echo "  npm install"
echo ""

