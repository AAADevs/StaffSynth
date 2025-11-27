# Multi-Tenant SaaS Implementation

This document describes the multi-tenant SaaS subscription model implementation for StaffSynth.

## Overview

The application has been refactored to support a multi-tenant architecture where:
- Each company has its own isolated workspace
- Users belong to a company
- Subscriptions are company-based (not user-based)
- Roles and permissions are scoped per company
- Invitation system allows admins to invite users to their company

## Core Collections

### 1. Companies (`server/modules/companies/`)
- **Model**: Stores company information, owner, and settings
- **Service**: CRUD operations for companies
- **Controller**: HTTP handlers for company endpoints
- **Routes**: `/api/companies/*`

**Key Fields:**
- `id`: Unique company identifier
- `name`: Company name
- `slug`: URL-friendly identifier
- `ownerId`: User ID of the company owner
- `settings`: Company-specific settings (address, logo, etc.)
- `isActive`: Soft delete flag

### 2. Subscription Plans (`server/modules/subscription-plans/`)
- **Model**: Predefined subscription tiers
- **Service**: Manages subscription plans and initialization
- **Controller**: HTTP handlers for plan endpoints
- **Routes**: `/api/subscription-plans/*`

**Predefined Tiers:**
- **Free Trial**: 1 admin + 1 user (3 days)
- **Tier 1**: 1 admin + 10 users ($29.99/month)
- **Tier 2**: 1 admin + 25 users ($79.99/month)
- **Tier 3**: 1 admin + 50 users ($149.99/month)
- **Enterprise**: Unlimited users ($299.99/month)

**Key Fields:**
- `id`: Unique plan identifier
- `name`: Plan name
- `slug`: URL-friendly identifier
- `userLimit`: Maximum users (-1 for unlimited)
- `adminLimit`: Maximum admins (usually 1)
- `monthlyPrice`: Monthly subscription price
- `features`: Array of feature descriptions
- `isDefault`: Default plan for new signups

### 3. Subscriptions (`server/modules/subscriptions/`)
- **Model**: Company subscriptions to plans
- **Service**: Manages subscriptions and checks user limits
- **Controller**: HTTP handlers for subscription endpoints
- **Routes**: `/api/subscriptions/*`

**Key Fields:**
- `id`: Unique subscription identifier
- `companyId`: Company this subscription belongs to
- `planId`: Subscription plan ID
- `status`: active | expired | cancelled | suspended
- `startDate`: Subscription start date
- `expiryDate`: Subscription expiry date

### 4. Invitations (`server/modules/invitations/`)
- **Model**: User invitations to join a company
- **Service**: Manages invitation creation, acceptance, and validation
- **Controller**: HTTP handlers for invitation endpoints
- **Routes**: `/api/invitations/*`

**Key Fields:**
- `id`: Unique invitation identifier
- `companyId`: Company the user is being invited to
- `email`: Invitee email address
- `token`: Secure invitation token
- `roleId`: Role to assign when accepted
- `invitedBy`: User ID who sent the invitation
- `status`: pending | accepted | expired | cancelled
- `expiresAt`: Invitation expiry date

### 5. Users (Updated)
- **Schema Updated**: Added `companyId` field
- **Index**: Compound unique index on `(email, companyId)` for multi-tenant email uniqueness
- **Methods Updated**: `createUserWithPassword` now accepts `companyId` and `roleId`

### 6. Roles & Permissions (Updated)
- **Schemas Updated**: Added `companyId` field to both Role and Permission schemas
- **Indexes**: Compound unique indexes for company-scoped uniqueness
- **System Roles**: Roles with `companyId: null` are system-wide roles

## Signup Flow

### New Signup Process

1. **User submits signup form** with:
   - Email, password, firstName, lastName
   - **Company name** (new required field)

2. **Backend creates**:
   - Company record
   - Admin user (marked as "owner")
   - Subscription with Free Trial plan (3 days)
   - Links company to owner

3. **Session created** with:
   - User ID
   - Company ID
   - User details

### Signup Service (`server/modules/auth/signup-service.ts`)

```typescript
const result = await signupService.signup({
  email,
  password,
  firstName,
  lastName,
  companyName,
});
// Returns: { company, user, subscription }
```

## Invitation Flow

### Admin Invites User

1. **Admin creates invitation** via `/api/invitations`:
   - Email address
   - Optional role ID
   - Expiry (default 7 days)

2. **System validates**:
   - User limit not exceeded
   - Email not already in company
   - No pending invitation exists

3. **Invitation email sent** with link: `/invite/{token}`

### User Accepts Invitation

1. **User clicks link** → Opens signup form with pre-filled email
2. **User completes form** (password, firstName, lastName)
3. **System validates**:
   - Token is valid and not expired
   - User limit not exceeded
4. **User created** with:
   - Company association
   - Assigned role (if specified)
5. **Invitation marked as accepted**

## Company Isolation Middleware

### Middleware (`server/middleware/company-isolation.ts`)

- **`requireCompany`**: Ensures user has a company and sets `req.companyId`
- **`optionalCompany`**: Sets `req.companyId` if available, but doesn't require it

### Usage

