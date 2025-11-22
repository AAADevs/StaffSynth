# Complete Refactoring Migration Guide

## What Has Been Created

### ✅ Core Infrastructure

1. **Directory Structure**
   - `src/core/` - Core application infrastructure
   - `src/modules/` - Feature modules
   - `src/config/` - Configuration files

2. **Core Files Created**
   - `src/core/constants/index.ts` - Application constants
   - `src/core/errors/index.ts` - Custom error classes
   - `src/core/middleware/auth.middleware.ts` - Authentication middleware
   - `src/core/middleware/error.middleware.ts` - Error handling middleware
   - `src/core/utils/workspace.util.ts` - Workspace/tenant utilities

3. **Permission System**
   - `src/modules/permissions/permissions.map.ts` - Complete permission definitions
   - Bitrix24-style resource:action format
   - Permission groups for easier management

4. **Role System**
   - `src/modules/roles/defaultRoles.ts` - Default roles (Super Admin, Company Admin, HR Manager, Team Lead, Employee)
   - Legacy role mapping for backward compatibility

5. **Module Templates**
   - `src/modules/users/types.ts` - Example types
   - `src/modules/users/model.ts` - Example model

6. **Documentation**
   - `README_ARCHITECTURE.md` - Complete architecture documentation
   - `ARCHITECTURE_MIGRATION.md` - Migration roadmap

## Next Steps for Complete Migration

### Phase 1: Server-Side Module Migration

#### 1. Auth Module
**Files to migrate:**
- `server/auth.ts` → `src/modules/auth/service.ts`
- Create `src/modules/auth/controller.ts`
- Create `src/modules/auth/routes.ts`
- Create `src/modules/auth/types.ts`

**Steps:**
```bash
# Create auth module files
mkdir -p src/modules/auth
# Move and refactor auth.ts logic into service.ts
# Create controller for request handling
# Create routes file
# Update imports in app.ts
```

#### 2. Users Module
**Files to migrate:**
- Extract user-related routes from `server/routes.ts` → `src/modules/users/routes.ts`
- Create `src/modules/users/service.ts` (extract from storage)
- Create `src/modules/users/controller.ts`
- Types already created in `src/modules/users/types.ts`

#### 3. Employees Module
**Files to migrate:**
- Extract employee routes → `src/modules/employees/routes.ts`
- Create service, controller, types, model

#### 4. Continue for all modules...
- roles, permissions, attendance, departments, settings, hr, crm

### Phase 2: Update Server Entry Points

1. **Create `src/app.ts`**
   - Express app setup
   - Middleware registration
   - Route registration

2. **Create `src/server.ts`**
   - Server startup
   - Database connection
   - Error handling

3. **Update `server/index.ts`**
   - Import from new structure
   - Or replace with `src/server.ts`

### Phase 3: Frontend Reorganization

#### 1. Organize Components by Module
```
client/src/
├── modules/
│   ├── auth/
│   │   └── components/
│   ├── users/
│   │   └── components/
│   ├── employees/
│   │   └── components/
│   └── ...
```

#### 2. Update Navigation Structure
Create Bitrix24-style navigation:
- CRM Section
- HR Section
- Settings Section
- Profile Section

#### 3. Apply Color Theme
Update `client/src/index.css` with:
- Navy Blue (#1e3a5f) as primary
- Bright Blue (#3b82f6) as accent
- White and grey for backgrounds

### Phase 4: Workspace Isolation

1. Add `workspaceId` to all relevant models
2. Update all queries to filter by workspace
3. Add workspace middleware to routes
4. Update frontend to include workspace context

### Phase 5: Import Path Updates

1. Update all imports to use new paths
2. Configure TypeScript path aliases in `tsconfig.json`:
```json
{
  "compilerOptions": {
    "paths": {
      "@core/*": ["src/core/*"],
      "@modules/*": ["src/modules/*"],
      "@shared/*": ["shared/*"]
    }
  }
}
```

3. Update Vite config for path resolution

## Migration Strategy

### Incremental Approach (Recommended)

1. **Start with one module** (e.g., users)
2. **Migrate completely** - routes, service, controller, types
3. **Test thoroughly** - ensure everything works
4. **Move to next module** - repeat process
5. **Update imports incrementally** - fix as you go

### Big Bang Approach (Risky)

1. Migrate all modules at once
2. Update all imports
3. Fix all broken paths
4. Test everything

**Warning:** This approach is error-prone and can break the application.

## Testing Checklist

After each module migration:

- [ ] Module routes work
- [ ] Service functions work
- [ ] Controller handles requests correctly
- [ ] Types are correct
- [ ] Imports are updated
- [ ] No TypeScript errors
- [ ] No runtime errors
- [ ] Frontend can access the module

## Common Issues & Solutions

### Issue: Import paths not resolving
**Solution:** Update `tsconfig.json` and `vite.config.ts` path aliases

### Issue: Circular dependencies
**Solution:** Review module dependencies, use dependency injection

### Issue: Missing workspace context
**Solution:** Ensure middleware adds workspace to request

### Issue: Permission checks failing
**Solution:** Verify permission strings match `permissions.map.ts`

## File Mapping Reference

### Server Files → New Structure

| Old Location | New Location |
|-------------|--------------|
| `server/auth.ts` | `src/modules/auth/service.ts` |
| `server/routes.ts` (user routes) | `src/modules/users/routes.ts` |
| `server/storage.ts` (user methods) | `src/modules/users/service.ts` |
| `server/permissions.ts` | `src/modules/permissions/permissions.map.ts` |
| `server/index.ts` | `src/server.ts` |

### Client Files → New Structure

| Old Location | New Location |
|-------------|--------------|
| `client/src/pages/users.tsx` | `client/src/modules/users/pages/users.tsx` |
| `client/src/components/user-*.tsx` | `client/src/modules/users/components/` |
| `client/src/lib/permissions.ts` | `client/src/modules/permissions/` |

## Completion Criteria

The refactoring is complete when:

- [ ] All modules follow the standard structure
- [ ] All imports use new paths
- [ ] TypeScript compiles without errors
- [ ] Application runs without runtime errors
- [ ] All features work as before
- [ ] Workspace isolation is implemented
- [ ] Frontend navigation is organized
- [ ] Color theme is applied
- [ ] Documentation is complete

## Support

If you encounter issues during migration:

1. Check the error message
2. Verify import paths
3. Ensure module structure is correct
4. Review the architecture documentation
5. Test incrementally

## Notes

- **Preserve all existing logic** - only reorganize
- **Maintain backward compatibility** where possible
- **Test after each change** - don't wait until the end
- **Document as you go** - update README with changes

Good luck with the migration! 🚀

