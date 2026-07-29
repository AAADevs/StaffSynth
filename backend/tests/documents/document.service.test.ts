import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StorageService } from "../../src/services/storage";
import { DocumentService } from "../../modules/documents/document.service";
import type { DocumentAccessContext } from "../../modules/documents/document.types";
import { DocumentError } from "../../modules/documents/document.errors";

const prismaMock = vi.hoisted(() => ({
  employee: {
    findFirst: vi.fn(),
  },
  document: {
    create: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock("../../src/services/prisma.service", () => ({
  prisma: prismaMock,
}));

vi.mock("../../src/common/logger", () => ({
  default: {
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  },
}));

vi.mock("../../src/services/storage", async () => {
  const actual = await vi.importActual<typeof import("../../src/services/storage")>(
    "../../src/services/storage",
  );
  return {
    ...actual,
    getStorageService: vi.fn(),
  };
});

function hrActor(overrides: Partial<DocumentAccessContext> = {}): DocumentAccessContext {
  return {
    userId: "user-hr",
    tenantId: "tenant-1",
    linkedEmployeeId: null,
    canViewEmployees: true,
    canCreateEmployees: true,
    canEditEmployees: true,
    canViewPayroll: true,
    canCreatePayroll: true,
    canEditPayroll: true,
    ...overrides,
  };
}

function employeeActor(employeeId: string): DocumentAccessContext {
  return {
    userId: "user-emp",
    tenantId: "tenant-1",
    linkedEmployeeId: employeeId,
    canViewEmployees: false,
    canCreateEmployees: false,
    canEditEmployees: false,
    canViewPayroll: false,
    canCreatePayroll: false,
    canEditPayroll: false,
  };
}

describe("DocumentService", () => {
  let storage: {
    upload: ReturnType<typeof vi.fn>;
    getSignedDownloadUrl: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
  };
  let service: DocumentService;

  beforeEach(() => {
    vi.clearAllMocks();
    storage = {
      upload: vi.fn().mockResolvedValue({
        key: "employees/emp-1/documents/CNIC/x.pdf",
        provider: "r2",
        bucket: "bucket",
      }),
      getSignedDownloadUrl: vi
        .fn()
        .mockResolvedValue("https://signed.example/doc?sig=1"),
      delete: vi.fn().mockResolvedValue(undefined),
    };
    service = new DocumentService(storage as unknown as StorageService);
    prismaMock.employee.findFirst.mockResolvedValue({ id: "emp-1" });
  });

  it("uploads a document for an authorized HR user", async () => {
    const now = new Date("2026-07-28T00:00:00.000Z");
    prismaMock.document.create.mockResolvedValue({
      id: "doc-1",
      tenantId: "tenant-1",
      entityType: "EMPLOYEE",
      entityId: "emp-1",
      documentType: "CNIC",
      originalFileName: "cnic.pdf",
      storageKey: "employees/emp-1/documents/CNIC/unique.pdf",
      mimeType: "application/pdf",
      fileSize: 4,
      uploadedBy: "user-hr",
      createdAt: now,
      updatedAt: now,
    });

    const result = await service.upload({
      tenantId: "tenant-1",
      actor: hrActor(),
      entityType: "EMPLOYEE",
      entityId: "emp-1",
      documentType: "cnic",
      file: {
        buffer: Buffer.from("%PDF"),
        originalFileName: "cnic.pdf",
        mimeType: "application/pdf",
        size: 4,
      },
    });

    expect(result.id).toBe("doc-1");
    expect(result.documentType).toBe("CNIC");
    expect(storage.upload).toHaveBeenCalledTimes(1);
    expect(prismaMock.document.create).toHaveBeenCalledTimes(1);
    const uploadArgs = storage.upload.mock.calls[0][0];
    expect(uploadArgs.key).toContain("employees/emp-1/documents/CNIC/");
    expect(uploadArgs.key).not.toContain("cnic.pdf");
  });

  it("rejects unauthorized upload", async () => {
    await expect(
      service.upload({
        tenantId: "tenant-1",
        actor: employeeActor("emp-other"),
        entityType: "EMPLOYEE",
        entityId: "emp-1",
        documentType: "CNIC",
        file: {
          buffer: Buffer.from("%PDF"),
          originalFileName: "cnic.pdf",
          mimeType: "application/pdf",
          size: 4,
        },
      }),
    ).rejects.toMatchObject({
      code: "DOCUMENT_FORBIDDEN",
      statusCode: 403,
    });
    expect(storage.upload).not.toHaveBeenCalled();
  });

  it("rejects invalid document type", async () => {
    await expect(
      service.upload({
        tenantId: "tenant-1",
        actor: hrActor(),
        entityType: "EMPLOYEE",
        entityId: "emp-1",
        documentType: "NOT_A_REAL_TYPE",
        file: {
          buffer: Buffer.from("%PDF"),
          originalFileName: "cnic.pdf",
          mimeType: "application/pdf",
          size: 4,
        },
      }),
    ).rejects.toMatchObject({ code: "DOCUMENT_VALIDATION" });
  });

  it("rejects invalid mime type", async () => {
    await expect(
      service.upload({
        tenantId: "tenant-1",
        actor: hrActor(),
        entityType: "EMPLOYEE",
        entityId: "emp-1",
        documentType: "CNIC",
        file: {
          buffer: Buffer.from("MZ"),
          originalFileName: "virus.exe",
          mimeType: "application/x-msdownload",
          size: 2,
        },
      }),
    ).rejects.toMatchObject({ code: "DOCUMENT_VALIDATION" });
  });

  it("rejects payroll self-upload", async () => {
    await expect(
      service.upload({
        tenantId: "tenant-1",
        actor: employeeActor("emp-1"),
        entityType: "PAYROLL",
        entityId: "emp-1",
        documentType: "PAYSLIP",
        file: {
          buffer: Buffer.from("%PDF"),
          originalFileName: "slip.pdf",
          mimeType: "application/pdf",
          size: 4,
        },
      }),
    ).rejects.toMatchObject({ code: "DOCUMENT_FORBIDDEN" });
  });

  it("generates a signed download URL after authorization", async () => {
    prismaMock.document.findFirst.mockResolvedValue({
      id: "doc-1",
      tenantId: "tenant-1",
      entityType: "EMPLOYEE",
      entityId: "emp-1",
      documentType: "CNIC",
      originalFileName: "cnic.pdf",
      storageKey: "employees/emp-1/documents/CNIC/x.pdf",
      mimeType: "application/pdf",
      fileSize: 4,
      uploadedBy: "user-hr",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const result = await service.getDownloadUrl("tenant-1", "doc-1", employeeActor("emp-1"), {
      expiresInSeconds: 120,
    });

    expect(result.url).toContain("https://signed.example/doc");
    expect(storage.getSignedDownloadUrl).toHaveBeenCalledWith(
      "employees/emp-1/documents/CNIC/x.pdf",
      { expiresInSeconds: 120 },
    );
  });

  it("denies download for unauthorized users without calling storage", async () => {
    prismaMock.document.findFirst.mockResolvedValue({
      id: "doc-1",
      tenantId: "tenant-1",
      entityType: "PAYROLL",
      entityId: "emp-1",
      documentType: "PAYSLIP",
      originalFileName: "slip.pdf",
      storageKey: "payroll/emp-1/PAYSLIP/x.pdf",
      mimeType: "application/pdf",
      fileSize: 4,
      uploadedBy: "user-hr",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await expect(
      service.getDownloadUrl("tenant-1", "doc-1", employeeActor("emp-other")),
    ).rejects.toMatchObject({ code: "DOCUMENT_FORBIDDEN" });
    expect(storage.getSignedDownloadUrl).not.toHaveBeenCalled();
  });

  it("deletes storage object then metadata", async () => {
    prismaMock.document.findFirst.mockResolvedValue({
      id: "doc-1",
      tenantId: "tenant-1",
      entityType: "EMPLOYEE",
      entityId: "emp-1",
      documentType: "CNIC",
      originalFileName: "cnic.pdf",
      storageKey: "employees/emp-1/documents/CNIC/x.pdf",
      mimeType: "application/pdf",
      fileSize: 4,
      uploadedBy: "user-hr",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    prismaMock.document.delete.mockResolvedValue({});

    await service.delete("tenant-1", "doc-1", hrActor());

    expect(storage.delete).toHaveBeenCalledWith("employees/emp-1/documents/CNIC/x.pdf");
    expect(prismaMock.document.delete).toHaveBeenCalledWith({ where: { id: "doc-1" } });
  });

  it("does not delete metadata when storage delete fails", async () => {
    prismaMock.document.findFirst.mockResolvedValue({
      id: "doc-1",
      tenantId: "tenant-1",
      entityType: "EMPLOYEE",
      entityId: "emp-1",
      documentType: "CNIC",
      originalFileName: "cnic.pdf",
      storageKey: "employees/emp-1/documents/CNIC/x.pdf",
      mimeType: "application/pdf",
      fileSize: 4,
      uploadedBy: "user-hr",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    storage.delete.mockRejectedValue(new Error("R2 down"));

    await expect(service.delete("tenant-1", "doc-1", hrActor())).rejects.toBeInstanceOf(
      DocumentError,
    );
    expect(prismaMock.document.delete).not.toHaveBeenCalled();
  });

  it("surfaces metadata failure after successful storage delete", async () => {
    prismaMock.document.findFirst.mockResolvedValue({
      id: "doc-1",
      tenantId: "tenant-1",
      entityType: "EMPLOYEE",
      entityId: "emp-1",
      documentType: "CNIC",
      originalFileName: "cnic.pdf",
      storageKey: "employees/emp-1/documents/CNIC/x.pdf",
      mimeType: "application/pdf",
      fileSize: 4,
      uploadedBy: "user-hr",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    prismaMock.document.delete.mockRejectedValue(new Error("db down"));

    await expect(service.delete("tenant-1", "doc-1", hrActor())).rejects.toMatchObject({
      code: "DOCUMENT_DELETE_FAILED",
      statusCode: 500,
    });
  });

  it("cleans up storage when metadata create fails after upload", async () => {
    storage.upload.mockResolvedValue({
      key: "key",
      provider: "r2",
      bucket: "b",
    });
    prismaMock.document.create.mockRejectedValue(new Error("db down"));

    await expect(
      service.upload({
        tenantId: "tenant-1",
        actor: hrActor(),
        entityType: "EMPLOYEE",
        entityId: "emp-1",
        documentType: "CNIC",
        file: {
          buffer: Buffer.from("%PDF"),
          originalFileName: "cnic.pdf",
          mimeType: "application/pdf",
          size: 4,
        },
      }),
    ).rejects.toMatchObject({ code: "DOCUMENT_UPLOAD_FAILED" });

    expect(storage.delete).toHaveBeenCalledTimes(1);
  });

  it("allows employee to list own onboarding documents", async () => {
    prismaMock.document.findMany.mockResolvedValue([]);
    await service.listByEntity(
      "tenant-1",
      "ONBOARDING",
      "emp-1",
      employeeActor("emp-1"),
    );
    expect(prismaMock.document.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId: "tenant-1",
          entityType: "ONBOARDING",
          entityId: "emp-1",
        },
      }),
    );
  });

  it("uploads onboarding documents with onboarding storage namespace", async () => {
    const now = new Date("2026-07-28T00:00:00.000Z");
    prismaMock.document.create.mockResolvedValue({
      id: "doc-onb",
      tenantId: "tenant-1",
      entityType: "ONBOARDING",
      entityId: "emp-1",
      documentType: "OFFER_LETTER",
      originalFileName: "offer.pdf",
      storageKey: "onboarding/emp-1/OFFER_LETTER/x.pdf",
      mimeType: "application/pdf",
      fileSize: 4,
      uploadedBy: "user-hr",
      createdAt: now,
      updatedAt: now,
    });

    await service.upload({
      tenantId: "tenant-1",
      actor: hrActor(),
      entityType: "ONBOARDING",
      entityId: "emp-1",
      documentType: "OFFER_LETTER",
      file: {
        buffer: Buffer.from("%PDF"),
        originalFileName: "offer.pdf",
        mimeType: "application/pdf",
        size: 4,
      },
    });

    expect(storage.upload.mock.calls[0][0].key).toContain("onboarding/emp-1/OFFER_LETTER/");
  });

  it("uploads payroll documents for HR and lists for the employee", async () => {
    const now = new Date("2026-07-28T00:00:00.000Z");
    prismaMock.document.create.mockResolvedValue({
      id: "doc-pay",
      tenantId: "tenant-1",
      entityType: "PAYROLL",
      entityId: "emp-1",
      documentType: "PAYSLIP",
      originalFileName: "slip.pdf",
      storageKey: "payroll/emp-1/PAYSLIP/x.pdf",
      mimeType: "application/pdf",
      fileSize: 4,
      uploadedBy: "user-hr",
      createdAt: now,
      updatedAt: now,
    });

    const uploaded = await service.upload({
      tenantId: "tenant-1",
      actor: hrActor(),
      entityType: "PAYROLL",
      entityId: "emp-1",
      documentType: "PAYSLIP",
      file: {
        buffer: Buffer.from("%PDF"),
        originalFileName: "slip.pdf",
        mimeType: "application/pdf",
        size: 4,
      },
    });

    expect(uploaded.entityType).toBe("PAYROLL");
    expect(storage.upload.mock.calls[0][0].key).toContain("payroll/emp-1/PAYSLIP/");

    prismaMock.document.findMany.mockResolvedValue([uploaded]);
    const listed = await service.listByEntity(
      "tenant-1",
      "PAYROLL",
      "emp-1",
      employeeActor("emp-1"),
    );
    expect(listed).toHaveLength(1);
  });
});
