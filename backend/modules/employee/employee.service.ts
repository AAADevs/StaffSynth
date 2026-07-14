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

const EMPLOYEE_DOCUMENT_TYPES = [
  "NIC_FRONT",
  "NIC_BACK",
  "QUALIFICATION",
  "EMPLOYER_CERTIFICATE",
  "PASSPORT",
  "ADDITIONAL_CERTIFICATES",
  "RESUME",
  "APPOINTMENT_LETTER",
  "EXPERIENCE_CERTIFICATE",
  "SIGNED_CONTRACT",
  "NDA",
  "OTHER_DOCUMENTS",
] as const;

const DOCUMENT_FIELD_TO_TYPE: Record<string, (typeof EMPLOYEE_DOCUMENT_TYPES)[number]> = {
  nicFrontDocumentUrl: "NIC_FRONT",
  nicBackDocumentUrl: "NIC_BACK",
  qualificationDocumentUrl: "QUALIFICATION",
  employerCertificateUrl: "EMPLOYER_CERTIFICATE",
  passportDocumentUrl: "PASSPORT",
  additionalCertificatesUrl: "ADDITIONAL_CERTIFICATES",
  resumeDocumentUrl: "RESUME",
  appointmentLetterUrl: "APPOINTMENT_LETTER",
  experienceCertificateUrl: "EXPERIENCE_CERTIFICATE",
  signedContractUrl: "SIGNED_CONTRACT",
  ndaDocumentUrl: "NDA",
  otherDocumentsUrl: "OTHER_DOCUMENTS",
};

function emptyToNull(value: unknown): string | null {
  if (value == null) return null;
  const trimmed = String(value).trim();
  return trimmed ? trimmed : null;
}

