#!/bin/bash

# Script to verify MongoDB Atlas connection on the server
# Run this on your Hostinger server

echo "========================================="
echo "Verifying MongoDB Atlas Connection"
echo "========================================="
echo ""

cd /var/www/staffsynth

# 1. Check .env file
echo "1. Checking .env file..."
if [ -f ".env" ]; then
    if grep -q "^MONGODB_URI=" .env; then
        MONGODB_URI=$(grep "^MONGODB_URI=" .env | cut -d'=' -f2-)
        echo "   ✓ MONGODB_URI found"
        
        # Check if it's Atlas (mongodb+srv://)
        if [[ $MONGODB_URI == mongodb+srv://* ]]; then
            echo "   ✓ Using MongoDB Atlas (mongodb+srv://)"
            
            # Extract and show cluster info (masked)
            CLUSTER=$(echo $MONGODB_URI | sed -E 's|mongodb\+srv://[^@]+@([^/]+).*|\1|')
            echo "   Cluster: $CLUSTER"
            
            # Check if database name is included
            if [[ $MONGODB_URI == */staffsynth* ]] || [[ $MONGODB_URI == */?* ]]; then
                echo "   ✓ Database name specified"
            else
                echo "   ⚠ Warning: Database name might be missing"
            fi
        else
            echo "   ⚠ Not using Atlas format (should start with mongodb+srv://)"
        fi
    else
        echo "   ✗ MONGODB_URI not found in .env"
    fi
else
    echo "   ✗ .env file not found"
fi
echo ""

# 2. Check PM2 logs for MongoDB connection
echo "2. Checking PM2 logs for MongoDB connection status..."
echo "   (Last 20 lines)"
pm2 logs staffsynth --lines 20 --nostream | grep -i "mongo\|database\|connected\|error" | tail -10 || echo "   No MongoDB-related messages found"
echo ""

# 3. Test MongoDB connection using Node.js
echo "3. Testing MongoDB connection..."
cat > /tmp/test-mongo-connection.js << 'NODEEOF'
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
dotenv.config({ path: join(__dirname, '.env') });

const MONGODB_URI = process.env.MONGODB_URI || process.env.DATABASE_URL;

if (!MONGODB_URI) {
  console.error('❌ MONGODB_URI not set');
  process.exit(1);
}

const isAtlas = MONGODB_URI.includes('mongodb+srv://');
console.log(`Connection Type: ${isAtlas ? '✅ MongoDB Atlas' : '⚠️  Local MongoDB'}`);

mongoose.connect(MONGODB_URI, {
  serverSelectionTimeoutMS: 10000,
})
  .then(async () => {
    const conn = mongoose.connection;
    console.log(`✅ Connected to: ${conn.host}`);
    console.log(`   Database: ${conn.name}`);
    
    const collections = await conn.db.listCollections().toArray();
    console.log(`   Collections: ${collections.length}`);
    
    await mongoose.connection.close();
    process.exit(0);
  })
  .catch((error) => {
    console.error(`❌ Connection failed: ${error.message}`);
    process.exit(1);
  });
NODEEOF

cd /var/www/staffsynth
node /tmp/test-mongo-connection.js
rm /tmp/test-mongo-connection.js
echo ""

# 4. Check if app is running and responding
echo "4. Checking if application is responding..."
HTTP_CODE=$(curl -s -o /dev/null -w "%{http_code}" http://localhost:3000 || echo "000")
if [ "$HTTP_CODE" = "200" ] || [ "$HTTP_CODE" = "301" ] || [ "$HTTP_CODE" = "302" ]; then
    echo "   ✅ Application is running and responding"
else
    echo "   ⚠ Application may not be responding (HTTP $HTTP_CODE)"
fi
echo ""

echo "========================================="
echo "Verification Complete"
echo "========================================="

