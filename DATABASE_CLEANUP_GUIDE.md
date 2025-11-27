# Database Cleanup Guide

This guide explains how to clean your MongoDB database for a fresh start.

## ⚠️ Warning

**These scripts will DELETE ALL DATA from your database. This action cannot be undone!**

Make sure to:
- **Backup your database** before running cleanup scripts
- **Close all connections** to the database
- **Stop the application** before cleaning

## Cleanup Options

### Option 1: Complete Cleanup (Drops All Collections)

This removes ALL collections including system collections (use with caution):

```bash
npm run db:clean
```

**What it does:**
- Drops all collections in the database
- Keeps system collections (starts with `system.`)
- Shows a 2-second warning before starting
- Lists all collections before dropping

**Use when:**
- You want a completely fresh start
- You're in development/testing
- You've backed up everything

### Option 2: Safe Cleanup (Removes Only Application Data)

This removes only application collections, keeps system collections:

```bash
npm run db:clean-safe
```

**What it does:**
- Removes documents from application collections only
- Keeps system collections intact
- Safer for production environments
- Lists collections before cleaning

**Collections removed:**
- users
- employees
- departments
- shifts
- attendancerecords
- payrollrecords
- companies
- subscriptionplans
- subscriptions
- invitations
- roles
- permissions
- rolepermissions
- userroles
- companysettings
- biometricdevices
- devicesynclogs
- devicestatus
- synclogs
- sessions

**Use when:**
- You want to keep database structure
- You're in a shared database environment
- You want to preserve system settings

## Manual Cleanup (MongoDB Shell)

If you prefer to clean manually:

```javascript
// Connect to MongoDB
use your_database_name

// List all collections
show collections

// Remove specific collections
db.users.drop()
db.employees.drop()
db.companies.drop()
// ... etc

// Or remove all documents from a collection
db.users.deleteMany({})
db.employees.deleteMany({})
// ... etc
```

## After Cleanup

### 1. Initialize Subscription Plans

After cleaning, initialize the subscription plans:

```bash
npm run init:subscription-plans
```

### 2. Start Fresh

Now you can:
- Sign up new users (they'll create companies automatically)
- Test the multi-tenant system from scratch
- Verify everything works correctly

### 3. Verify Cleanup

Check that collections are empty:

```javascript
// In MongoDB shell
db.users.countDocuments()  // Should return 0
db.companies.countDocuments()  // Should return 0
db.subscriptionplans.countDocuments()  // Should return 0 (until initialized)
```

## Backup Before Cleanup

### Using mongodump

```bash
mongodump --uri="your_mongodb_uri" --out=./backup-$(date +%Y%m%d)
```

### Using MongoDB Compass

1. Open MongoDB Compass
2. Connect to your database
3. Export collections you want to keep
4. Or use the built-in backup feature

## Production Warning

**DO NOT run cleanup scripts in production without:**
1. ✅ Full database backup
2. ✅ Maintenance mode enabled
3. ✅ All users notified
4. ✅ Rollback plan ready

## Troubleshooting

### Error: "Database connection not established"
**Solution**: Make sure MongoDB is running and `MONGODB_URI` is set correctly

### Error: "Collection not found"
**Solution**: This is normal if the collection doesn't exist. The script will continue.

### Some collections still exist after cleanup
**Solution**: 
- System collections (starting with `system.`) are kept intentionally
- Check if they're in the keep list
- Manually drop if needed

## Quick Start After Cleanup

```bash
# 1. Clean database
npm run db:clean-safe

# 2. Initialize subscription plans
npm run init:subscription-plans

# 3. Start server
npm run dev

# 4. Test signup
# Go to http://localhost:3000 and sign up with a new account
```

## Scripts Reference

| Script | Command | Description |
|--------|---------|-------------|
| Complete Cleanup | `npm run db:clean` | Drops all collections |
| Safe Cleanup | `npm run db:clean-safe` | Removes only app data |
| Initialize Plans | `npm run init:subscription-plans` | Creates default plans |
| Migrate Users | `npm run migrate:multi-tenant` | Migrates existing users |