function parseOptionalDate(value: unknown): Date | null {
  const raw = emptyToNull(value);
  if (!raw) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

function extractEmployeeDocumentFields(data: Record<string, unknown>) {
  const employeePayload = { ...data };

  for (const field of Object.keys(DOCUMENT_FIELD_TO_TYPE)) {
    delete employeePayload[field];
  }

  const hasDocumentFields = Object.keys(DOCUMENT_FIELD_TO_TYPE).some((field) => field in data);

  const documents = Object.entries(DOCUMENT_FIELD_TO_TYPE).map(([field, documentType]) => ({
    documentType,
    fileUrl: typeof data[field] === "string" ? data[field].trim() : "",
  }));

  return { employeeData: employeePayload as any, documents, hasDocumentFields };
}

function normalizeEmployeeWriteData(data: Record<string, unknown>) {
  const next = { ...data };

  if ("hireDate" in next) next.hireDate = parseOptionalDate(next.hireDate);
  if ("dateOfBirth" in next) next.dateOfBirth = parseOptionalDate(next.dateOfBirth);

  if ("reportingManagerId" in next) {
    next.reportingManagerId = emptyToNull(next.reportingManagerId);
  }

  const nullableStrings = [
    "maritalStatus",
    "nationality",
    "nationalId",
    "country",
    "province",
    "city",
    "emergencyContactName",
    "emergencyContactRelationship",
    "emergencyContactPhone",
    "employmentType",
    "probationPeriod",
    "companyName",
    "branch",
    "team",
    "designation",
    "workLocation",
    "workMode",
    "payrollGroup",
    "payFrequency",
    "bankName",
    "accountTitle",
    "accountNumber",
    "iban",
    "bankBranchName",
    "taxNumber",
    "taxCategory",
    "biometricId",
    "position",
    "email",
    "phone",
  ] as const;

  for (const key of nullableStrings) {
    if (key in next) {
      next[key] = emptyToNull(next[key]);
    }
  }

  return next;
}

async function syncEmployeeDocuments(
  employeeId: string,
  documents: Array<{ documentType: string; fileUrl: string }>,
) {
  for (const documentType of EMPLOYEE_DOCUMENT_TYPES) {
    const incoming = documents.find((doc) => doc.documentType === documentType);
    const fileUrl = incoming?.fileUrl ?? "";
    const existing = await prisma.employeeDocument.findFirst({
      where: { employeeId, documentType },
    });

    if (fileUrl) {
      if (existing) {
        await prisma.employeeDocument.update({
          where: { id: existing.id },
          data: { fileUrl },
        });
      } else {
        await prisma.employeeDocument.create({
          data: { employeeId, documentType, fileUrl },
        });
      }
      continue;
    }

    if (existing) {
      await prisma.employeeDocument.delete({ where: { id: existing.id } });
    }
  }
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
    const { employeeData: rawEmployeeData, documents, hasDocumentFields } =
      extractEmployeeDocumentFields(data);
    const employeeData = normalizeEmployeeWriteData(rawEmployeeData);

    const employee = await prisma.employee.create({
      data: {
        employeeId: employeeData.employeeId,
        firstName: employeeData.firstName,
        lastName: employeeData.lastName,
        email: employeeData.email || null,
        phone: employeeData.phone || null,
        position: employeeData.position || "",
        status,
        hireDate: employeeData.hireDate ?? null,
        inactiveAt: status !== "active" ? new Date() : null,
        biometricId: employeeData.biometricId,

        dateOfBirth: employeeData.dateOfBirth ?? null,
        maritalStatus: employeeData.maritalStatus,
        nationality: employeeData.nationality,
        nationalId: employeeData.nationalId,
        country: employeeData.country,
        province: employeeData.province,
        city: employeeData.city,
        emergencyContactName: employeeData.emergencyContactName,
        emergencyContactRelationship: employeeData.emergencyContactRelationship,
        emergencyContactPhone: employeeData.emergencyContactPhone,

        employmentType: employeeData.employmentType,
        probationPeriod: employeeData.probationPeriod,
        companyName: employeeData.companyName,
        branch: employeeData.branch,
        team: employeeData.team,
        designation: employeeData.designation,
        workLocation: employeeData.workLocation,
        workMode: employeeData.workMode,
        reportingManagerId: employeeData.reportingManagerId ?? null,

        tenantId: tenantId,
        departmentId: employeeData.departmentId,
        shiftId: employeeData.shiftId,

        salaryType: employeeData.salaryType || "MONTHLY",
        basicSalary: employeeData.basicSalary,
        medicalAllowance: employeeData.medicalAllowance,
        transportationAllowance: employeeData.transportationAllowance,
        houseAllowance: employeeData.houseAllowance ?? 0,
        otherAllowances: employeeData.otherAllowances ?? 0,
        overtimeRate: employeeData.overtimeRate || 1.5,
        overtimeEligible: employeeData.overtimeEligible === true,
        currency: employeeData.currency || "PKR",
        isExemptEmployee: !!employeeData.isExemptEmployee,
        payrollGroup: employeeData.payrollGroup,
        payFrequency: employeeData.payFrequency,

        bankName: employeeData.bankName,
        accountTitle: employeeData.accountTitle,
        accountNumber: employeeData.accountNumber,
        iban: employeeData.iban,
        bankBranchName: employeeData.bankBranchName,
        taxNumber: employeeData.taxNumber,
        taxCategory: employeeData.taxCategory,

        hourlyRate: employeeData.hourlyRate ? employeeData.hourlyRate : null,
        overtimeHourlyRate: employeeData.overtimeHourlyRate ? employeeData.overtimeHourlyRate : null,
        monthlyTaxDeduction: employeeData.monthlyTaxDeduction ? employeeData.monthlyTaxDeduction : null,
        photoUrl: typeof employeeData.photoUrl === "string" ? employeeData.photoUrl.trim() || null : null,
      },
      include: {
        documents: true,
      },
    });

    if (hasDocumentFields) {
      await syncEmployeeDocuments(employee.id, documents);
      return prisma.employee.findFirst({
        where: { id: employee.id, tenantId },
        include: {
          department: true,
          shift: true,
          documents: true,
          reportingManager: {
            select: this.employeeSummarySelect,
          },
        },
      });
    }

    return employee;
  }

  async getAll(tenantId: string) {
    return prisma.employee.findMany({
      where: { tenantId, ...activeEmployeeFilter },
      include: {
        department: true,
        shift: true,
        documents: true,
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
        documents: true,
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

    const { employeeData: rawEmployeeData, documents, hasDocumentFields } =
      extractEmployeeDocumentFields(data);
    const employeeData = normalizeEmployeeWriteData(rawEmployeeData);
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
        documents: true,
        reportingManager: {
          select: this.employeeSummarySelect,
        },
      },
    });

    if (hasDocumentFields) {
      await syncEmployeeDocuments(id, documents);
    }

    if (employeeData.status && employeeData.status !== "active") {
      await prisma.employee.updateMany({
        where: { tenantId, reportingManagerId: id },
        data: { reportingManagerId: null },
      });
    }

    if (hasDocumentFields) {
      return prisma.employee.findFirst({
        where: { id, tenantId },
        include: {
          department: true,
          shift: true,
          documents: true,
          reportingManager: {
            select: this.employeeSummarySelect,
          },
        },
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
