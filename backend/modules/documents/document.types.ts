export const DOCUMENT_ENTITY_TYPES = ["EMPLOYEE", "ONBOARDING", "PAYROLL"] as const;
export type DocumentEntityType = (typeof DOCUMENT_ENTITY_TYPES)[number];

export const EMPLOYEE_DOCUMENT_TYPES = [
  "CNIC",
  "PASSPORT",
  "PROFILE_PHOTO",
  "EDUCATION_CERTIFICATE",
  "EXPERIENCE_LETTER",
  "EMPLOYMENT_CONTRACT",
  "OTHER",
] as const;
export type EmployeeDocumentType = (typeof EMPLOYEE_DOCUMENT_TYPES)[number];

export const ONBOARDING_DOCUMENT_TYPES = [
  "OFFER_LETTER",
  "JOINING_DOCUMENT",
  "BACKGROUND_CHECK",
  "MEDICAL_CERTIFICATE",
  "OTHER",
] as const;
export type OnboardingDocumentType = (typeof ONBOARDING_DOCUMENT_TYPES)[number];

export const PAYROLL_DOCUMENT_TYPES = [
  "PAYSLIP",
  "TAX_DOCUMENT",
  "SALARY_CERTIFICATE",
  "OTHER",
] as const;
export type PayrollDocumentType = (typeof PAYROLL_DOCUMENT_TYPES)[number];

export type DocumentType =
  | EmployeeDocumentType
  | OnboardingDocumentType
  | PayrollDocumentType;

export const DOCUMENT_TYPES_BY_ENTITY: Record<
  DocumentEntityType,
  readonly string[]
> = {
  EMPLOYEE: EMPLOYEE_DOCUMENT_TYPES,
  ONBOARDING: ONBOARDING_DOCUMENT_TYPES,
  PAYROLL: PAYROLL_DOCUMENT_TYPES,
};

export const STORAGE_NAMESPACE_BY_ENTITY: Record<DocumentEntityType, string> = {
  EMPLOYEE: "employees",
  ONBOARDING: "onboarding",
  PAYROLL: "payroll",
};

export type DocumentDto = {
  id: string;
  tenantId: string;
  entityType: DocumentEntityType;
  entityId: string;
  documentType: string;
  originalFileName: string;
  storageKey: string;
  mimeType: string;
  fileSize: number;
  uploadedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type DocumentDownloadResult = {
  document: DocumentDto;
  url: string;
  expiresInSeconds: number;
};

export type DocumentFileInput = {
  buffer: Buffer;
  originalFileName: string;
  mimeType: string;
  size: number;
};

export type DocumentAccessContext = {
  userId: string;
  tenantId: string;
  linkedEmployeeId: string | null;
  canViewEmployees: boolean;
  canCreateEmployees: boolean;
  canEditEmployees: boolean;
  canViewPayroll: boolean;
  canCreatePayroll: boolean;
  canEditPayroll: boolean;
};

export type DocumentUploadInput = {
  tenantId: string;
  actor: DocumentAccessContext;
  entityType: DocumentEntityType;
  entityId: string;
  documentType: string;
  file: DocumentFileInput;
};
