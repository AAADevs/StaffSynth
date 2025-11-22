# StaffSynth - CRM-Style Architecture

## Overview

StaffSynth has been refactored into a clean, modular CRM-style architecture inspired by Bitrix24. The codebase is now organized into logical modules with clear separation of concerns.

## Architecture

### Directory Structure

```
src/
├── core/                    # Core application infrastructure
│   ├── middleware/         # Express middleware
│   ├── utils/              # Shared utilities
│   ├── constants/          # Application constants
│   └── errors/             # Custom error classes
│
├── modules/                # Feature modules
│   ├── auth/              # Authentication
│   ├── users/             # User management
│   ├── employees/         # Employee management
│   ├── roles/             # Role management
│   ├── permissions/        # Permission system
│   ├── attendance/        # Attendance tracking
│   ├── departments/       # Department management
│   ├── settings/          # System settings
│   ├── hr/                # HR operations
│   └── crm/               # CRM features
│
├── config/                 # Configuration files
├── shared/                 # Shared types and schemas
├── app.ts                  # Express app setup
└── server.ts              # Server entry point
```

### Module Structure

Each module follows a consistent structure:

```
modules/{module-name}/
├── controller.ts    # Request/response handling
├── service.ts       # Business logic
├── routes.ts        # Route definitions
├── model.ts         # Data models
└── types.ts         # TypeScript types
```

## Bitrix24-Style Role System

### Default Roles

1. **Super Admin**
   - Full system access
   - Can manage all users and settings
   - System role (cannot be deleted)

2. **Company Admin**
   - Company-wide management
   - Can manage employees, attendance, payroll
   - Can manage users (except Super Admin)
   - System role

3. **HR Manager**
   - HR operations and reporting
   - Can manage employees, attendance, payroll
   - Can view reports
   - System role

4. **Team Lead**
   - Team management
   - Can view and manage team members
   - Can approve requests
   - Can view reports
   - System role

5. **Employee**
   - Basic access
   - Can view own data
   - Limited permissions
   - System role

### Permission System

Permissions follow the format: `resource:action`

**Resources:**
- dashboard, employees, departments, shifts, attendance, payroll, reports, users, roles, permissions, settings, integrations, biometric_devices, crm, hr

**Actions:**
- view, create, edit, delete, manage

**Examples:**
- `employees:view` - View employees
- `users:manage` - Full user management
- `settings:edit` - Edit settings

## Workspace/Tenant Isolation

Each user belongs to a workspace. All data access is automatically scoped to the user's workspace, ensuring complete multi-tenant isolation.

### Implementation

- Users have a `workspaceId` field
- All queries filter by `workspaceId`
- Middleware ensures workspace access
- Resources are isolated per workspace

## Color Theme

Inspired by crosswayconsulting.com:

- **Primary (Navy Blue)**: `#1e3a5f`
- **Accent (Bright Blue)**: `#3b82f6`
- **Background**: `#ffffff`
- **Text**: `#4b5563`
- **Border**: `#e5e7eb`

## Frontend Navigation

### Main Sections

1. **CRM Section**
   - Contacts
   - Deals
   - Tasks
   - Activities

2. **HR Section**
   - Employees
   - Attendance
   - Payroll
   - Reports

3. **Settings Section**
   - Roles & Permissions
   - Company Settings
   - Integrations
   - Biometric Devices

4. **Profile Section**
   - User Profile
   - Preferences
   - Security

## Development

### Adding a New Module

1. Create module directory: `src/modules/{module-name}/`
2. Create required files:
   - `types.ts` - TypeScript types
   - `model.ts` - Data models
   - `service.ts` - Business logic
   - `controller.ts` - Request handlers
   - `routes.ts` - Route definitions
3. Register routes in `app.ts`
4. Add permissions to `modules/permissions/permissions.map.ts`

### Error Handling

Use custom error classes from `src/core/errors/`:

```typescript
import { NotFoundError, ValidationError } from "@/core/errors";

throw new NotFoundError("User", userId);
throw new ValidationError("Invalid email", { email: "Must be valid" });
```

### Authentication

Use middleware from `src/core/middleware/`:

```typescript
import { isAuthenticated, requireWorkspace } from "@/core/middleware/auth.middleware";

router.get("/users", isAuthenticated, requireWorkspace, controller.getUsers);
```

## Migration Status

### ✅ Completed
- Core infrastructure (constants, errors, middleware)
- Permission system
- Default roles
- Directory structure

### 🚧 In Progress
- Module migration (auth, users, employees, etc.)
- Frontend reorganization
- Import path updates

### 📋 Pending
- Workspace isolation implementation
- Frontend navigation restructuring
- Color theme application
- Comprehensive testing

## Notes

- All existing logic has been preserved
- Backward compatibility maintained where possible
- Incremental migration approach
- Test after each module migration

## Contributing

When adding new features:
1. Follow the module structure
2. Add appropriate permissions
3. Implement workspace isolation
4. Update documentation
5. Write tests

