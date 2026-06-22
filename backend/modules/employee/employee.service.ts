import { prisma } from "../../src/services/prisma.service";
import { activeEmployeeFilter } from "./employee.filters";
import { archiveEmployeeOperationalData } from "./employee-archive.service";

function employeeNotFoundError(): Error {
  const err = new Error("Employee not found") as Error & { statusCode: number };
  err.statusCode = 404;
  return err;
}

async function assertActiveDepartment(departmentId: string, tenantId: string) {
  const departments = await prisma.$queryRaw<Array<{ isActive: boolean }>>`
    SELECT "isActive"
    FROM "Department"
    WHERE "id" = ${departmentId} AND "tenantId" = ${tenantId}
    LIMIT 1
  `;
  const department = departments[0];

  if (!department) {
    throw new Error("Department not found");
  }

  if (!department.isActive) {
    throw new Error("Cannot assign employee to a disabled department.");
  }
}

export class EmployeeService {
  async create(data: any, tenantId: string) {
    await assertActiveDepartment(data.departmentId, tenantId);

    const existing = await prisma.employee.findFirst({
      where: {
        tenantId,
        employeeId: data.employeeId,
        ...activeEmployeeFilter,
      },
    });

    if (existing) {
      throw new Error("Employee ID already exists for this tenant.");
    }
    return prisma.employee.create({
      data: {
        employeeId: data.employeeId,
        firstName: data.firstName,
        lastName: data.lastName,
        email: data.email || null,
        phone: data.phone || null,
        position: data.position || "",
        status: data.status || "active",
        biometricId: data.biometricId,

        tenantId: tenantId,
        departmentId: data.departmentId,
        shiftId: data.shiftId,

        salaryType: data.salaryType || "MONTHLY",
        basicSalary: data.basicSalary,
        medicalAllowance: data.medicalAllowance,
        transportationAllowance: data.transportationAllowance,
        overtimeRate: data.overtimeRate || 1.5,
        overtimeEligible: data.overtimeEligible === true,
        currency: data.currency || "PKR",
        isExemptEmployee: !!data.isExemptEmployee,

        hourlyRate: data.hourlyRate ? data.hourlyRate : null,
        overtimeHourlyRate: data.overtimeHourlyRate ? data.overtimeHourlyRate : null,
        monthlyTaxDeduction: data.monthlyTaxDeduction ? data.monthlyTaxDeduction : null,
      },
    });
  }

  async getAll(tenantId: string) {
    return prisma.employee.findMany({
      where: { tenantId, ...activeEmployeeFilter },
      include: {
        department: true,
        shift: true,
      },
    });
  }

  async getById(id: string, tenantId: string) {
    return prisma.employee.findFirst({
      where: { id, tenantId, ...activeEmployeeFilter },
      include: {
        department: true,
        shift: true,
      },
    });
  }

  async update(id: string, data: any, tenantId: string) {
    const employee = await this.getById(id, tenantId);
    if (!employee) {
      throw employeeNotFoundError();
    }

    if (data.departmentId && data.departmentId !== employee.departmentId) {
      await assertActiveDepartment(data.departmentId, tenantId);
    }

    return prisma.employee.update({
      where: { id },
      data,
      include: {
        department: true,
        shift: true,
      },
    });
  }

  async softDelete(id: string, tenantId: string) {
    const employee = await this.getById(id, tenantId);
    if (!employee) {
      throw employeeNotFoundError();
    }

    const deletedSuffix = `_deleted_${Date.now()}`;

    return prisma.$transaction(async (tx) => {
      const archived = await archiveEmployeeOperationalData(id, tenantId, tx);

      await tx.user.updateMany({
        where: { employeeId: id, tenantId },
        data: { employeeId: null },
      });

      await tx.employee.update({
        where: { id },
        data: {
          deletedAt: new Date(),
          status: "inactive",
          employeeId: `${employee.employeeId}${deletedSuffix}`,
          biometricId: null,
          deviceUserId: null,
        },
      });

      return archived;
    });
  }
}
