#!/bin/bash

# Quick connect script to Hostinger server
# This opens an interactive SSH session

HOST="72.61.126.112"
PORT="65002"
USER="root"

echo "Connecting to Hostinger server..."
echo "Host: $HOST"
echo "Port: $PORT"
echo "User: $USER"
echo ""
echo "After connecting, you'll be in: /var/www/staffsynth"
echo ""

ssh -p "$PORT" "$USER@$HOST" "cd /var/www/staffsynth && bash"

