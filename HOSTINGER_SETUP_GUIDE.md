# Hostinger Production Setup Guide

This guide will help you set up StaffSynth on your Hostinger KVM server.

## Prerequisites

- ✅ Git repository cloned to `/var/www/staffsynth`
- ✅ Node.js and npm installed
- ✅ Dependencies installed (`npm install`)

## Quick Setup

Run the automated setup script:

```bash
cd /var/www/staffsynth
bash hostinger-production-setup.sh
```

## Manual Setup Steps

### 1. Configure Environment Variables

```bash
cd /var/www/staffsynth

# Backup existing .env if it exists
cp .env .env.backup 2>/dev/null || true

# Create .env file (or edit existing)
cat > .env << 'EOF'
NODE_ENV=production
PORT=3000
SESSION_SECRET=your-secure-random-string-here
MONGODB_URI=mongodb://adnandawoodkhan_db_user:s7ILlZlEpfmJLgSl@ac-0gqb4jv-shard-00-00.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-01.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-02.du8w5uq.mongodb.net:27017/staffsynth?replicaSet=atlas-2n03g4-shard-0&authSource=admin&tls=true&retryWrites=true&w=majority
SMTP_HOST=smtp.hostinger.com
SMTP_PORT=465
SMTP_USER=info@staffsynth.com
SMTP_PASSWORD=your-password
SMTP_FROM=noreply@staffsynth.com
BASE_URL=https://staffsynth.com
APP_URL=https://staffsynth.com
EOF

# Edit the .env file
nano .env
```

### 2. Required .env Configuration

Update these critical settings in `.env`:

#### Basic Settings
```env
NODE_ENV=production
PORT=3000
```

#### Security
```env
# Generate a random secret:
# openssl rand -base64 32
SESSION_SECRET=your-generated-random-string-here
```

#### Database
```env
# MongoDB Atlas (Cloud) - Recommended for production
MONGODB_URI=mongodb://adnandawoodkhan_db_user:s7ILlZlEpfmJLgSl@ac-0gqb4jv-shard-00-00.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-01.du8w5uq.mongodb.net:27017,ac-0gqb4jv-shard-00-02.du8w5uq.mongodb.net:27017/staffsynth?replicaSet=atlas-2n03g4-shard-0&authSource=admin&tls=true&retryWrites=true&w=majority
```

#### Application URLs
```env
# Replace with your actual domain
BASE_URL=https://yourdomain.com
APP_URL=https://yourdomain.com
```

#### Email Configuration
```env
# Hostinger SMTP (Production)
SMTP_HOST=smtp.hostinger.com
SMTP_PORT=465
SMTP_USER=info@staffsynth.com
SMTP_PASSWORD=Sailontheboat?4345@
SMTP_FROM=noreply@staffsynth.com
```

### 3. Build the Application

```bash
npm run build
```

### 4. Install PM2 (Process Manager)

```bash
npm install -g pm2
```

### 5. Create PM2 Configuration

The setup script creates `ecosystem.config.js` automatically. If you need to create it manually:

```bash
cat > ecosystem.config.js << 'EOF'
export default {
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
```

### 6. Start the Application

```bash
# Create logs directory
mkdir -p logs

# Start with PM2
pm2 start ecosystem.config.js

# Save PM2 configuration
pm2 save

# Set up PM2 to start on system boot
pm2 startup
# Follow the instructions it provides (usually requires sudo)
```

### 7. Verify Application is Running

```bash
# Check status
pm2 status

# View logs
pm2 logs staffsynth

# Monitor resources
pm2 monit
```

## MongoDB Setup

### Option 1: Install MongoDB on Server

```bash
# For CentOS/RHEL
sudo yum install -y mongodb-server
sudo systemctl start mongod
sudo systemctl enable mongod

# For Ubuntu/Debian
sudo apt-get install -y mongodb
sudo systemctl start mongodb
sudo systemctl enable mongodb
```

### Option 2: Use MongoDB Atlas (Cloud)

