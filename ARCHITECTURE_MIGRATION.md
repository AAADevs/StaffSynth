# Architecture Migration Guide

## Overview

This document outlines the migration from the current codebase structure to a clean CRM-style architecture inspired by Bitrix24.

## New Directory Structure

```
src/
  core/
    middleware/        # Express middleware (auth, error handling, etc.)
    utils/             # Shared utility functions
    constants/         # Application constants
    errors/            # Custom error classes
  modules/
    auth/              # Authentication module
      controller.ts
      service.ts
      routes.ts
      model.ts
      types.ts
    users/             # User management module
    employees/         # Employee management module
    roles/             # Role management module
    permissions/       # Permission system
    attendance/        # Attendance tracking module
    departments/       # Department management module
    settings/          # System settings module
    hr/                # HR operations module
    crm/               # CRM features module
  config/              # Configuration files
  shared/              # Shared types and schemas
  app.ts               # Express app setup
  server.ts            # Server entry point
```

## Bitrix24-Style Role System

### Default Roles

1. **Super Admin** - Full system access
2. **Company Admin** - Company-wide management
3. **HR Manager** - HR operations and reporting
4. **Team Lead** - Team management and approvals
5. **Employee** - Basic access to own data

### Permission System

Permissions are stored in `src/modules/permissions/permissions.map.ts` and follow the format:
- Resource:Action (e.g., `employees:view`, `users:manage`)

## Workspace/Tenant Isolation

Each user belongs to a workspace. All data access is scoped to the user's workspace to ensure multi-tenant isolation.

## Migration Steps

### Phase 1: Core Infrastructure ✅
- [x] Create directory structure
- [x] Create core constants
- [x] Create error classes
- [x] Create permission system
- [x] Create default roles

### Phase 2: Module Migration
- [ ] Migrate auth module
- [ ] Migrate users module
- [ ] Migrate employees module
- [ ] Migrate roles module
- [ ] Migrate permissions module
- [ ] Migrate attendance module
- [ ] Migrate departments module
- [ ] Migrate settings module
- [ ] Migrate HR module
- [ ] Migrate CRM module

### Phase 3: Frontend Reorganization
- [ ] Organize components by module
- [ ] Update routing structure
- [ ] Apply Bitrix24-style navigation
- [ ] Apply color theme

### Phase 4: Integration & Testing
- [ ] Update all imports
- [ ] Fix broken paths
- [ ] Test compilation
- [ ] Test functionality

## Module Structure Template

Each module should follow this structure:

```typescript
// controller.ts - Request/response handling
export class UserController {
  async getUsers(req, res) { ... }
  async createUser(req, res) { ... }
}

// service.ts - Business logic
export class UserService {
  async getAllUsers(workspaceId: string) { ... }
  async createUser(data: CreateUserDto) { ... }
}

// routes.ts - Route definitions
export function registerUserRoutes(app: Express) { ... }

// model.ts - Data models (if needed)
export interface User { ... }

// types.ts - TypeScript types
export type CreateUserDto = { ... }
```

## Color Theme

Inspired by crosswayconsulting.com:
- **Primary**: Navy Blue (#1e3a5f)
- **Accent**: Bright Blue (#3b82f6)
- **Background**: White (#ffffff)
- **Text**: Grey (#4b5563)

## Next Steps

1. Review this architecture
2. Begin module-by-module migration
3. Test each module after migration
4. Update documentation

## Notes

- **DO NOT** delete existing logic - only reorganize
- Maintain backward compatibility where possible
- Update imports incrementally
- Test thoroughly after each module migration

