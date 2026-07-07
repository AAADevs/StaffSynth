import type {
  DecimalLike,
  EmployeeStatus,
  EntityId,
  IsoDateString,
  SalaryType,
  Uuid,
} from "./common";
import type { Department } from "./department";
import type { Shift } from "./shift";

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
  hireDate?: IsoDateString | Date | null;
  biometricId?: string | null;
  deviceUserId?: string | null;
  departmentId?: Uuid | null;
  shiftId?: Uuid | null;
  photoUrl?: string | null;
  salaryType?: SalaryType | string;
  basicSalary?: DecimalLike | null;
  medicalAllowance?: DecimalLike | null;
  transportationAllowance?: DecimalLike | null;
  hourlyRate?: DecimalLike | null;
  overtimeHourlyRate?: DecimalLike | null;
  overtimeRate?: DecimalLike | null;
  overtimeEligible?: boolean;
  currency?: string;
  monthlyTaxDeduction?: DecimalLike | null;
  monthlySalary?: DecimalLike | null;
  isExemptEmployee?: boolean;
  companyId?: Uuid;
  tenantId?: Uuid;
  createdAt?: IsoDateString | Date;
  updatedAt?: IsoDateString | Date;
  inactiveAt?: IsoDateString | Date | null;
}

export interface EmployeeWithDepartment extends Employee {
  department?: Department | null;
  shift?: Shift | null;
}
