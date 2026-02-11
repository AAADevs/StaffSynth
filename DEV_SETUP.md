# Development Server Setup Guide

## ✅ Setup Status

Your development environment has been configured! Here's what's been set up:

- ✅ Node.js v20.19.6 installed
- ✅ npm installed (use `npm.cmd` in PowerShell)
- ✅ Dependencies installed in `node_modules`
- ✅ `.env` file exists

## 🚀 Running the Development Server

### Start the Dev Server

```bash
npm.cmd run dev
```

This will:
- Start the Express backend server
- Start the Vite dev server for the React frontend
- Enable hot module replacement (HMR)
- Run on `http://localhost:3000` by default

### Alternative Commands

- **Type Check**: `npm.cmd run check` - Run TypeScript compiler to check for errors
- **Build**: `npm.cmd run build` - Build for production
- **Start Production**: `npm.cmd start` - Run production build

## 📝 Required Environment Variables

Make sure your `.env` file includes these variables:

### Required
```env
NODE_ENV=development
PORT=3000
SESSION_SECRET=your-secure-random-string-here
MONGODB_URI=mongodb+srv://user:password@cluster.mongodb.net/test?retryWrites=true&w=majority
```

### Optional (for full functionality)
```env
# Application URLs
BASE_URL=http://localhost:3000
APP_URL=http://localhost:3000

# Email Configuration (for sending invitations)
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your-email@gmail.com
SMTP_PASSWORD=your-app-password
SMTP_FROM=noreply@staffsynth.com

# WhatsApp Integration (Meta Cloud API)
WHATSAPP_ACCESS_TOKEN=your-meta-cloud-api-access-token
WHATSAPP_PHONE_NUMBER_ID=your-phone-number-id
WHATSAPP_BUSINESS_ACCOUNT_ID=your-business-account-id
WHATSAPP_WEBHOOK_VERIFY_TOKEN=your-webhook-verify-token

# Biometric Device Configuration
BIOMETRIC_DEVICE_IP=192.168.1.100
BIOMETRIC_DEVICE_PORT=4370
BIOMETRIC_DEVICE_TYPE=GENERIC
```

## 🔧 Important Notes

1. **PowerShell Execution Policy**: If you encounter npm script execution issues, use `npm.cmd` instead of `npm` in PowerShell, or run commands in Command Prompt (cmd.exe).

2. **Database**: The app uses MongoDB. In development mode, it automatically uses the `test` database. Make sure your `MONGODB_URI` is configured correctly.

3. **Session Secret**: Generate a secure random string for `SESSION_SECRET`:
   ```bash
   # On Linux/Mac
   openssl rand -base64 32
   
   # On Windows PowerShell
   [Convert]::ToBase64String((1..32 | ForEach-Object { Get-Random -Maximum 256 }))
   ```

4. **Port**: The default port is 3000. If it's in use, change `PORT` in your `.env` file.

## 🐛 Troubleshooting

### Port Already in Use
If port 3000 is already in use:
1. Change `PORT` in `.env` to a different port (e.g., `3001`)
2. Access the app at `http://localhost:3001`

### MongoDB Connection Issues
- Verify your `MONGODB_URI` is correct
- Check if your IP is whitelisted in MongoDB Atlas
- Ensure the database name in the URI is `test` for development

### Dependencies Issues
If you encounter module errors:
```bash
npm.cmd install
```

## 📚 Project Structure

- `client/` - React frontend application
- `server/` - Express backend server
- `shared/` - Shared TypeScript schemas and types
- `api/` - API route handlers
- `dist/` - Production build output

## 🎯 Next Steps

1. Ensure your `.env` file has all required variables
2. Run `npm.cmd run dev` to start the development server
3. Open `http://localhost:3000` in your browser
4. Start developing!

For more information, see the main [README.md](./README.md).

