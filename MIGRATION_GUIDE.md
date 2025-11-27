# Multi-Tenant Migration Guide

This guide explains how to migrate your existing database to the new multi-tenant structure.

## Automatic vs Manual Changes

### ✅ Automatic (MongoDB/Mongoose handles these)

1. **New Collections**: Created automatically when first used
   - `companies`
   - `subscriptionplans`
   - `subscriptions`
   - `invitations`

2. **New Fields**: Added automatically to existing documents when updated
   - `companyId` in users (will be `null` until migrated)
   - `companyId` in roles (will be `null` for system roles)
   - `companyId` in permissions (will be `null` for system permissions)

3. **Indexes**: Created automatically when models are first used
   - Compound indexes for email+companyId, role+companyId, etc.

### ⚠️ Manual Steps Required

1. **Initialize Subscription Plans** - Must run once
2. **Migrate Existing Users** - Create companies for existing users
3. **Update Existing Data** - Add `companyId` to existing records

## Migration Steps

### Step 1: Initialize Subscription Plans

Run this command to create the default subscription plans:

```bash
npm run init:subscription-plans
```

Or via API (after server starts):
```bash
curl -X POST http://localhost:3000/api/subscription-plans/initialize
```

This creates:
- Free Trial (1 admin + 1 user, 3 days)
- Tier 1 (1 admin + 10 users, $29.99/month)
- Tier 2 (1 admin + 25 users, $79.99/month)
- Tier 3 (1 admin + 50 users, $149.99/month)
- Enterprise (Unlimited users, $299.99/month)

### Step 2: Migrate Existing Users

Run the migration script to:
- Create a company for each existing user
- Set user as company owner
- Create a subscription with Free Trial plan
- Link user to company

```bash
npm run migrate:multi-tenant
```

**What it does:**
1. Finds all users without `companyId`
2. For each user:
   - Creates a company (named after the user)
   - Updates user with `companyId`
   - Creates a subscription with Free Trial plan (3 days)
3. Reports migration results

**Example output:**
```
Starting multi-tenant migration...
1. Initializing default subscription plans...
   ✓ Default subscription plans initialized
   ✓ Using default plan: Free Trial

2. Finding users without companies...
   Found 5 users to migrate

3. Creating companies and subscriptions for users...
   ✓ Migrated user: john@example.com → Company: John Doe's Company
   ✓ Migrated user: jane@example.com → Company: Jane Smith's Company
   ...

✓ Migration complete!
   Migrated: 5 users
   Errors: 0 users

4. Verifying migration...
   ✓ All users have been migrated
```

### Step 3: Verify Migration

Check that all users have companies:

```javascript
// In MongoDB shell or via API
db.users.find({ companyId: { $exists: false } }).count()
// Should return 0
```

Check companies were created:

```javascript
db.companies.find().count()
// Should match number of migrated users
```

Check subscriptions were created:

```javascript
db.subscriptions.find().count()
// Should match number of migrated users
```

## Manual Migration (Alternative)

If you prefer to migrate manually or need custom logic:

### 1. Initialize Plans

```typescript
import { subscriptionPlanService } from "./server/modules/subscription-plans/service";
await subscriptionPlanService.initializeDefaultPlans();
```

### 2. Create Company for Each User

```typescript
import { companyService } from "./server/modules/companies/service";
import { subscriptionService } from "./server/modules/subscriptions/service";
import { subscriptionPlanService } from "./server/modules/subscription-plans/service";

const user = await UserModel.findOne({ email: "user@example.com" });
const defaultPlan = await subscriptionPlanService.findDefault();

// Create company
const company = await companyService.create({
  name: "User's Company",
  ownerId: user.id,
});

// Update user
user.companyId = company.id;
await user.save();

// Create subscription
await subscriptionService.create({
  companyId: company.id,
  planId: defaultPlan.id,
  status: 'active',
  startDate: new Date(),
  expiryDate: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000), // 3 days
});
```

## Post-Migration

### Update Existing Data

After migration, you may need to update other collections:

1. **Employees**: Add `companyId` based on user's company
2. **Departments**: Add `companyId` based on company
3. **Attendance Records**: Add `companyId` based on employee's company
4. **Biometric Devices**: Add `companyId` based on company

Example for employees:
```typescript
// Get all employees
const employees = await EmployeeModel.find({});

for (const employee of employees) {
  // Find user by employee email or link
  const user = await UserModel.findOne({ email: employee.email });
  if (user && user.companyId) {
    employee.companyId = user.companyId;
    await employee.save();
  }
}
```

### Update Roles and Permissions

System roles (with `companyId: null`) are shared across all companies.
Company-specific roles should have `companyId` set.

```typescript
// Create company-specific role
const role = await RoleModel.create({
  id: await getNextId(RoleModel),
  name: "Manager",
  companyId: company.id,
  isSystem: false,
});
```

## Rollback (If Needed)

If you need to rollback the migration:

```javascript
// Remove companyId from users
db.users.updateMany({}, { $unset: { companyId: "" } });

// Delete companies (be careful!)
db.companies.deleteMany({});

// Delete subscriptions
db.subscriptions.deleteMany({});
```

**⚠️ Warning**: Only rollback if you haven't created important data in the new structure!

## Troubleshooting

### Error: "Default subscription plan not found"
**Solution**: Run `npm run init:subscription-plans` first

### Error: "Company with this slug already exists"
**Solution**: The migration script adds random suffixes to slugs. If this still happens, the company might already exist for that user.

### Users still showing without companyId
**Solution**: 
1. Check migration script output for errors
2. Manually update remaining users
3. Verify MongoDB connection is working

### Index creation errors
**Solution**: MongoDB will create indexes automatically. If you see errors, check:
- MongoDB user has index creation permissions
- No conflicting indexes exist
- MongoDB version supports the index type

## Production Deployment

For production, follow these steps:

1. **Backup database** before migration
2. **Run in maintenance mode** (disable user signups temporarily)
3. **Initialize plans**: `npm run init:subscription-plans`
4. **Run migration**: `npm run migrate:multi-tenant`
5. **Verify migration** completed successfully
6. **Update application code** (already done)
7. **Restart application**
8. **Test signup flow** with new company
9. **Re-enable user signups**

## Testing After Migration

1. **Sign in** with existing user - should work normally
2. **Check company** - user should have a company
3. **Check subscription** - should have Free Trial subscription
4. **Test new signup** - should create new company
5. **Test invitation** - admin should be able to invite users

## Need Help?

If you encounter issues:
1. Check migration script logs
2. Verify MongoDB connection
3. Check that subscription plans were initialized
4. Review error messages for specific issues
