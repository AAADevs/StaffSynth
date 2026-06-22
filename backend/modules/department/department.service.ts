import { prisma } from '../../src/services/prisma.service';

type DepartmentRow = {
  id: string;
  name: string;
  isActive: boolean;
  tenantId: string;
  createdAt: Date;
  updatedAt: Date;
};

function departmentNotFoundError(): Error {
  const err = new Error("Department not found") as Error & { statusCode: number };
  err.statusCode = 404;
  return err;
}

export class DepartmentService {
  async create(payload: { name: string; isActive?: boolean }, tenantId: string) {
    const department = await prisma.department.create({
        data: {             
        name: payload.name,
        tenantId: tenantId,
      },
      });

    if (payload.isActive === false) {
      await prisma.$executeRaw`
        UPDATE "Department"
        SET "isActive" = false
        WHERE "id" = ${department.id} AND "tenantId" = ${tenantId}
      `;
    }

    return this.getById(department.id, tenantId);
  }

  async getAll(tenantId: string) {
    return prisma.$queryRaw<DepartmentRow[]>`
      SELECT "id", "name", "isActive", "tenantId", "createdAt", "updatedAt"
      FROM "Department"
      WHERE "tenantId" = ${tenantId}
      ORDER BY "createdAt" DESC
    `;
  }

  async getById(id: string, tenantId: string) {
    const departments = await prisma.$queryRaw<DepartmentRow[]>`
      SELECT "id", "name", "isActive", "tenantId", "createdAt", "updatedAt"
      FROM "Department"
      WHERE "id" = ${id} AND "tenantId" = ${tenantId}
      LIMIT 1
    `;
    return departments[0] ?? null;
  }

  async update(id: string, payload: { name?: string; isActive?: boolean }, tenantId: string) {
    const department = await this.getById(id, tenantId);
    if (!department) {
      throw departmentNotFoundError();
    }

    if (payload.name !== undefined) {
      await prisma.department.update({
        where: { id },
        data: { name: payload.name },
      });
    }

    if (payload.isActive !== undefined) {
      await prisma.$executeRaw`
        UPDATE "Department"
        SET "isActive" = ${payload.isActive}, "updatedAt" = NOW()
        WHERE "id" = ${id} AND "tenantId" = ${tenantId}
      `;
    }

    return this.getById(id, tenantId);
  }

  async disable(id: string, tenantId: string) {
    const department = await this.getById(id, tenantId);
    if (!department) {
      throw departmentNotFoundError();
    }

    const assignedEmployees = await prisma.employee.count({
      where: {
        tenantId,
        departmentId: id,
        deletedAt: null,
      },
    });

    if (assignedEmployees > 0) {
      const err = new Error(
        "Cannot disable department with assigned employees. Please delete or reassign employees first.",
      ) as Error & { statusCode: number };
      err.statusCode = 409;
      throw err;
    }

    await prisma.$executeRaw`
      UPDATE "Department"
      SET "isActive" = false, "updatedAt" = NOW()
      WHERE "id" = ${id} AND "tenantId" = ${tenantId}
    `;

    return this.getById(id, tenantId);
  }
}