1. Sign up at https://www.mongodb.com/cloud/atlas
2. Create a free cluster
3. Get your connection string
4. Update `MONGODB_URI` in `.env`

## Web Server Configuration (Nginx)

If you want to use a domain name and SSL, configure Nginx as a reverse proxy:

### Install Nginx

```bash
# CentOS/RHEL
sudo yum install -y nginx

# Ubuntu/Debian
sudo apt-get install -y nginx
```

### Create Nginx Configuration

```bash
sudo nano /etc/nginx/conf.d/staffsynth.conf
```

Add this configuration:

```nginx
server {
    listen 80;
    server_name yourdomain.com www.yourdomain.com;

    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }
}
```

### Test and Reload Nginx

```bash
# Test configuration
sudo nginx -t

# Reload Nginx
sudo systemctl reload nginx
```

### Set up SSL with Let's Encrypt

```bash
# Install Certbot
sudo yum install -y certbot python3-certbot-nginx
# OR
sudo apt-get install -y certbot python3-certbot-nginx

# Get SSL certificate
sudo certbot --nginx -d yourdomain.com -d www.yourdomain.com
```

## Firewall Configuration

```bash
# Allow HTTP and HTTPS
sudo firewall-cmd --permanent --add-service=http
sudo firewall-cmd --permanent --add-service=https
sudo firewall-cmd --reload

# OR if using iptables
sudo iptables -A INPUT -p tcp --dport 80 -j ACCEPT
sudo iptables -A INPUT -p tcp --dport 443 -j ACCEPT
sudo iptables -A INPUT -p tcp --dport 3000 -j ACCEPT
```

## Useful Commands

### PM2 Commands
```bash
pm2 status              # Check status
pm2 logs staffsynth     # View logs
pm2 restart staffsynth  # Restart app
pm2 stop staffsynth     # Stop app
pm2 delete staffsynth   # Remove from PM2
pm2 monit               # Monitor resources
pm2 save                # Save current process list
```

### Application Logs
```bash
# PM2 logs
pm2 logs staffsynth

# Direct log files
tail -f /var/www/staffsynth/logs/pm2-error.log
tail -f /var/www/staffsynth/logs/pm2-out.log
```

### Update Application
```bash
cd /var/www/staffsynth
git pull origin adnan-dev
npm install
npm run build
pm2 restart staffsynth
```

## Troubleshooting

### Application won't start
```bash
# Check PM2 logs
pm2 logs staffsynth --lines 50

# Check if port is in use
netstat -tulpn | grep 3000

# Verify .env file
cat .env | grep -v PASSWORD
```

### Build fails
```bash
# Clear node_modules and reinstall
rm -rf node_modules package-lock.json
npm install
npm run build
```

### MongoDB connection issues
```bash
# Test MongoDB connection
mongosh "mongodb+srv://adnandawoodkhan_db_user:3D2zJz2QCTYhkYEd@cluster0.du8w5uq.mongodb.net/staffsynth?retryWrites=true&w=majority"

# Check MongoDB status
sudo systemctl status mongod
```

### Port already in use
```bash
# Find process using port 3000
lsof -i :3000
# OR
netstat -tulpn | grep 3000

# Kill the process if needed
kill -9 <PID>
```

## Security Checklist

- [ ] Changed `SESSION_SECRET` to a random string
- [ ] Updated `BASE_URL` and `APP_URL` to your domain
- [ ] Configured secure MongoDB connection
- [ ] Set up SSL certificate (HTTPS)
- [ ] Configured firewall rules
- [ ] Set up regular backups
- [ ] Updated all default passwords
- [ ] Restricted SSH access (use key-based auth)
- [ ] Set up monitoring and alerts

## Support

If you encounter issues:
1. Check PM2 logs: `pm2 logs staffsynth`
2. Check application logs in `/var/www/staffsynth/logs/`
3. Verify all environment variables are set correctly
4. Ensure MongoDB is running and accessible
5. Check firewall and port configurations

