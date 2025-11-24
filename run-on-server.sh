#!/bin/bash

# Helper script to run commands on Hostinger server
# Usage: ./run-on-server.sh "command to run"

HOST="72.61.126.112"
PORT="65002"
USER="root"
SSH_KEY=""  # Add path to SSH key if using key-based auth

if [ -z "$1" ]; then
    echo "Usage: $0 \"command to run\""
    echo "Example: $0 \"cd /var/www/staffsynth && pm2 status\""
    exit 1
fi

COMMAND="$1"

echo "Connecting to $USER@$HOST:$PORT..."
echo "Running: $COMMAND"
echo ""

if [ -n "$SSH_KEY" ]; then
    ssh -i "$SSH_KEY" -p "$PORT" "$USER@$HOST" "$COMMAND"
else
    ssh -p "$PORT" "$USER@$HOST" "$COMMAND"
fi

