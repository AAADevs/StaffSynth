import type { EmployeeStatus, SalaryType, DecimalLike, EntityId, IsoDateString, Uuid } from "./common";
import type { Department } from "./department";
import type { Shift } from "./shift";

export interface EmployeeDocument {
  id: string;
  employeeId: string;
  documentType: string;
  fileUrl: string;
  expiryDate?: IsoDateString | Date | null;
}

/** Employee row from `GET /api/employees` (after compat mapping). */
export interface Employee {
  id: EntityId;
  employeeId: string;
  firstName: string;
  lastName: string;
  name?: string;
  email?: string | null;
  phone?: string | null;
  position?: string | null;
  status: EmployeeStatus | string;
  isActive?: boolean;
  hireDate?: IsoDateString | Date | null;
  offboardedAt?: IsoDateString | Date | null;
  offboardedBy?: string | null;
  biometricId?: string | null;
  deviceUserId?: string | null;
  departmentId?: Uuid | null;
  shiftId?: Uuid | null;
  reportingManagerId?: Uuid | null;
  photoUrl?: string | null;

  dateOfBirth?: IsoDateString | Date | null;
  maritalStatus?: string | null;
  nationality?: string | null;
  nationalId?: string | null;
  country?: string | null;
  province?: string | null;
  city?: string | null;
  emergencyContactName?: string | null;
  emergencyContactRelationship?: string | null;
  emergencyContactPhone?: string | null;

  employmentType?: string | null;
  probationPeriod?: string | null;
  companyName?: string | null;
  branch?: string | null;
  team?: string | null;
  designation?: string | null;
  workLocation?: string | null;
  workMode?: string | null;

  salaryType?: SalaryType | string;
  basicSalary?: DecimalLike | null;
  medicalAllowance?: DecimalLike | null;
  transportationAllowance?: DecimalLike | null;
  houseAllowance?: DecimalLike | null;
  otherAllowances?: DecimalLike | null;
  hourlyRate?: DecimalLike | null;
  overtimeHourlyRate?: DecimalLike | null;
  overtimeRate?: DecimalLike | null;
  overtimeEligible?: boolean;
  currency?: string;
  payrollGroup?: string | null;
  payFrequency?: string | null;
  monthlyTaxDeduction?: DecimalLike | null;
  monthlySalary?: DecimalLike | null;
  isExemptEmployee?: boolean;

  bankName?: string | null;
  accountTitle?: string | null;
  accountNumber?: string | null;
  iban?: string | null;
  bankBranchName?: string | null;
  taxNumber?: string | null;
  taxCategory?: string | null;

  companyId?: Uuid;
  tenantId?: Uuid;
  createdAt?: IsoDateString | Date;
  updatedAt?: IsoDateString | Date;
  inactiveAt?: IsoDateString | Date | null;
  documents?: EmployeeDocument[];
  assetAssignments?: Array<{
    id: string;
    assetId: string;
    status: string;
    condition?: string | null;
    notes?: string | null;
    assignedAt?: IsoDateString | Date;
    asset?: {
      id: string;
      name: string;
      category: string;
      serialNumber?: string | null;
      brand?: string | null;
      model?: string | null;
      status?: string;
    };
  }>;
}

export interface EmployeeWithDepartment extends Employee {
  department?: Department | null;
  shift?: Shift | null;
}
