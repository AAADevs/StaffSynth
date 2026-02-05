#!/bin/bash

# Script to resolve git merge conflicts on server
# Run this on your Hostinger server

echo "========================================="
echo "Resolving Git Merge Conflicts"
echo "========================================="
echo ""

cd /var/www/staffsynth

# 1. Check what files have conflicts
echo "1. Checking for conflicted files..."
git status | grep "both modified" || echo "   No 'both modified' files found"
git status | grep "unmerged" || echo "   No unmerged files found"
echo ""

# 2. Show conflicted files
echo "2. Conflicted files:"
git diff --name-only --diff-filter=U
echo ""

# 3. For .env file - keep server version (with Atlas settings)
if git diff --name-only --diff-filter=U | grep -q "\.env"; then
    echo "3. Resolving .env conflict (keeping server version)..."
    git checkout --ours .env
    git add .env
    echo "   ✓ .env conflict resolved (kept server version)"
else
    echo "3. No .env conflict found"
fi
echo ""

# 4. For other files - accept incoming changes
echo "4. Resolving other conflicts (accepting incoming changes)..."
CONFLICTED_FILES=$(git diff --name-only --diff-filter=U | grep -v "\.env")
if [ -n "$CONFLICTED_FILES" ]; then
    for file in $CONFLICTED_FILES; do
        echo "   Resolving: $file"
        git checkout --theirs "$file"
        git add "$file"
    done
    echo "   ✓ Other conflicts resolved"
else
    echo "   No other conflicts to resolve"
fi
echo ""

# 5. Complete the merge
echo "5. Completing merge..."
git commit -m "Merge: Resolved conflicts, kept server .env with Atlas settings"
echo "   ✓ Merge completed"
echo ""

# 6. Show final status
echo "6. Final git status:"
git status
echo ""

echo "========================================="
echo "Conflicts Resolved!"
echo "========================================="
echo ""
echo "Next steps:"
echo "1. Verify your .env file has Atlas settings:"
echo "   grep MONGODB_URI .env"
echo ""
echo "2. If .env was reset, update it:"
echo "   sed -i 's|^MONGODB_URI=.*|MONGODB_URI=mongodb://adnandawoodkhan_db_user:s7ILlZlEpfmJLgSl@ac-0gqb4jv-shard-00-00.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-01.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-02.du8w5uq.mongodb.net:27017/staffsynth?replicaSet=atlas-2n03g4-shard-0\&authSource=admin\&tls=true\&retryWrites=true\&w=majority|' .env"
echo ""
echo "3. Restart PM2:"
echo "   pm2 restart staffsynth"
echo ""

