import type { ReactNode } from "react";
import type { Control } from "react-hook-form";
import { Check } from "lucide-react";
import {
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PhoneCountryInput } from "@/components/phone-country-input";
import { EmployeeDocumentUploader } from "@/components/employee-document-uploader";
import {
  EmployeeAssetAllocationStep,
  type AssetAllocationFormItem,
} from "@/components/employee-asset-allocation-step";
import type { Department, Employee, Shift } from "@/types";
import { cn } from "@/lib/utils";

export const ONBOARDING_STEPS = [
  {
    id: "basic",
    label: "Basic Details",
    description: "Identity, address, and emergency contact",
  },
  {
    id: "employment",
    label: "Employment",
    description: "Role, organization, and work schedule",
  },
  {
    id: "salary",
    label: "Salary",
    description: "Compensation, bank, and tax details",
  },
  {
    id: "documents",
    label: "Documents",
    description: "Identity, education, and compliance files",
  },
  {
    id: "assets",
    label: "Assets",
    description: "Allocate laptops, phones, and other equipment",
  },
  {
    id: "review",
    label: "Review",
    description: "Confirm details before submitting",
  },
] as const;

export type OnboardingStepId = (typeof ONBOARDING_STEPS)[number]["id"];

export const STEP_FIELDS: Record<OnboardingStepId, string[]> = {
  basic: [
    "employeeId",
    "firstName",
    "lastName",
    "email",
    "phone",
    "dateOfBirth",
    "maritalStatus",
    "nationality",
    "nationalId",
    "country",
    "province",
    "city",
    "emergencyContactName",
    "emergencyContactRelationship",
    "emergencyContactPhone",
    "biometricId",
  ],
  employment: [
    "hireDate",
    "employmentType",
    "status",
    "probationPeriod",
    "companyName",
    "branch",
    "departmentId",
    "designation",
    "position",
    "reportingManagerId",
    "shiftId",
    "workLocation",
    "workMode",
  ],
  salary: [
    "salaryType",
    "currency",
    "basicSalary",
    "payrollGroup",
    "payFrequency",
    "houseAllowance",
    "medicalAllowance",
    "transportationAllowance",
    "otherAllowances",
    "hourlyRate",
    "overtimeHourlyRate",
    "overtimeRate",
    "overtimeEligible",
    "bankName",
    "accountTitle",
    "accountNumber",
    "iban",
    "bankBranchName",
    "taxNumber",
    "taxCategory",
    "monthlyTaxDeduction",
    "isExemptEmployee",
  ],
  documents: [
    "nicFrontDocumentUrl",
    "nicBackDocumentUrl",
    "passportDocumentUrl",
    "qualificationDocumentUrl",
    "additionalCertificatesUrl",
    "resumeDocumentUrl",
    "appointmentLetterUrl",
    "experienceCertificateUrl",
    "employerCertificateUrl",
    "signedContractUrl",
    "ndaDocumentUrl",
    "otherDocumentsUrl",
  ],
  assets: ["assetAllocations"],
  review: ["confirmInfoCorrect", "agreeToPolicies"],
};

const LABEL_CLASS = "mb-1 block shrink-0 text-xs leading-5 text-[#f9faff]";

const FIELD_MAX_LENGTH = {
  employeeId: 10,
  firstName: 50,
  lastName: 50,
  email: 100,
  position: 100,
  biometricId: 50,
  nationalId: 30,
  nationality: 50,
  country: 50,
  province: 50,
  city: 50,
  emergencyContactName: 80,
  emergencyContactRelationship: 50,
  companyName: 100,
  branch: 100,
  designation: 100,
  workLocation: 100,
  probationPeriod: 50,
  payrollGroup: 50,
  payFrequency: 50,
  bankName: 100,
  accountTitle: 100,
  accountNumber: 50,
  iban: 34,
  bankBranchName: 100,
  taxNumber: 50,
  taxCategory: 50,
} as const;

function clampText(value: string, max: number) {
  return value.slice(0, max);
}