```typescript
app.get("/api/employees", isAuthenticated, requireCompany, async (req, res) => {
  // req.companyId is guaranteed to be set
  const employees = await storage.getEmployeesByCompanyId(req.companyId);
  res.json(employees);
});
```

## Subscription User Limits

### Checking Limits

The `SubscriptionService` provides methods to check if a company can add more users:

```typescript
const canAdd = await subscriptionService.canAddUser(companyId, currentUserCount);
if (!canAdd) {
  throw new Error("User limit reached");
}
```

### User Limit Calculation

- **Free Trial**: 2 total (1 admin + 1 user)
- **Tier 1**: 11 total (1 admin + 10 users)
- **Tier 2**: 26 total (1 admin + 25 users)
- **Tier 3**: 51 total (1 admin + 50 users)
- **Enterprise**: Unlimited

## Database Schema Updates

### User Schema
```typescript
{
  // ... existing fields
  companyId: String, // NEW: Company association
  // Email uniqueness is now per company (compound index)
}
```

### Role Schema
```typescript
{
  // ... existing fields
  companyId: String, // NEW: Company association (null for system roles)
  // Role name uniqueness is now per company
}
```

### Permission Schema
```typescript
{
  // ... existing fields
  companyId: String, // NEW: Company association (null for system permissions)
  // Permission uniqueness is now per company
}
```

## API Endpoints

### Companies
- `POST /api/companies` - Create company
- `GET /api/companies/:id` - Get company by ID
- `GET /api/companies/slug/:slug` - Get company by slug
- `GET /api/companies/owner/:ownerId` - Get companies by owner
- `PATCH /api/companies/:id` - Update company
- `DELETE /api/companies/:id` - Delete company (soft delete)

### Subscription Plans
- `GET /api/subscription-plans` - List all plans (public)
- `GET /api/subscription-plans/:id` - Get plan by ID (public)
- `GET /api/subscription-plans/slug/:slug` - Get plan by slug (public)
- `GET /api/subscription-plans/default` - Get default plan (public)
- `POST /api/subscription-plans` - Create plan (admin)
- `PATCH /api/subscription-plans/:id` - Update plan (admin)
- `DELETE /api/subscription-plans/:id` - Delete plan (admin)
- `POST /api/subscription-plans/initialize` - Initialize default plans (admin)

### Subscriptions
- `POST /api/subscriptions` - Create subscription
- `GET /api/subscriptions/company/:companyId` - Get active subscription
- `GET /api/subscriptions/company/:companyId/all` - Get all subscriptions
- `GET /api/subscriptions/company/:companyId/status` - Get subscription status
- `PATCH /api/subscriptions/:id` - Update subscription
- `POST /api/subscriptions/:id/cancel` - Cancel subscription

### Invitations
- `GET /api/invitations/:token` - Get invitation by token (public)
- `POST /api/invitations/:token/accept` - Accept invitation (public)
- `POST /api/invitations` - Create invitation (authenticated)
- `GET /api/invitations/company/:companyId` - List invitations (authenticated)
- `POST /api/invitations/:id/cancel` - Cancel invitation (authenticated)

## Migration Notes

### Existing Data

For existing users without a company:
1. They will need to be migrated to a company
2. A migration script should be created to:
   - Create a company for each existing user
   - Associate the user as owner
   - Create a subscription with appropriate plan

### Backward Compatibility

- Old invitation system (stored in User model) is still supported but deprecated
- New invitations use the separate Invitation model
- Email uniqueness per company allows same email in different companies

## Next Steps

1. **Update Frontend**:
   - Add company name field to signup form
   - Update invitation acceptance flow
   - Add company selection/switching UI
   - Add subscription management UI

2. **Update Existing Modules**:
   - Employees: Add `companyId` and scope queries
   - Departments: Add `companyId` and scope queries
   - Attendance: Add `companyId` and scope queries
   - All other modules need company scoping

3. **Initialize Default Plans**:
   - Run initialization endpoint or script on first deployment
   - `POST /api/subscription-plans/initialize`

4. **Role-Permission System**:
   - Implement company-scoped role assignment
   - Create default roles per company (Owner, Admin, User)
   - Implement permission checking middleware

## Testing

### Test Signup Flow
1. Sign up with new email and company name
2. Verify company, user, and subscription are created
3. Verify user is marked as owner
4. Verify subscription is active with Free Trial plan

### Test Invitation Flow
1. As company owner, invite a user
2. Verify invitation email is sent
3. Accept invitation with token
4. Verify user is created with correct company
5. Verify user limit is enforced

### Test User Limits
1. Create subscription with Tier 1 (10 users)
2. Invite 10 users (should succeed)
3. Try to invite 11th user (should fail)

## Files Created/Modified

### New Files
- `server/modules/companies/` - Complete module
- `server/modules/subscription-plans/` - Complete module
- `server/modules/subscriptions/` - Complete module
- `server/modules/invitations/` - Complete module
- `server/modules/auth/signup-service.ts` - Signup service
- `server/middleware/company-isolation.ts` - Company isolation middleware

### Modified Files
- `server/storage.ts` - Updated User, Role, Permission schemas
- `server/routes.ts` - Updated signup flow, registered new routes
- `server/auth.ts` - Updated session to include companyId

