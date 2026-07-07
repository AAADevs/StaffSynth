import { prisma } from "../../src/services/prisma.service";
import { activeEmployeeFilter } from "./employee.filters";
import { archiveEmployeeOperationalData } from "./employee-archive.service";

type EmployeeTreeNode = {
  id: string;
  employeeId: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  position: string | null;
  status: string;
  department: { id: string; name: string } | null;
  reportingManagerId: string | null;
  directReports: EmployeeTreeNode[];
};

function employeeNotFoundError(): Error {
  const err = new Error("Employee not found") as Error & { statusCode: number };
  err.statusCode = 404;
  return err;
}

function badRequestError(message: string): Error {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = 400;
  return err;
}

function applyInactiveAtOnStatusChange(
  employeeData: Record<string, unknown>,
  previousStatus: string,
): void {
  if (!("status" in employeeData) || employeeData.status == null) {
    return;
  }

  const nextStatus = String(employeeData.status);
  if (nextStatus !== "active" && previousStatus === "active") {
    employeeData.inactiveAt = new Date();
    return;
  }

  if (nextStatus === "active" && previousStatus !== "active") {
    employeeData.inactiveAt = null;
  }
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
  private employeeSummarySelect = {
    id: true,
    employeeId: true,
    firstName: true,
    lastName: true,
    email: true,
    phone: true,
    position: true,
    status: true,
    reportingManagerId: true,
    department: { select: { id: true, name: true } },
  } as const;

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

    const status = data.status || "active";
    return prisma.employee.create({
      data: {
        employeeId: data.employeeId,
        firstName: data.firstName,
        lastName: data.lastName,
        email: data.email || null,
        phone: data.phone || null,
        position: data.position || "",
        status,
        inactiveAt: status !== "active" ? new Date() : null,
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
        photoUrl: typeof data.photoUrl === "string" ? data.photoUrl.trim() || null : null,
      },
    });
  }

  async getAll(tenantId: string) {
    return prisma.employee.findMany({
      where: { tenantId, ...activeEmployeeFilter },
      include: {
        department: true,
        shift: true,
        reportingManager: {
          select: this.employeeSummarySelect,
        },
      },
    });
  }

  async getById(id: string, tenantId: string) {
    return prisma.employee.findFirst({
      where: { id, tenantId, ...activeEmployeeFilter },
      include: {
        department: true,
        shift: true,
        reportingManager: {
          select: this.employeeSummarySelect,
        },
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

    const { reportingManagerId: _reportingManagerId, ...employeeData } = data;
    if (typeof employeeData.photoUrl === "string") {
      employeeData.photoUrl = employeeData.photoUrl.trim() || null;
    }

    applyInactiveAtOnStatusChange(employeeData, employee.status);

    const updatedEmployee = await prisma.employee.update({
      where: { id },
      data: employeeData,
      include: {
        department: true,
        shift: true,
        reportingManager: {
          select: this.employeeSummarySelect,
        },
      },
    });

    if (employeeData.status && employeeData.status !== "active") {
      await prisma.employee.updateMany({
        where: { tenantId, reportingManagerId: id },
        data: { reportingManagerId: null },
      });
    }

    return updatedEmployee;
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

      await tx.employee.updateMany({
        where: { tenantId, reportingManagerId: id },
        data: { reportingManagerId: null },
      });

      await tx.employee.update({
        where: { id },
        data: {
          deletedAt: new Date(),
          status: "inactive",
          inactiveAt: new Date(),
          employeeId: `${employee.employeeId}${deletedSuffix}`,
          biometricId: null,
          deviceUserId: null,
        },
      });

      return archived;
    });
  }

  async assignReportingManager(
    employeeId: string,
    reportingManagerId: string | null,
    tenantId: string,
  ) {
    const employee = await prisma.employee.findFirst({
      where: { id: employeeId, tenantId, status: "active", ...activeEmployeeFilter },
      select: { id: true },
    });

    if (!employee) {
      throw employeeNotFoundError();
    }

    if (!reportingManagerId) {
      return prisma.employee.update({
        where: { id: employeeId },
        data: { reportingManagerId: null },
        include: {
          department: true,
          shift: true,
          reportingManager: { select: this.employeeSummarySelect },
        },
      });
    }

    if (employeeId === reportingManagerId) {
      throw badRequestError("An employee cannot be their own reporting manager.");
    }

    const manager = await prisma.employee.findFirst({
      where: {
        id: reportingManagerId,
        tenantId,
        status: "active",
        ...activeEmployeeFilter,
      },
      select: { id: true },
    });

    if (!manager) {
      throw badRequestError("Reporting manager must be an active employee in the same tenant.");
    }

    await this.assertNoCircularReporting(employeeId, reportingManagerId, tenantId);

    return prisma.employee.update({
      where: { id: employeeId },
      data: { reportingManagerId },
      include: {
        department: true,
        shift: true,
        reportingManager: { select: this.employeeSummarySelect },
      },
    });
  }

  async getMyReportingManager(userId: string, tenantId: string) {
    const employeeId = await this.getLinkedEmployeeId(userId, tenantId);

    const employee = await prisma.employee.findFirst({
      where: { id: employeeId, tenantId, ...activeEmployeeFilter },
      select: {
        id: true,
        reportingManager: { select: this.employeeSummarySelect },
      },
    });

    if (!employee) {
      throw employeeNotFoundError();
    }

    return employee.reportingManager;
  }

  async getMyDirectReports(userId: string, tenantId: string) {
    const managerEmployeeId = await this.getLinkedEmployeeId(userId, tenantId);

    return prisma.employee.findMany({
      where: {
        tenantId,
        reportingManagerId: managerEmployeeId,
        status: "active",
        ...activeEmployeeFilter,
      },
      select: this.employeeSummarySelect,
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    });
  }

  async getOrgTree(tenantId: string): Promise<EmployeeTreeNode[]> {
    const employees = await prisma.employee.findMany({
      where: { tenantId, status: "active", ...activeEmployeeFilter },
      select: this.employeeSummarySelect,
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    });

    const nodes = new Map<string, EmployeeTreeNode>();
    for (const employee of employees) {
      nodes.set(employee.id, { ...employee, directReports: [] });
    }

    const roots: EmployeeTreeNode[] = [];
    for (const node of nodes.values()) {
      const manager = node.reportingManagerId ? nodes.get(node.reportingManagerId) : null;
      if (manager) {
        manager.directReports.push(node);
      } else {
        roots.push(node);
      }
    }

    return roots;
  }

  private async getLinkedEmployeeId(userId: string, tenantId: string): Promise<string> {
    const user = await prisma.user.findFirst({
      where: { id: userId, tenantId, isActive: true },
      select: { employeeId: true },
    });

    if (!user?.employeeId) {
      throw badRequestError("User is not linked to an employee profile.");
    }

    return user.employeeId;
  }

  private async assertNoCircularReporting(
    employeeId: string,
    reportingManagerId: string,
    tenantId: string,
  ) {
    const visited = new Set<string>();
    let currentManagerId: string | null = reportingManagerId;

    while (currentManagerId) {
      if (currentManagerId === employeeId) {
        throw badRequestError("Circular reporting hierarchy is not allowed.");
      }

      if (visited.has(currentManagerId)) {
        throw badRequestError("Existing reporting hierarchy contains a cycle.");
      }
      visited.add(currentManagerId);

      const manager: { reportingManagerId: string | null } | null =
        await prisma.employee.findFirst({
          where: { id: currentManagerId, tenantId, ...activeEmployeeFilter },
          select: { reportingManagerId: true },
        });

      currentManagerId = manager?.reportingManagerId ?? null;
    }
  }
}