function sanitizeName(value: string) {
  return value.replace(/[^\p{L}\s'-]/gu, "");
}

function sanitizeEmployeeId(value: string) {
  return value.replace(/[^a-zA-Z0-9]/g, "").slice(0, FIELD_MAX_LENGTH.employeeId);
}

const INPUT_CLASS =
  "h-[50px] bg-[rgba(14,22,42,0.6)] border-0 rounded-[10px] text-sm text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)] focus-visible:ring-0 focus-visible:ring-offset-0 px-[15px]";
const SELECT_TRIGGER_CLASS =
  "h-[50px] bg-[rgba(14,22,42,0.6)] border-0 rounded-[10px] text-sm text-[#f9faff] focus:ring-0 focus:ring-offset-0 px-[15px]";
const NUMBER_INPUT_CLASS = `${INPUT_CLASS} [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none`;

function FieldError({ className }: { className?: string }) {
  return (
    <FormMessage
      className={cn(
        "mt-1 min-h-[18px] text-[11px] leading-4 text-[#ff3e7a] line-clamp-2",
        className,
      )}
      style={{ fontFamily: "'Aeonik', sans-serif" }}
    />
  );
}

function GridField({
  className,
  fullWidth,
  children,
}: {
  className?: string;
  fullWidth?: boolean;
  children: ReactNode;
}) {
  return (
    <FormItem className={cn("flex flex-col space-y-0", fullWidth && "col-span-2", className)}>
      {children}
    </FormItem>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h4
      className="col-span-2 mt-2 mb-0 text-sm font-medium text-[#c3c8d9]"
      style={{ fontFamily: "'Aeonik', sans-serif" }}
    >
      {children}
    </h4>
  );
}

function displayValue(value: unknown): string {
  if (value == null || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
}

function ReviewRow({ label, value }: { label: string; value: unknown }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-[rgba(38,52,83,0.35)] py-2">
      <span className="text-xs text-[#676d7f]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
        {label}
      </span>
      <span
        className="max-w-[60%] text-right text-xs text-[#f9faff] break-words"
        style={{ fontFamily: "'Aeonik', sans-serif" }}
      >
        {displayValue(value)}
      </span>
    </div>
  );
}

type ManagerOption = Pick<Employee, "id" | "firstName" | "lastName" | "employeeId" | "status">;

type EmployeeOnboardingStepsProps = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  control: Control<any>;
  departments: Department[];
  shifts: Shift[];
  managers: ManagerOption[];
  isHourly: boolean;
  activeStep: OnboardingStepId;
  completedSteps: OnboardingStepId[];
  onStepSelect?: (step: OnboardingStepId) => void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  values?: Record<string, any>;
  onAssetAllocationsChange?: (next: AssetAllocationFormItem[]) => void;
};

export function EmployeeOnboardingSteps({
  control,
  departments,
  shifts,
  managers,
  isHourly,
  activeStep,
  completedSteps,
  onStepSelect,
  values = {},
  onAssetAllocationsChange,
}: EmployeeOnboardingStepsProps) {
  const activeIndex = ONBOARDING_STEPS.findIndex((s) => s.id === activeStep);
  const activeMeta = ONBOARDING_STEPS[activeIndex];
  const departmentName =
    departments.find((d) => d.id === values.departmentId)?.name || values.departmentId;
  const shiftName = shifts.find((s) => s.id === values.shiftId)?.name || values.shiftId;
  const manager = managers.find((m) => m.id === values.reportingManagerId);
  const managerName = manager
    ? `${manager.firstName} ${manager.lastName} (${manager.employeeId})`
    : values.reportingManagerId;

  return (
    <div className="w-full pb-2">
      <div className="mb-6 flex items-center gap-1 sm:gap-2">
        {ONBOARDING_STEPS.map((step, index) => {
          const isActive = step.id === activeStep;
          const isCompleted = completedSteps.includes(step.id);
          const isPast = index < activeIndex;

          return (
            <div key={step.id} className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => onStepSelect?.(step.id)}
                className={cn(
                  "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-medium transition-colors",
                  isActive && "bg-[#b24cff] text-white",
                  (isCompleted || isPast) && !isActive && "bg-[rgba(178,76,255,0.25)] text-[#f9faff]",
                  !isActive && !isCompleted && !isPast && "bg-[rgba(14,22,42,0.8)] text-[#676d7f]",
                )}
                style={{ fontFamily: "'Aeonik', sans-serif" }}
                aria-current={isActive ? "step" : undefined}
              >
                {isCompleted && !isActive ? <Check className="h-3.5 w-3.5" /> : index + 1}
              </button>
              <div className="min-w-0 flex-1">
                <p
                  className={cn(
                    "truncate text-[10px] leading-4 sm:text-xs",
                    isActive ? "text-[#f9faff]" : "text-[#676d7f]",
                  )}
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                >
                  {step.label}
                </p>
                {index < ONBOARDING_STEPS.length - 1 && (
                  <div
                    className={cn(
                      "mt-1.5 h-px w-full",
                      index < activeIndex ? "bg-[rgba(178,76,255,0.5)]" : "bg-[rgba(38,52,83,0.5)]",
                    )}
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="mb-5">
        <h3
          className="text-lg font-medium text-[#f9faff] leading-7"
          style={{ fontFamily: "'Aeonik', sans-serif" }}
        >
          Step {activeIndex + 1}: {activeMeta.label}
        </h3>
        <p className="text-xs text-[#c3c8d9] leading-5" style={{ fontFamily: "'Aeonik', sans-serif" }}>
          {activeMeta.description}
        </p>
      </div>

      {activeStep === "basic" && (
        <div className="grid grid-cols-2 gap-x-5 gap-y-4">
          <SectionTitle>Identity</SectionTitle>
          <FormField
            control={control}
            name="employeeId"
            render={({ field }) => (
              <GridField>
                <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Employee ID <span className="text-[#ff3e7a]">*</span>
                </FormLabel>
                <FormControl>
                  <Input
                    name={field.name}
                    ref={field.ref}
                    onBlur={field.onBlur}
                    value={field.value ?? ""}
                    maxLength={FIELD_MAX_LENGTH.employeeId}
                    data-testid="input-employee-id"
                    className={INPUT_CLASS}
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                    onChange={(e) => field.onChange(sanitizeEmployeeId(e.target.value))}
                  />
                </FormControl>
                <FieldError />
              </GridField>
            )}
          />
          <FormField
            control={control}
            name="biometricId"
            render={({ field }) => (
              <GridField>
                <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Biometric ID
                </FormLabel>
                <FormControl>
                  <Input
                    name={field.name}
                    ref={field.ref}
                    onBlur={field.onBlur}
                    value={field.value ?? ""}
                    maxLength={FIELD_MAX_LENGTH.biometricId}
                    data-testid="input-biometric-id"
                    className={INPUT_CLASS}
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                    onChange={(e) =>
                      field.onChange(clampText(e.target.value, FIELD_MAX_LENGTH.biometricId))
                    }
                  />
                </FormControl>
                <FieldError />
              </GridField>
            )}
          />
          <FormField
            control={control}
            name="firstName"
            render={({ field }) => (
              <GridField>
                <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  First Name <span className="text-[#ff3e7a]">*</span>
                </FormLabel>
                <FormControl>
                  <Input
                    name={field.name}
                    ref={field.ref}
                    onBlur={field.onBlur}
                    value={field.value ?? ""}
                    maxLength={FIELD_MAX_LENGTH.firstName}
                    data-testid="input-first-name"
                    className={INPUT_CLASS}
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                    onChange={(e) =>
                      field.onChange(clampText(sanitizeName(e.target.value), FIELD_MAX_LENGTH.firstName))
                    }
                  />
                </FormControl>
                <FieldError />
              </GridField>
            )}
          />
          <FormField
            control={control}
            name="lastName"
            render={({ field }) => (
              <GridField>
                <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Last Name <span className="text-[#ff3e7a]">*</span>
                </FormLabel>
                <FormControl>
                  <Input
                    name={field.name}
                    ref={field.ref}
                    onBlur={field.onBlur}
                    value={field.value ?? ""}
                    maxLength={FIELD_MAX_LENGTH.lastName}
                    data-testid="input-last-name"
                    className={INPUT_CLASS}
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                    onChange={(e) =>
                      field.onChange(clampText(sanitizeName(e.target.value), FIELD_MAX_LENGTH.lastName))
                    }
                  />
                </FormControl>
                <FieldError />
              </GridField>
            )}
          />
          <FormField
            control={control}
            name="email"
            render={({ field }) => (
              <GridField>
                <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Email <span className="text-[#ff3e7a]">*</span>
                </FormLabel>
                <FormControl>
                  <Input
                    type="email"
                    name={field.name}
                    ref={field.ref}
                    onBlur={field.onBlur}
                    value={field.value ?? ""}
                    maxLength={FIELD_MAX_LENGTH.email}
                    data-testid="input-email"
                    className={INPUT_CLASS}
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                    onChange={(e) =>
                      field.onChange(clampText(e.target.value, FIELD_MAX_LENGTH.email))
                    }
                  />
                </FormControl>
                <FieldError />
              </GridField>
            )}
          />
          <FormField
            control={control}
            name="phone"
            render={({ field }) => (
              <GridField>
                <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Phone
                </FormLabel>
                <FormControl>
                  <PhoneCountryInput
                    value={field.value ?? ""}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    name={field.name}
                    data-testid="input-phone"
                  />
                </FormControl>
                <FieldError />
              </GridField>
            )}
          />

          <SectionTitle>Basic Details</SectionTitle>
          <FormField
            control={control}
            name="dateOfBirth"
            render={({ field }) => (
              <GridField>
                <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Date of Birth
                </FormLabel>
                <FormControl>
                  <Input
                    type="date"
                    name={field.name}
                    ref={field.ref}
                    onBlur={field.onBlur}
                    value={field.value ?? ""}
                    onChange={field.onChange}
                    data-testid="input-date-of-birth"
                    className={INPUT_CLASS}
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  />
                </FormControl>
                <FieldError />
              </GridField>
            )}
          />
          <FormField
            control={control}
            name="maritalStatus"
            render={({ field }) => (
              <GridField>
                <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Marital Status
                </FormLabel>
                <Select onValueChange={field.onChange} value={field.value || undefined}>
                  <FormControl>
                    <SelectTrigger
                      data-testid="select-marital-status"
                      className={SELECT_TRIGGER_CLASS}
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      <SelectValue placeholder="Select" />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent className="bg-[rgba(14,22,42,0.95)] border-[rgba(38,52,83,0.5)]">
                    {["Single", "Married", "Divorced", "Widowed"].map((status) => (
                      <SelectItem key={status} value={status} className="text-[#f9faff]">
                        {status}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldError />
              </GridField>
            )}
          />
          <FormField
            control={control}
            name="nationality"
            render={({ field }) => (
              <GridField>
                <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Nationality
                </FormLabel>
                <FormControl>
                  <Input
                    name={field.name}
                    ref={field.ref}
                    onBlur={field.onBlur}
                    value={field.value ?? ""}
                    maxLength={FIELD_MAX_LENGTH.nationality}
                    data-testid="input-nationality"
                    className={INPUT_CLASS}
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                    onChange={(e) =>
                      field.onChange(clampText(e.target.value, FIELD_MAX_LENGTH.nationality))
                    }
                  />
                </FormControl>
                <FieldError />
              </GridField>
            )}
          />

          <SectionTitle>Identification</SectionTitle>
          <FormField
            control={control}
            name="nationalId"
            render={({ field }) => (
              <GridField fullWidth>
                <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  CNIC / National ID
                </FormLabel>
                <FormControl>
                  <Input
                    name={field.name}
                    ref={field.ref}
                    onBlur={field.onBlur}
                    value={field.value ?? ""}
                    maxLength={FIELD_MAX_LENGTH.nationalId}
                    data-testid="input-national-id"
                    className={INPUT_CLASS}
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                    onChange={(e) =>
                      field.onChange(clampText(e.target.value, FIELD_MAX_LENGTH.nationalId))
                    }
                  />
                </FormControl>
                <FieldError />
              </GridField>
            )}
          />

          <SectionTitle>Address</SectionTitle>
          <FormField
            control={control}
            name="country"
            render={({ field }) => (
              <GridField>
                <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Country
                </FormLabel>
                <FormControl>
                  <Input
                    name={field.name}
                    ref={field.ref}
                    onBlur={field.onBlur}
                    value={field.value ?? ""}
                    maxLength={FIELD_MAX_LENGTH.country}
                    data-testid="input-country"
                    className={INPUT_CLASS}
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                    onChange={(e) =>
                      field.onChange(clampText(e.target.value, FIELD_MAX_LENGTH.country))
                    }
                  />
                </FormControl>
                <FieldError />
              </GridField>
            )}
          />
          <FormField
            control={control}
            name="province"
            render={({ field }) => (
              <GridField>
                <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Province / State
                </FormLabel>
                <FormControl>
                  <Input
                    name={field.name}
                    ref={field.ref}
                    onBlur={field.onBlur}
                    value={field.value ?? ""}
                    maxLength={FIELD_MAX_LENGTH.province}
                    data-testid="input-province"
                    className={INPUT_CLASS}
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                    onChange={(e) =>
                      field.onChange(clampText(e.target.value, FIELD_MAX_LENGTH.province))
                    }
                  />
                </FormControl>
                <FieldError />
              </GridField>
            )}
          />
          <FormField
            control={control}
            name="city"
            render={({ field }) => (
              <GridField>
                <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  City
                </FormLabel>
                <FormControl>
                  <Input
                    name={field.name}
                    ref={field.ref}
                    onBlur={field.onBlur}
                    value={field.value ?? ""}
                    maxLength={FIELD_MAX_LENGTH.city}
                    data-testid="input-city"
                    className={INPUT_CLASS}
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                    onChange={(e) =>
                      field.onChange(clampText(e.target.value, FIELD_MAX_LENGTH.city))
                    }
                  />
                </FormControl>
                <FieldError />
              </GridField>
            )}
          />

          <SectionTitle>Emergency Contact</SectionTitle>
          <FormField
            control={control}
            name="emergencyContactName"
            render={({ field }) => (
              <GridField>
                <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Contact Name
                </FormLabel>
                <FormControl>
                  <Input
                    name={field.name}
                    ref={field.ref}
                    onBlur={field.onBlur}
                    value={field.value ?? ""}
                    maxLength={FIELD_MAX_LENGTH.emergencyContactName}
                    data-testid="input-emergency-contact-name"
                    className={INPUT_CLASS}
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                    onChange={(e) =>
                      field.onChange(
                        clampText(sanitizeName(e.target.value), FIELD_MAX_LENGTH.emergencyContactName),
                      )
                    }
                  />
                </FormControl>
                <FieldError />
              </GridField>
            )}
          />
          <FormField
            control={control}
            name="emergencyContactRelationship"
            render={({ field }) => (
              <GridField>
                <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Relationship
                </FormLabel>
                <FormControl>
                  <Input
                    name={field.name}
                    ref={field.ref}
                    onBlur={field.onBlur}
                    value={field.value ?? ""}
                    maxLength={FIELD_MAX_LENGTH.emergencyContactRelationship}
                    data-testid="input-emergency-relationship"
                    className={INPUT_CLASS}
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                    onChange={(e) =>
                      field.onChange(
                        clampText(e.target.value, FIELD_MAX_LENGTH.emergencyContactRelationship),
                      )
                    }
                  />
                </FormControl>
                <FieldError />
              </GridField>
            )}
          />
          <FormField
            control={control}
            name="emergencyContactPhone"
            render={({ field }) => (
              <GridField>
                <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Phone Number
                </FormLabel>
                <FormControl>
                  <PhoneCountryInput
                    value={field.value ?? ""}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    name={field.name}
                    data-testid="input-emergency-phone"
                  />
                </FormControl>
                <FieldError />
              </GridField>
            )}
          />
        </div>
      )}

      {activeStep === "employment" && (
        <div className="grid grid-cols-2 gap-x-5 gap-y-4">
          <SectionTitle>Employment</SectionTitle>
          <FormField
            control={control}
            name="hireDate"
            render={({ field }) => (
              <GridField>
                <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Joining Date
                </FormLabel>
                <FormControl>
                  <Input
                    type="date"
                    name={field.name}
                    ref={field.ref}
                    onBlur={field.onBlur}
                    value={field.value ?? ""}
                    onChange={field.onChange}
                    data-testid="input-hire-date"
                    className={INPUT_CLASS}
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  />
                </FormControl>
                <FieldError />
              </GridField>
            )}
          />
          <FormField
            control={control}
            name="employmentType"
            render={({ field }) => (
              <GridField>
                <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Employment Type
                </FormLabel>
                <Select onValueChange={field.onChange} value={field.value || undefined}>
                  <FormControl>
                    <SelectTrigger
                      data-testid="select-employment-type"
                      className={SELECT_TRIGGER_CLASS}
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      <SelectValue placeholder="Select" />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent className="bg-[rgba(14,22,42,0.95)] border-[rgba(38,52,83,0.5)]">
                    {["Permanent", "Contract", "Intern", "Part-time"].map((type) => (
                      <SelectItem key={type} value={type} className="text-[#f9faff]">
                        {type}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldError />
              </GridField>
            )}
          />
          <FormField
            control={control}
            name="status"
            render={({ field }) => (
              <GridField>
                <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Employee Status
                </FormLabel>
                <Select onValueChange={field.onChange} value={field.value ?? ""}>
                  <FormControl>
                    <SelectTrigger
                      data-testid="select-status"
                      className={SELECT_TRIGGER_CLASS}
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      <SelectValue placeholder="" />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent className="bg-[rgba(14,22,42,0.95)] border-[rgba(38,52,83,0.5)]">
                    <SelectItem value="active" className="text-[#f9faff]">
                      Active
                    </SelectItem>
                    <SelectItem value="inactive" className="text-[#f9faff]">
                      Inactive
                    </SelectItem>
                    <SelectItem value="on_leave" className="text-[#f9faff]">
                      On Leave
                    </SelectItem>
                  </SelectContent>
                </Select>
                <FieldError />
              </GridField>
            )}
          />
          <FormField
            control={control}
            name="probationPeriod"
            render={({ field }) => (
              <GridField>
                <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Probation Period
                </FormLabel>
                <FormControl>
                  <Input
                    placeholder="e.g. 3 months"
                    name={field.name}
                    ref={field.ref}
                    onBlur={field.onBlur}
                    value={field.value ?? ""}
                    maxLength={FIELD_MAX_LENGTH.probationPeriod}
                    data-testid="input-probation-period"
                    className={INPUT_CLASS}
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                    onChange={(e) =>
                      field.onChange(clampText(e.target.value, FIELD_MAX_LENGTH.probationPeriod))
                    }
                  />
                </FormControl>
                <FieldError />
              </GridField>
            )}
          />

          <SectionTitle>Organization</SectionTitle>
          <FormField
            control={control}
            name="companyName"
            render={({ field }) => (
              <GridField>
                <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Company
                </FormLabel>
                <FormControl>
                  <Input
                    name={field.name}
                    ref={field.ref}
                    onBlur={field.onBlur}
                    value={field.value ?? ""}
                    maxLength={FIELD_MAX_LENGTH.companyName}
                    data-testid="input-company-name"
                    className={INPUT_CLASS}
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                    onChange={(e) =>
                      field.onChange(clampText(e.target.value, FIELD_MAX_LENGTH.companyName))
                    }
                  />
                </FormControl>
                <FieldError />
              </GridField>
            )}
          />
          <FormField
            control={control}
            name="branch"
            render={({ field }) => (
              <GridField>
                <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Branch
                </FormLabel>
                <FormControl>
                  <Input
                    name={field.name}
                    ref={field.ref}
                    onBlur={field.onBlur}
                    value={field.value ?? ""}
                    maxLength={FIELD_MAX_LENGTH.branch}
                    data-testid="input-branch"
                    className={INPUT_CLASS}
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                    onChange={(e) =>
                      field.onChange(clampText(e.target.value, FIELD_MAX_LENGTH.branch))
                    }
                  />
                </FormControl>
                <FieldError />
              </GridField>
            )}
          />
          <FormField
            control={control}
            name="departmentId"
            render={({ field }) => (
              <GridField>
                <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Department <span className="text-[#ff3e7a]">*</span>
                </FormLabel>
                <Select onValueChange={field.onChange} value={field.value ?? ""}>
                  <FormControl>
                    <SelectTrigger
                      data-testid="select-department"
                      className={SELECT_TRIGGER_CLASS}
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      <SelectValue placeholder="Select department" />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent className="bg-[rgba(14,22,42,0.95)] border-[rgba(38,52,83,0.5)]">
                    {departments.map((dept) => (
                      <SelectItem key={String(dept.id)} value={String(dept.id)} className="text-[#f9faff]">
                        {dept.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldError />
              </GridField>
            )}
          />
          <FormField
            control={control}
            name="designation"
            render={({ field }) => (
              <GridField>
                <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Designation
                </FormLabel>
                <FormControl>
                  <Input
                    name={field.name}
                    ref={field.ref}
                    onBlur={field.onBlur}
                    value={field.value ?? ""}
                    maxLength={FIELD_MAX_LENGTH.designation}
                    data-testid="input-designation"
                    className={INPUT_CLASS}
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                    onChange={(e) =>
                      field.onChange(clampText(e.target.value, FIELD_MAX_LENGTH.designation))
                    }
                  />
                </FormControl>
                <FieldError />
              </GridField>
            )}
          />
          <FormField
            control={control}
            name="position"
            render={({ field }) => (
              <GridField>
                <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Job Title
                </FormLabel>
                <FormControl>
                  <Input
                    name={field.name}
                    ref={field.ref}
                    onBlur={field.onBlur}
                    value={field.value ?? ""}
                    maxLength={FIELD_MAX_LENGTH.position}
                    data-testid="input-position"
                    className={INPUT_CLASS}
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                    onChange={(e) =>
                      field.onChange(clampText(e.target.value, FIELD_MAX_LENGTH.position))
                    }
                  />
                </FormControl>
                <FieldError />
              </GridField>
            )}
          />
          <FormField
            control={control}
            name="reportingManagerId"
            render={({ field }) => (
              <GridField fullWidth>
                <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Reporting Manager
                </FormLabel>
                <Select
                  onValueChange={(val) => field.onChange(val === "__none__" ? "" : val)}
                  value={field.value ? field.value : "__none__"}
                >
                  <FormControl>
                    <SelectTrigger
                      data-testid="select-reporting-manager"
                      className={SELECT_TRIGGER_CLASS}
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      <SelectValue placeholder="Select manager" />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent className="bg-[rgba(14,22,42,0.95)] border-[rgba(38,52,83,0.5)]">
                    <SelectItem value="__none__" className="text-[#f9faff]">
                      None
                    </SelectItem>
                    {managers.map((m) => (
                      <SelectItem key={String(m.id)} value={String(m.id)} className="text-[#f9faff]">
                        {m.firstName} {m.lastName} ({m.employeeId})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldError />
              </GridField>
            )}
          />

          <SectionTitle>Work Schedule</SectionTitle>
          <FormField
            control={control}
            name="shiftId"
            render={({ field }) => (
              <GridField>
                <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Shift <span className="text-[#ff3e7a]">*</span>
                </FormLabel>
                <Select onValueChange={field.onChange} value={field.value ?? ""}>
                  <FormControl>
                    <SelectTrigger
                      data-testid="select-shift"
                      className={SELECT_TRIGGER_CLASS}
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      <SelectValue placeholder="Select shift" />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent className="bg-[rgba(14,22,42,0.95)] border-[rgba(38,52,83,0.5)]">
                    {shifts.map((shift) => (
                      <SelectItem key={String(shift.id)} value={String(shift.id)} className="text-[#f9faff]">
                        {shift.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldError />
              </GridField>
            )}
          />
          <FormField
            control={control}
            name="workLocation"
            render={({ field }) => (
              <GridField>
                <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Work Location
                </FormLabel>
                <FormControl>
                  <Input
                    name={field.name}
                    ref={field.ref}
                    onBlur={field.onBlur}
                    value={field.value ?? ""}
                    maxLength={FIELD_MAX_LENGTH.workLocation}
                    data-testid="input-work-location"
                    className={INPUT_CLASS}
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                    onChange={(e) =>
                      field.onChange(clampText(e.target.value, FIELD_MAX_LENGTH.workLocation))
                    }
                  />
                </FormControl>
                <FieldError />
              </GridField>
            )}
          />
          <FormField
            control={control}
            name="workMode"
            render={({ field }) => (
              <GridField>
                <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Work Mode
                </FormLabel>
                <Select onValueChange={field.onChange} value={field.value || undefined}>
                  <FormControl>
                    <SelectTrigger
                      data-testid="select-work-mode"
                      className={SELECT_TRIGGER_CLASS}
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      <SelectValue placeholder="Select" />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent className="bg-[rgba(14,22,42,0.95)] border-[rgba(38,52,83,0.5)]">
                    {["Office", "Remote", "Hybrid"].map((mode) => (
                      <SelectItem key={mode} value={mode} className="text-[#f9faff]">
                        {mode}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldError />
              </GridField>
            )}
          />
        </div>
      )}

      {activeStep === "salary" && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-x-5 gap-y-4">
            <SectionTitle>Compensation</SectionTitle>
            <FormField
              control={control}
              name="salaryType"
              render={({ field }) => (
                <GridField>
                  <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Salary Type
                  </FormLabel>
                  <Select
                    onValueChange={(val) => field.onChange(val.toUpperCase())}
                    value={field.value ?? ""}
                  >
                    <FormControl>
                      <SelectTrigger
                        data-testid="select-salary-type"
                        className={SELECT_TRIGGER_CLASS}
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                      >
                        <SelectValue placeholder="" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent className="bg-[rgba(14,22,42,0.95)] border-[rgba(38,52,83,0.5)]">
                      <SelectItem value="MONTHLY" className="text-[#f9faff]">
                        Monthly
                      </SelectItem>
                      <SelectItem value="HOURLY" className="text-[#f9faff]">
                        Hourly
                      </SelectItem>
                    </SelectContent>
                  </Select>
                  <FieldError />
                </GridField>
              )}
            />
            <FormField
              control={control}
              name="currency"
              render={({ field }) => (
                <GridField>
                  <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Currency
                  </FormLabel>
                  <Select onValueChange={field.onChange} value={field.value ?? ""}>
                    <FormControl>
                      <SelectTrigger
                        data-testid="select-currency"
                        className={SELECT_TRIGGER_CLASS}
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                      >
                        <SelectValue placeholder="" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent className="bg-[rgba(14,22,42,0.95)] border-[rgba(38,52,83,0.5)]">
                      <SelectItem value="PKR" className="text-[#f9faff]">
                        PKR - Pakistani Rupee
                      </SelectItem>
                      <SelectItem value="USD" className="text-[#f9faff]">
                        USD - US Dollar
                      </SelectItem>
                      <SelectItem value="AED" className="text-[#f9faff]">
                        AED - UAE Dirham
                      </SelectItem>
                      <SelectItem value="EUR" className="text-[#f9faff]">
                        EUR - Euro
                      </SelectItem>
                    </SelectContent>
                  </Select>
                  <FieldError />
                </GridField>
              )}
            />
            <FormField
              control={control}
              name="basicSalary"
              render={({ field }) => (
                <GridField>
                  <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Basic Salary
                  </FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      step="0.01"
                      value={field.value ?? ""}
                      onChange={(e) =>
                        field.onChange(e.target.value === "" ? undefined : parseFloat(e.target.value))
                      }
                      name={field.name}
                      onBlur={field.onBlur}
                      ref={field.ref}
                      data-testid="input-basic-salary"
                      className={NUMBER_INPUT_CLASS}
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    />
                  </FormControl>
                  <FieldError />
                </GridField>
              )}
            />
            <FormField
              control={control}
              name="payrollGroup"
              render={({ field }) => (
                <GridField>
                  <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Payroll Group
                  </FormLabel>
                  <FormControl>
                    <Input
                      name={field.name}
                      ref={field.ref}
                      onBlur={field.onBlur}
                      value={field.value ?? ""}
                      maxLength={FIELD_MAX_LENGTH.payrollGroup}
                      data-testid="input-payroll-group"
                      className={INPUT_CLASS}
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                      onChange={(e) =>
                        field.onChange(clampText(e.target.value, FIELD_MAX_LENGTH.payrollGroup))
                      }
                    />
                  </FormControl>
                  <FieldError />
                </GridField>
              )}
            />
            <FormField
              control={control}
              name="payFrequency"
              render={({ field }) => (
                <GridField>
                  <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Pay Frequency
                  </FormLabel>
                  <Select onValueChange={field.onChange} value={field.value || undefined}>
                    <FormControl>
                      <SelectTrigger
                        data-testid="select-pay-frequency"
                        className={SELECT_TRIGGER_CLASS}
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                      >
                        <SelectValue placeholder="Select" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent className="bg-[rgba(14,22,42,0.95)] border-[rgba(38,52,83,0.5)]">
                      {["Monthly", "Bi-weekly", "Weekly"].map((freq) => (
                        <SelectItem key={freq} value={freq} className="text-[#f9faff]">
                          {freq}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FieldError />
                </GridField>
              )}
            />
          </div>

          <div className="grid grid-cols-2 gap-x-5 gap-y-4">
            <SectionTitle>Allowances</SectionTitle>
            <FormField
              control={control}
              name="houseAllowance"
              render={({ field }) => (
                <GridField>
                  <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    House Allowance
                  </FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      step="0.01"
                      value={field.value ?? ""}
                      onChange={(e) =>
                        field.onChange(e.target.value === "" ? undefined : parseFloat(e.target.value))
                      }
                      name={field.name}
                      onBlur={field.onBlur}
                      ref={field.ref}
                      data-testid="input-house-allowance"
                      className={NUMBER_INPUT_CLASS}
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    />
                  </FormControl>
                  <FieldError />
                </GridField>
              )}
            />
            <FormField
              control={control}
              name="medicalAllowance"
              render={({ field }) => (
                <GridField>
                  <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Medical Allowance
                  </FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      step="0.01"
                      value={field.value ?? ""}
                      onChange={(e) =>
                        field.onChange(e.target.value === "" ? undefined : parseFloat(e.target.value))
                      }
                      name={field.name}
                      onBlur={field.onBlur}
                      ref={field.ref}
                      data-testid="input-medical-allowance"
                      className={NUMBER_INPUT_CLASS}
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    />
                  </FormControl>
                  <FieldError />
                </GridField>
              )}
            />
            <FormField
              control={control}
              name="transportationAllowance"
              render={({ field }) => (
                <GridField>
                  <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Transport Allowance
                  </FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      step="0.01"
                      value={field.value ?? ""}
                      onChange={(e) =>
                        field.onChange(e.target.value === "" ? undefined : parseFloat(e.target.value))
                      }
                      name={field.name}
                      onBlur={field.onBlur}
                      ref={field.ref}
                      data-testid="input-transportation-allowance"
                      className={NUMBER_INPUT_CLASS}
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    />
                  </FormControl>
                  <FieldError />
                </GridField>
              )}
            />
            <FormField
              control={control}
              name="otherAllowances"
              render={({ field }) => (
                <GridField>
                  <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Other Allowances
                  </FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      step="0.01"
                      value={field.value ?? ""}
                      onChange={(e) =>
                        field.onChange(e.target.value === "" ? undefined : parseFloat(e.target.value))
                      }
                      name={field.name}
                      onBlur={field.onBlur}
                      ref={field.ref}
                      data-testid="input-other-allowances"
                      className={NUMBER_INPUT_CLASS}
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    />
                  </FormControl>
                  <FieldError />
                </GridField>
              )}
            />
          </div>

          {isHourly && (
            <div className="grid grid-cols-2 gap-x-5 gap-y-4">
              <FormField
                control={control}
                name="hourlyRate"
                render={({ field }) => (
                  <GridField>
                    <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      Hourly Rate
                    </FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        step="0.01"
                        value={field.value ?? ""}
                        onChange={(e) =>
                          field.onChange(
                            e.target.value === "" ? undefined : parseFloat(e.target.value),
                          )
                        }
                        name={field.name}
                        onBlur={field.onBlur}
                        ref={field.ref}
                        data-testid="input-hourly-rate"
                        className={NUMBER_INPUT_CLASS}
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                      />
                    </FormControl>
                    <FieldError />
                  </GridField>
                )}
              />
              <FormField
                control={control}
                name="overtimeHourlyRate"
                render={({ field }) => (
                  <GridField>
                    <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      Overtime Hourly Rate
                    </FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        step="0.01"
                        value={field.value ?? ""}
                        onChange={(e) =>
                          field.onChange(
                            e.target.value === "" ? undefined : parseFloat(e.target.value),
                          )
                        }
                        name={field.name}
                        onBlur={field.onBlur}
                        ref={field.ref}
                        data-testid="input-overtime-hourly-rate"
                        className={NUMBER_INPUT_CLASS}
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                      />
                    </FormControl>
                    <FieldError />
                  </GridField>
                )}
              />
              <FormField
                control={control}
                name="overtimeRate"
                render={({ field }) => (
                  <GridField>
                    <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      Overtime Multiplier
                    </FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        step="0.1"
                        value={field.value ?? ""}
                        onChange={(e) =>
                          field.onChange(
                            e.target.value === "" ? undefined : parseFloat(e.target.value),
                          )
                        }
                        name={field.name}
                        onBlur={field.onBlur}
                        ref={field.ref}
                        data-testid="input-overtime-rate"
                        className={NUMBER_INPUT_CLASS}
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                      />
                    </FormControl>
                    <FieldError />
                  </GridField>
                )}
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-x-5 gap-y-4">
            <SectionTitle>Bank Details</SectionTitle>
            <FormField
              control={control}
              name="bankName"
              render={({ field }) => (
                <GridField>
                  <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Bank Name
                  </FormLabel>
                  <FormControl>
                    <Input
                      name={field.name}
                      ref={field.ref}
                      onBlur={field.onBlur}
                      value={field.value ?? ""}
                      maxLength={FIELD_MAX_LENGTH.bankName}
                      data-testid="input-bank-name"
                      className={INPUT_CLASS}
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                      onChange={(e) =>
                        field.onChange(clampText(e.target.value, FIELD_MAX_LENGTH.bankName))
                      }
                    />
                  </FormControl>
                  <FieldError />
                </GridField>
              )}
            />
            <FormField
              control={control}
              name="accountTitle"
              render={({ field }) => (
                <GridField>
                  <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Account Title
                  </FormLabel>
                  <FormControl>
                    <Input
                      name={field.name}
                      ref={field.ref}
                      onBlur={field.onBlur}
                      value={field.value ?? ""}
                      maxLength={FIELD_MAX_LENGTH.accountTitle}
                      data-testid="input-account-title"
                      className={INPUT_CLASS}
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                      onChange={(e) =>
                        field.onChange(clampText(e.target.value, FIELD_MAX_LENGTH.accountTitle))
                      }
                    />
                  </FormControl>
                  <FieldError />
                </GridField>
              )}
            />
            <FormField
              control={control}
              name="accountNumber"
              render={({ field }) => (
                <GridField>
                  <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Account Number
                  </FormLabel>
                  <FormControl>
                    <Input
                      name={field.name}
                      ref={field.ref}
                      onBlur={field.onBlur}
                      value={field.value ?? ""}
                      maxLength={FIELD_MAX_LENGTH.accountNumber}
                      data-testid="input-account-number"
                      className={INPUT_CLASS}
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                      onChange={(e) =>
                        field.onChange(clampText(e.target.value, FIELD_MAX_LENGTH.accountNumber))
                      }
                    />
                  </FormControl>
                  <FieldError />
                </GridField>
              )}
            />
            <FormField
              control={control}
              name="iban"
              render={({ field }) => (
                <GridField>
                  <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    IBAN
                  </FormLabel>
                  <FormControl>
                    <Input
                      name={field.name}
                      ref={field.ref}
                      onBlur={field.onBlur}
                      value={field.value ?? ""}
                      maxLength={FIELD_MAX_LENGTH.iban}
                      data-testid="input-iban"
                      className={INPUT_CLASS}
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                      onChange={(e) =>
                        field.onChange(clampText(e.target.value, FIELD_MAX_LENGTH.iban))
                      }
                    />
                  </FormControl>
                  <FieldError />
                </GridField>
              )}
            />
            <FormField
              control={control}
              name="bankBranchName"
              render={({ field }) => (
                <GridField>
                  <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Branch Name
                  </FormLabel>
                  <FormControl>
                    <Input
                      name={field.name}
                      ref={field.ref}
                      onBlur={field.onBlur}
                      value={field.value ?? ""}
                      maxLength={FIELD_MAX_LENGTH.bankBranchName}
                      data-testid="input-bank-branch-name"
                      className={INPUT_CLASS}
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                      onChange={(e) =>
                        field.onChange(clampText(e.target.value, FIELD_MAX_LENGTH.bankBranchName))
                      }
                    />
                  </FormControl>
                  <FieldError />
                </GridField>
              )}
            />
          </div>

          <div className="grid grid-cols-2 gap-x-5 gap-y-4">
            <SectionTitle>Tax</SectionTitle>
            <FormField
              control={control}
              name="taxNumber"
              render={({ field }) => (
                <GridField>
                  <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Tax Number (NTN)
                  </FormLabel>
                  <FormControl>
                    <Input
                      name={field.name}
                      ref={field.ref}
                      onBlur={field.onBlur}
                      value={field.value ?? ""}
                      maxLength={FIELD_MAX_LENGTH.taxNumber}
                      data-testid="input-tax-number"
                      className={INPUT_CLASS}
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                      onChange={(e) =>
                        field.onChange(clampText(e.target.value, FIELD_MAX_LENGTH.taxNumber))
                      }
                    />
                  </FormControl>
                  <FieldError />
                </GridField>
              )}
            />
            <FormField
              control={control}
              name="taxCategory"
              render={({ field }) => (
                <GridField>
                  <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Tax Category
                  </FormLabel>
                  <FormControl>
                    <Input
                      name={field.name}
                      ref={field.ref}
                      onBlur={field.onBlur}
                      value={field.value ?? ""}
                      maxLength={FIELD_MAX_LENGTH.taxCategory}
                      data-testid="input-tax-category"
                      className={INPUT_CLASS}
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                      onChange={(e) =>
                        field.onChange(clampText(e.target.value, FIELD_MAX_LENGTH.taxCategory))
                      }
                    />
                  </FormControl>
                  <FieldError />
                </GridField>
              )}
            />
            <FormField
              control={control}
              name="monthlyTaxDeduction"
              render={({ field }) => (
                <GridField>
                  <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Monthly Tax Deduction
                  </FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      step="0.01"
                      value={field.value ?? ""}
                      onChange={(e) =>
                        field.onChange(e.target.value === "" ? undefined : parseFloat(e.target.value))
                      }
                      name={field.name}
                      onBlur={field.onBlur}
                      ref={field.ref}
                      data-testid="input-monthly-tax-deduction"
                      className={NUMBER_INPUT_CLASS}
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    />
                  </FormControl>
                  <FieldError />
                </GridField>
              )}
            />
          </div>

          <div className="space-y-4">
            <FormField
              control={control}
              name="overtimeEligible"
              render={({ field }) => (
                <FormItem className="flex flex-row items-start space-x-3 space-y-0">
                  <FormControl>
                    <Checkbox
                      checked={field.value}
                      onCheckedChange={field.onChange}
                      data-testid="checkbox-overtime-eligible"
                      className="mt-1"
                    />
                  </FormControl>
                  <div className="space-y-1 leading-none flex-1">
                    <FormLabel
                      className="text-xs text-[#f9faff] leading-5"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      Assign Overtime
                    </FormLabel>
                    <FieldError />
                  </div>
                </FormItem>
              )}
            />
            <FormField
              control={control}
              name="isExemptEmployee"
              render={({ field }) => (
                <FormItem className="flex flex-row items-start space-x-3 space-y-0">
                  <FormControl>
                    <Checkbox
                      checked={field.value}
                      onCheckedChange={field.onChange}
                      data-testid="checkbox-exempt-employee"
                      className="mt-1"
                    />
                  </FormControl>
                  <div className="space-y-1 leading-none flex-1">
                    <FormLabel
                      className="text-xs text-[#f9faff] leading-5"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      Exempt Employee
                    </FormLabel>
                    <FieldError />
                  </div>
                </FormItem>
              )}
            />
          </div>
        </div>
      )}

      {activeStep === "documents" && (
        <div className="space-y-4">
          <p
            className="text-[11px] text-[#676d7f] leading-4"
            style={{ fontFamily: "'Aeonik', sans-serif" }}
          >
            JPG, PNG, WEBP, or PDF · Max 10MB per file. All documents are optional.
          </p>

          <div className="rounded-[12px] bg-[rgba(14,22,42,0.4)] p-4">
            <h4
              className="mb-3 text-xs font-medium uppercase tracking-wide text-[#b24cff]"
              style={{ fontFamily: "'Aeonik', sans-serif" }}
            >
              Identity
            </h4>
            <div className="mb-3 grid grid-cols-2 gap-3">
              <FormField
                control={control}
                name="nicFrontDocumentUrl"
                render={({ field }) => (
                  <GridField>
                    <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      CNIC Front
                    </FormLabel>
                    <FormControl>
                      <EmployeeDocumentUploader
                        label="CNIC Front"
                        value={field.value}
                        onChange={field.onChange}
                        variant="dashed"
                        acceptImagesOnly
                        hideHint
                      />
                    </FormControl>
                    <FieldError />
                  </GridField>
                )}
              />
              <FormField
                control={control}
                name="nicBackDocumentUrl"
                render={({ field }) => (
                  <GridField>
                    <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      CNIC Back
                    </FormLabel>
                    <FormControl>
                      <EmployeeDocumentUploader
                        label="CNIC Back"
                        value={field.value}
                        onChange={field.onChange}
                        variant="dashed"
                        acceptImagesOnly
                        hideHint
                      />
                    </FormControl>
                    <FieldError />
                  </GridField>
                )}
              />
            </div>
            <FormField
              control={control}
              name="passportDocumentUrl"
              render={({ field }) => (
                <FormItem className="space-y-0">
                  <FormControl>
                    <EmployeeDocumentUploader
                      label="Passport"
                      value={field.value}
                      onChange={field.onChange}
                      hideHint
                    />
                  </FormControl>
                  <FieldError />
                </FormItem>
              )}
            />
          </div>

          <div className="rounded-[12px] bg-[rgba(14,22,42,0.4)] p-4">
            <h4
              className="mb-3 text-xs font-medium uppercase tracking-wide text-[#b24cff]"
              style={{ fontFamily: "'Aeonik', sans-serif" }}
            >
              Education
            </h4>
            <div className="space-y-2">
              <FormField
                control={control}
                name="qualificationDocumentUrl"
                render={({ field }) => (
                  <FormItem className="space-y-0">
                    <FormControl>
                      <EmployeeDocumentUploader
                        label="Highest Degree"
                        value={field.value}
                        onChange={field.onChange}
                        hideHint
                      />
                    </FormControl>
                    <FieldError />
                  </FormItem>
                )}
              />
              <FormField
                control={control}
                name="additionalCertificatesUrl"
                render={({ field }) => (
                  <FormItem className="space-y-0">
                    <FormControl>
                      <EmployeeDocumentUploader
                        label="Additional Certificates"
                        value={field.value}
                        onChange={field.onChange}
                        hideHint
                      />
                    </FormControl>
                    <FieldError />
                  </FormItem>
                )}
              />
            </div>
          </div>

          <div className="rounded-[12px] bg-[rgba(14,22,42,0.4)] p-4">
            <h4
              className="mb-3 text-xs font-medium uppercase tracking-wide text-[#b24cff]"
              style={{ fontFamily: "'Aeonik', sans-serif" }}
            >
              Employment
            </h4>
            <div className="space-y-2">
              <FormField
                control={control}
                name="resumeDocumentUrl"
                render={({ field }) => (
                  <FormItem className="space-y-0">
                    <FormControl>
                      <EmployeeDocumentUploader
                        label="Resume / CV"
                        value={field.value}
                        onChange={field.onChange}
                        hideHint
                      />
                    </FormControl>
                    <FieldError />
                  </FormItem>
                )}
              />
              <FormField
                control={control}
                name="appointmentLetterUrl"
                render={({ field }) => (
                  <FormItem className="space-y-0">
                    <FormControl>
                      <EmployeeDocumentUploader
                        label="Appointment Letter"
                        value={field.value}
                        onChange={field.onChange}
                        hideHint
                      />
                    </FormControl>
                    <FieldError />
                  </FormItem>
                )}
              />
              <FormField
                control={control}
                name="experienceCertificateUrl"
                render={({ field }) => (
                  <FormItem className="space-y-0">
                    <FormControl>
                      <EmployeeDocumentUploader
                        label="Experience Certificate"
                        value={field.value}
                        onChange={field.onChange}
                        hideHint
                      />
                    </FormControl>
                    <FieldError />
                  </FormItem>
                )}
              />
              <FormField
                control={control}
                name="employerCertificateUrl"
                render={({ field }) => (
                  <FormItem className="space-y-0">
                    <FormControl>
                      <EmployeeDocumentUploader
                        label="Last Employer Certificate"
                        value={field.value}
                        onChange={field.onChange}
                        hideHint
                      />
                    </FormControl>
                    <FieldError />
                  </FormItem>
                )}
              />
            </div>
          </div>

          <div className="rounded-[12px] bg-[rgba(14,22,42,0.4)] p-4">
            <h4
              className="mb-3 text-xs font-medium uppercase tracking-wide text-[#b24cff]"
              style={{ fontFamily: "'Aeonik', sans-serif" }}
            >
              Compliance
            </h4>
            <div className="space-y-2">
              <FormField
                control={control}
                name="signedContractUrl"
                render={({ field }) => (
                  <FormItem className="space-y-0">
                    <FormControl>
                      <EmployeeDocumentUploader
                        label="Signed Employment Contract"
                        value={field.value}
                        onChange={field.onChange}
                        hideHint
                      />
                    </FormControl>
                    <FieldError />
                  </FormItem>
                )}
              />
              <FormField
                control={control}
                name="ndaDocumentUrl"
                render={({ field }) => (
                  <FormItem className="space-y-0">
                    <FormControl>
                      <EmployeeDocumentUploader
                        label="NDA"
                        value={field.value}
                        onChange={field.onChange}
                        hideHint
                      />
                    </FormControl>
                    <FieldError />
                  </FormItem>
                )}
              />
              <FormField
                control={control}
                name="otherDocumentsUrl"
                render={({ field }) => (
                  <FormItem className="space-y-0">
                    <FormControl>
                      <EmployeeDocumentUploader
                        label="Other Documents"
                        value={field.value}
                        onChange={field.onChange}
                        hideHint
                      />
                    </FormControl>
                    <FieldError />
                  </FormItem>
                )}
              />
            </div>
          </div>
        </div>
      )}

      {activeStep === "assets" && (
        <EmployeeAssetAllocationStep
          control={control}
          allocations={Array.isArray(values.assetAllocations) ? values.assetAllocations : []}
          onChange={(next) => onAssetAllocationsChange?.(next)}
        />
      )}

      {activeStep === "review" && (
        <div className="space-y-6">
          <div className="rounded-[12px] bg-[rgba(14,22,42,0.45)] p-4">
            <h4
              className="mb-2 text-sm font-medium text-[#f9faff]"
              style={{ fontFamily: "'Aeonik', sans-serif" }}
            >
              Personal Information
            </h4>
            <ReviewRow label="Employee ID" value={values.employeeId} />
            <ReviewRow label="Name" value={`${values.firstName || ""} ${values.lastName || ""}`.trim()} />
            <ReviewRow label="Email" value={values.email} />
            <ReviewRow label="Phone" value={values.phone} />
            <ReviewRow label="Date of Birth" value={values.dateOfBirth} />
            <ReviewRow label="Marital Status" value={values.maritalStatus} />
            <ReviewRow label="Nationality" value={values.nationality} />
            <ReviewRow label="CNIC / National ID" value={values.nationalId} />
            <ReviewRow
              label="Address"
              value={[values.city, values.province, values.country].filter(Boolean).join(", ")}
            />
            <ReviewRow
              label="Emergency Contact"
              value={
                values.emergencyContactName
                  ? `${values.emergencyContactName} (${values.emergencyContactRelationship || "—"}) ${values.emergencyContactPhone || ""}`
                  : ""
              }
            />
          </div>

          <div className="rounded-[12px] bg-[rgba(14,22,42,0.45)] p-4">
            <h4
              className="mb-2 text-sm font-medium text-[#f9faff]"
              style={{ fontFamily: "'Aeonik', sans-serif" }}
            >
              Employment Details
            </h4>
            <ReviewRow label="Joining Date" value={values.hireDate} />
            <ReviewRow label="Employment Type" value={values.employmentType} />
            <ReviewRow label="Status" value={values.status} />
            <ReviewRow label="Probation Period" value={values.probationPeriod} />
            <ReviewRow label="Company" value={values.companyName} />
            <ReviewRow label="Branch" value={values.branch} />
            <ReviewRow label="Department" value={departmentName} />
            <ReviewRow label="Designation" value={values.designation} />
            <ReviewRow label="Job Title" value={values.position} />
            <ReviewRow label="Reporting Manager" value={managerName} />
            <ReviewRow label="Shift" value={shiftName} />
            <ReviewRow label="Work Location" value={values.workLocation} />
            <ReviewRow label="Work Mode" value={values.workMode} />
          </div>

          <div className="rounded-[12px] bg-[rgba(14,22,42,0.45)] p-4">
            <h4
              className="mb-2 text-sm font-medium text-[#f9faff]"
              style={{ fontFamily: "'Aeonik', sans-serif" }}
            >
              Salary Details
            </h4>
            <ReviewRow label="Salary Type" value={values.salaryType} />
            <ReviewRow label="Basic Salary" value={values.basicSalary} />
            <ReviewRow label="Currency" value={values.currency} />
            <ReviewRow label="Payroll Group" value={values.payrollGroup} />
            <ReviewRow label="Pay Frequency" value={values.payFrequency} />
            <ReviewRow label="House Allowance" value={values.houseAllowance} />
            <ReviewRow label="Medical Allowance" value={values.medicalAllowance} />
            <ReviewRow label="Transport Allowance" value={values.transportationAllowance} />
            <ReviewRow label="Other Allowances" value={values.otherAllowances} />
            <ReviewRow label="Bank" value={values.bankName} />
            <ReviewRow label="Account Title" value={values.accountTitle} />
            <ReviewRow label="Account Number" value={values.accountNumber} />
            <ReviewRow label="IBAN" value={values.iban} />
            <ReviewRow label="Tax Number" value={values.taxNumber} />
            <ReviewRow label="Tax Category" value={values.taxCategory} />
          </div>

          <div className="rounded-[12px] bg-[rgba(14,22,42,0.45)] p-4">
            <h4
              className="mb-2 text-sm font-medium text-[#f9faff]"
              style={{ fontFamily: "'Aeonik', sans-serif" }}
            >
              Uploaded Documents
            </h4>
            <ReviewRow label="CNIC Front" value={values.nicFrontDocumentUrl ? "Uploaded" : ""} />
            <ReviewRow label="CNIC Back" value={values.nicBackDocumentUrl ? "Uploaded" : ""} />
            <ReviewRow label="Passport" value={values.passportDocumentUrl ? "Uploaded" : ""} />
            <ReviewRow label="Highest Degree" value={values.qualificationDocumentUrl ? "Uploaded" : ""} />
            <ReviewRow
              label="Additional Certificates"
              value={values.additionalCertificatesUrl ? "Uploaded" : ""}
            />
            <ReviewRow label="Resume / CV" value={values.resumeDocumentUrl ? "Uploaded" : ""} />
            <ReviewRow
              label="Appointment Letter"
              value={values.appointmentLetterUrl ? "Uploaded" : ""}
            />
            <ReviewRow
              label="Experience Certificate"
              value={values.experienceCertificateUrl ? "Uploaded" : ""}
            />
            <ReviewRow
              label="Last Employer Certificate"
              value={values.employerCertificateUrl ? "Uploaded" : ""}
            />
            <ReviewRow label="Signed Contract" value={values.signedContractUrl ? "Uploaded" : ""} />
            <ReviewRow label="NDA" value={values.ndaDocumentUrl ? "Uploaded" : ""} />
            <ReviewRow label="Other Documents" value={values.otherDocumentsUrl ? "Uploaded" : ""} />
          </div>

          <div className="rounded-[12px] bg-[rgba(14,22,42,0.45)] p-4">
            <h4
              className="mb-2 text-sm font-medium text-[#f9faff]"
              style={{ fontFamily: "'Aeonik', sans-serif" }}
            >
              Asset Allocation
            </h4>
            {Array.isArray(values.assetAllocations) && values.assetAllocations.length > 0 ? (
              values.assetAllocations.map(
                (
                  item: {
                    name?: string;
                    category?: string;
                    serialNumber?: string;
                    condition?: string;
                  },
                  index: number,
                ) => (
                  <ReviewRow
                    key={`${item.name}-${index}`}
                    label={item.category || "Asset"}
                    value={`${item.name || "—"}${item.serialNumber ? ` · SN ${item.serialNumber}` : ""}${item.condition ? ` · ${item.condition}` : ""}`}
                  />
                ),
              )
            ) : (
              <ReviewRow label="Assets" value="None allocated" />
            )}
          </div>

          <div className="space-y-4 pt-2">
            <FormField
              control={control}
              name="confirmInfoCorrect"
              render={({ field }) => (
                <FormItem className="flex flex-row items-start space-x-3 space-y-0">
                  <FormControl>
                    <Checkbox
                      checked={!!field.value}
                      onCheckedChange={field.onChange}
                      data-testid="checkbox-confirm-info"
                      className="mt-1"
                    />
                  </FormControl>
                  <div className="space-y-1 leading-none flex-1">
                    <FormLabel
                      className="text-xs text-[#f9faff] leading-5"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      I confirm that the information is correct.
                    </FormLabel>
                    <FieldError />
                  </div>
                </FormItem>
              )}
            />
            <FormField
              control={control}
              name="agreeToPolicies"
              render={({ field }) => (
                <FormItem className="flex flex-row items-start space-x-3 space-y-0">
                  <FormControl>
                    <Checkbox
                      checked={!!field.value}
                      onCheckedChange={field.onChange}
                      data-testid="checkbox-agree-policies"
                      className="mt-1"
                    />
                  </FormControl>
                  <div className="space-y-1 leading-none flex-1">
                    <FormLabel
                      className="text-xs text-[#f9faff] leading-5"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      I agree to company policies.
                    </FormLabel>
                    <FieldError />
                  </div>
                </FormItem>
              )}
            />
          </div>
        </div>
      )}
    </div>
  );
}
