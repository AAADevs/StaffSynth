import { PrismaClient, Role } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

const RESOURCES = [
  "dashboard", "employees", "departments", "shifts", 
  "attendance", "payroll", "reports", "users", 
  "settings", "integrations", "biometric_devices"
];
const ACTIONS = ["view", "create", "edit", "delete"];

async function main() {
  console.log("Starting seed process...");

  // 1. Create/Upsert Default Tenant
  const tenant = await prisma.tenant.upsert({
    where: { id: '81a28976-bfa6-4e52-bcf4-65e29f760219' },
    update: {},
    create: {
      id: '81a28976-bfa6-4e52-bcf4-65e29f760219',
      name: 'Main Headquarters',
    },
  });

  // 2. Generate and Seed Permissions
  console.log("Seeding permissions...");
  const permissionsData = RESOURCES.flatMap((resource) =>
    ACTIONS.map((action) => ({
      resource,
      action,
      description: `${action} ${resource.replace("_", " ")}`,
    }))
  );

  // We use a loop or multiple creates because 'createMany' doesn't return the IDs 
  // we need to link them to the role in the same script easily.
  await Promise.all(
    permissionsData.map((p) =>
      prisma.permission.upsert({
        where: { 
          // Ensure your Prisma schema has @@unique([resource, action])
          resource_action: { resource: p.resource, action: p.action } 
        },
        update: {},
        create: p,
      })
    )
  );

  // 3. Fetch all permission IDs to link to Super Admin
  const allPermissions = await prisma.permission.findMany();
  
  // 4. Create/Upsert the "Super Admin" Role Definition for this tenant
  const superAdminRole = await prisma.roleDefinition.upsert({
    where: { 
      tenantId_name: { tenantId: tenant.id, name: 'Super Admin' } 
    },
    update: {
      permissions: {
        set: allPermissions.map(p => ({ id: p.id }))
      }
    },
    create: {
      name: 'Super Admin',
      description: 'Full system access with all permissions',
      tenantId: tenant.id,
      permissions: {
        connect: allPermissions.map(p => ({ id: p.id }))
      }
    },
  });

  // 5. Create/Upsert the Admin User and link the role
  const hashedPassword = await bcrypt.hash('admin123', 10);
  const user = await prisma.user.upsert({
    where: { email: 'admin@staffsynth.com' },
    update: {
      customRoleId: superAdminRole.id,
      role: Role.SUPER_ADMIN // Using your Enum
    },
    create: {
      email: 'admin@staffsynth.com',
      password: hashedPassword,
      name: 'System Admin',
      tenantId: tenant.id,
      role: Role.SUPER_ADMIN,
      customRoleId: superAdminRole.id,
    },
  });

  console.log('Seeding finished:');
  console.log(`- Tenant: ${tenant.name}`);
  console.log(`- User: ${user.email}`);
  console.log(`- Role: ${superAdminRole.name} with ${allPermissions.length} permissions`);
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
