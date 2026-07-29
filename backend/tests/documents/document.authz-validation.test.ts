import { describe, expect, it } from "vitest";
import {
  canDeleteDocument,
  canUploadDocument,
  canViewDocument,
  hasDocumentApiAccess,
  hasDocumentDeleteApiAccess,
  hasDocumentUploadApiAccess,
  hasPayrollDocumentUploadApiAccess,
} from "../../modules/documents/document.authz";
import type { DocumentAccessContext } from "../../modules/documents/document.types";
import {
  assertDocumentTypeForEntity,
  assertDocumentFile,
} from "../../modules/documents/document.validation";

function actor(overrides: Partial<DocumentAccessContext> = {}): DocumentAccessContext {
  return {
    userId: "u1",
    tenantId: "t1",
    linkedEmployeeId: null,
    canViewEmployees: false,
    canCreateEmployees: false,
    canEditEmployees: false,
    canViewPayroll: false,
    canCreatePayroll: false,
    canEditPayroll: false,
    ...overrides,
  };
}

describe("document.authz", () => {
  it("allows HR to view employee documents", () => {
    expect(
      canViewDocument(actor({ canViewEmployees: true }), "EMPLOYEE", "emp-1"),
    ).toBe(true);
  });

  it("allows employees to view only their own payroll documents", () => {
    expect(canViewDocument(actor({ linkedEmployeeId: "emp-1" }), "PAYROLL", "emp-1")).toBe(
      true,
    );
    expect(
      canViewDocument(actor({ linkedEmployeeId: "emp-1" }), "PAYROLL", "emp-2"),
    ).toBe(false);
  });

  it("blocks self payroll upload/delete", () => {
    const self = actor({ linkedEmployeeId: "emp-1" });
    expect(canUploadDocument(self, "PAYROLL", "emp-1")).toBe(false);
    expect(canDeleteDocument(self, "PAYROLL", "emp-1")).toBe(false);
  });

  it("coarse API gates allow linked employees and HR", () => {
    expect(hasDocumentApiAccess(actor())).toBe(false);
    expect(hasDocumentUploadApiAccess(actor())).toBe(false);
    expect(hasDocumentDeleteApiAccess(actor())).toBe(false);

    expect(hasDocumentApiAccess(actor({ linkedEmployeeId: "emp-1" }))).toBe(true);
    expect(hasDocumentUploadApiAccess(actor({ linkedEmployeeId: "emp-1" }))).toBe(true);
    expect(hasDocumentDeleteApiAccess(actor({ linkedEmployeeId: "emp-1" }))).toBe(true);

    expect(hasDocumentApiAccess(actor({ canViewEmployees: true }))).toBe(true);
    expect(hasDocumentUploadApiAccess(actor({ canCreateEmployees: true }))).toBe(true);
    expect(hasDocumentDeleteApiAccess(actor({ canEditPayroll: true }))).toBe(true);
  });

  it("payroll upload coarse gate is HR-only", () => {
    expect(hasPayrollDocumentUploadApiAccess(actor({ linkedEmployeeId: "emp-1" }))).toBe(
      false,
    );
    expect(hasPayrollDocumentUploadApiAccess(actor({ canCreatePayroll: true }))).toBe(true);
    expect(hasPayrollDocumentUploadApiAccess(actor({ canEditPayroll: true }))).toBe(true);
  });
});

describe("document.validation", () => {
  it("normalizes document types", () => {
    expect(assertDocumentTypeForEntity("EMPLOYEE", "profile_photo")).toBe("PROFILE_PHOTO");
  });

  it("rejects empty files", () => {
    expect(() =>
      assertDocumentFile(
        {
          buffer: Buffer.alloc(0),
          originalFileName: "a.pdf",
          mimeType: "application/pdf",
          size: 0,
        },
        "CNIC",
      ),
    ).toThrow();
  });
});
