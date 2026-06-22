/**
 * One-time fix: clear mistaken Attendance.deletedAt flags on active employees.
 * Run: npx tsx scripts/restore-active-attendance.ts
 */
import { prisma } from "../src/services/prisma.service";

async function main() {
  const tenants = await prisma.tenant.findMany({ select: { id: true, name: true } });
  let total = 0;

  for (const tenant of tenants) {
    const result = await prisma.attendance.updateMany({
      where: {
        tenantId: tenant.id,
        deletedAt: { not: null },
        employee: { deletedAt: null },
      },
      data: { deletedAt: null },
    });
    if (result.count > 0) {
      console.log(`Restored ${result.count} attendance row(s) for tenant ${tenant.name ?? tenant.id}`);
    }
    total += result.count;
  }

  console.log(`Done. Total restored: ${total}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
