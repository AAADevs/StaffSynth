import { useState, useEffect, useMemo, useRef } from "react";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Plus } from "lucide-react";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
} from "@/components/ui/form";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import type { Employee, Department, Shift } from "@/types";
import { z } from "zod";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmployeePhotoUploader } from "@/components/employee-photo-uploader";
import {
  EmployeeOnboardingSteps,
  ONBOARDING_STEPS,
  STEP_FIELDS,
  type OnboardingStepId,
} from "@/components/employee-form-tabbed-fields";
import type { AssetAllocationFormItem } from "@/components/employee-asset-allocation-step";
import {
  isValidPhoneNumber,
  PHONE_VALIDATION_MESSAGE,
} from "@/lib/phone";

const DRAFT_STORAGE_KEY = "staffsynth:employee-onboarding-draft";

const optionalText = (max = 100) => z.string().trim().max(max).optional().or(z.literal(""));
const optionalMoney = z.preprocess(
  (v) => (v === "" || v == null ? undefined : v),
  z.coerce.number().min(0).optional(),
);

const assetAllocationSchema = z
  .object({
    assetId: z.string().uuid().optional().or(z.literal("")),
    name: z.string().trim().max(120).optional().or(z.literal("")),
    category: z.string().trim().max(50).optional().or(z.literal("")),
    serialNumber: z.string().trim().max(100).optional().or(z.literal("")),
    brand: z.string().trim().max(80).optional().or(z.literal("")),
    model: z.string().trim().max(80).optional().or(z.literal("")),
    condition: z.string().trim().max(50).optional().or(z.literal("")),
    notes: z.string().trim().max(500).optional().or(z.literal("")),
  })
  .superRefine((item, ctx) => {
    const hasAssetId = Boolean(item.assetId && String(item.assetId).trim());
    if (hasAssetId) return;
    if (!item.name?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Asset name is required",
        path: ["name"],
      });
    }
    if (!item.category?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Category is required",
        path: ["category"],
      });
    }
  });

/** Aligned with staffsynth PG backend createEmployeeSchema */
const formSchema = z
  .object({
    employeeId: z
      .string()
      .trim()
      .min(1, "Employee ID is required")
      .max(10, "Employee ID must be 10 characters or less")
      .regex(/^[a-zA-Z0-9]+$/, "Employee ID can only contain letters and numbers"),
    firstName: z
      .string()
      .trim()
      .min(1, "First name is required")
      .max(50, "First name must be 50 characters or less")
      .regex(/^[\p{L}\s'-]+$/u, "First name can only contain letters"),
    lastName: z
      .string()
      .trim()
      .min(1, "Last name is required")
      .max(50, "Last name must be 50 characters or less")
      .regex(/^[\p{L}\s'-]+$/u, "Last name can only contain letters"),
    email: z
      .string()
      .trim()
      .min(1, "Email is required")
      .max(100, "Email is too long")
      .email("Please enter a valid email address"),
    phone: z
      .string()
      .trim()
      .optional()
      .refine(isValidPhoneNumber, PHONE_VALIDATION_MESSAGE),
    dateOfBirth: optionalText(20),
    maritalStatus: optionalText(30),
    nationality: optionalText(50),
    nationalId: optionalText(30),
    country: optionalText(50),
    province: optionalText(50),
    city: optionalText(50),
    emergencyContactName: optionalText(80),
    emergencyContactRelationship: optionalText(50),
    emergencyContactPhone: z
      .string()
      .trim()
      .optional()
      .refine(isValidPhoneNumber, PHONE_VALIDATION_MESSAGE),

    hireDate: optionalText(20),
    employmentType: optionalText(30),
    probationPeriod: optionalText(50),
    companyName: optionalText(100),
    branch: optionalText(100),
    team: optionalText(100),
    designation: optionalText(100),
    workLocation: optionalText(100),
    workMode: optionalText(30),
    reportingManagerId: z.preprocess(
      (v) => (v === "" || v == null ? undefined : v),
      z.string().uuid().optional(),
    ),

    departmentId: z
      .string({ required_error: "Please select a department" })
      .uuid("Please select a valid department"),
    shiftId: z
      .string({ required_error: "Please select a shift" })
      .uuid("Please select a valid shift"),
    position: z.string().trim().max(100, "Job title is too long").optional(),
    status: z.preprocess(
      (v) => (v === "" || v == null ? undefined : v),
      z.enum(["active", "inactive", "on_leave"], {
        required_error: "Please select a status",
      }),
    ),
    biometricId: z.string().trim().max(50, "Biometric ID is too long").optional(),

    basicSalary: optionalMoney,
    houseAllowance: optionalMoney,
    medicalAllowance: optionalMoney,
    transportationAllowance: optionalMoney,
    otherAllowances: optionalMoney,
    hourlyRate: optionalMoney,
    overtimeHourlyRate: optionalMoney,
    overtimeRate: z.preprocess(
      (v) => (v === "" || v == null ? undefined : v),
      z.coerce.number().min(1, "Overtime multiplier must be at least 1").optional(),
    ),
    overtimeEligible: z.boolean().default(false),
    monthlyTaxDeduction: optionalMoney,
    isExemptEmployee: z.boolean().default(false),
    currency: z.preprocess(
      (v) => (v === "" || v == null ? undefined : v),
      z.string().min(1, "Please select a currency"),
    ),
    payrollGroup: optionalText(50),
    payFrequency: optionalText(30),
    bankName: optionalText(100),
    accountTitle: optionalText(100),
    accountNumber: optionalText(50),
    iban: optionalText(34),
    bankBranchName: optionalText(100),
    taxNumber: optionalText(50),
    taxCategory: optionalText(50),
    photoUrl: z.string().default(""),
    salaryType: z.preprocess(
      (v) => (v === "" || v == null ? undefined : v),
      z.enum(["MONTHLY", "HOURLY"], {
        required_error: "Please select a salary type",
      }),
    ),
    nicFrontDocumentUrl: z.string().default(""),
    nicBackDocumentUrl: z.string().default(""),
    passportDocumentUrl: z.string().default(""),
    qualificationDocumentUrl: z.string().default(""),
    additionalCertificatesUrl: z.string().default(""),
    resumeDocumentUrl: z.string().default(""),
    appointmentLetterUrl: z.string().default(""),
    experienceCertificateUrl: z.string().default(""),
    employerCertificateUrl: z.string().default(""),
    signedContractUrl: z.string().default(""),
    ndaDocumentUrl: z.string().default(""),
    otherDocumentsUrl: z.string().default(""),
    assetAllocations: z.array(assetAllocationSchema).default([]),
    confirmInfoCorrect: z.boolean().default(false),
    agreeToPolicies: z.boolean().default(false),
  })
  .superRefine((data, ctx) => {
    if (data.salaryType === "HOURLY" && (data.hourlyRate == null || data.hourlyRate <= 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Hourly rate is required for hourly employees",
        path: ["hourlyRate"],
      });
    }
  });

function toFormNumber(value: unknown, fallback = 0): number {
  if (value == null || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function toOptionalFormNumber(value: unknown): number | undefined {
  if (value == null || value === "") return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

function toDateInputValue(value?: string | Date | null): string {
  if (!value) return "";
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString().slice(0, 10);
}

function getEmployeeDocumentUrl(employee: Employee | undefined, documentType: string): string {
  return employee?.documents?.find((doc) => doc.documentType === documentType)?.fileUrl ?? "";
}

function getNicFrontDocumentUrl(employee: Employee | undefined): string {
  return getEmployeeDocumentUrl(employee, "NIC_FRONT") || getEmployeeDocumentUrl(employee, "NIC");
}

function normalizeStepId(step?: string): OnboardingStepId {
  const legacy: Record<string, OnboardingStepId> = {
    personal: "basic",
    payroll: "salary",
  };
  const mapped = legacy[step || ""] || step;
  return ONBOARDING_STEPS.some((s) => s.id === mapped)
    ? (mapped as OnboardingStepId)
    : "basic";
}

type FormValues = z.infer<typeof formSchema>;
type EmployeeFormStatus = "active" | "inactive" | "on_leave";

type OnboardingDraft = {
  values: FormValues;
  activeStep: OnboardingStepId;
  completedSteps: OnboardingStepId[];
};

function emptyCreateValues(): FormValues {
  return {
    employeeId: "",
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    dateOfBirth: "",
    maritalStatus: "",
    nationality: "",
    nationalId: "",
    country: "",
    province: "",
    city: "",
    emergencyContactName: "",
    emergencyContactRelationship: "",
    emergencyContactPhone: "",
    hireDate: "",
    employmentType: "",
    probationPeriod: "",
    companyName: "",
    branch: "",
    team: "",
    designation: "",
    workLocation: "",
    workMode: "",
    reportingManagerId: "",
    departmentId: "",
    shiftId: "",
    position: "",
    status: undefined as unknown as FormValues["status"],
    biometricId: "",
    basicSalary: undefined,
    houseAllowance: undefined,
    medicalAllowance: undefined,
    transportationAllowance: undefined,
    otherAllowances: undefined,
    hourlyRate: undefined,
    overtimeHourlyRate: undefined,
    overtimeRate: undefined,
    overtimeEligible: false,
    monthlyTaxDeduction: undefined,
    isExemptEmployee: false,
    currency: undefined as unknown as string,
    payrollGroup: "",
    payFrequency: "",
    bankName: "",
    accountTitle: "",
    accountNumber: "",
    iban: "",
    bankBranchName: "",
    taxNumber: "",
    taxCategory: "",
    photoUrl: "",
    salaryType: undefined as unknown as FormValues["salaryType"],
    nicFrontDocumentUrl: "",
    nicBackDocumentUrl: "",
    passportDocumentUrl: "",
    qualificationDocumentUrl: "",
    additionalCertificatesUrl: "",
    resumeDocumentUrl: "",
    appointmentLetterUrl: "",
    experienceCertificateUrl: "",
    employerCertificateUrl: "",
    signedContractUrl: "",
    ndaDocumentUrl: "",
    otherDocumentsUrl: "",
    assetAllocations: [],
    confirmInfoCorrect: false,
    agreeToPolicies: false,
  };
}

function loadCreateDraft(): OnboardingDraft | null {
  try {
    const raw = sessionStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OnboardingDraft;
    if (!parsed?.values || typeof parsed.values !== "object") return null;
    return {
      ...parsed,
      activeStep: normalizeStepId(parsed.activeStep),
      completedSteps: Array.isArray(parsed.completedSteps)
        ? parsed.completedSteps.map(normalizeStepId)
        : [],
    };
  } catch {
    return null;
  }
}

function saveCreateDraft(draft: OnboardingDraft) {
  try {
    sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // ignore quota / private mode
  }
}

function clearCreateDraft() {
  try {
    sessionStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch {
    // ignore
  }
}

function toApiPayload(data: FormValues) {
  return {
    employeeId: data.employeeId.trim(),
    firstName: data.firstName.trim(),
    lastName: data.lastName.trim(),
    email: data.email.trim(),
    phone: data.phone?.trim() || "",
    dateOfBirth: data.dateOfBirth?.trim() || null,
    maritalStatus: data.maritalStatus?.trim() || "",
    nationality: data.nationality?.trim() || "",
    nationalId: data.nationalId?.trim() || "",
    country: data.country?.trim() || "",
    province: data.province?.trim() || "",
    city: data.city?.trim() || "",
    emergencyContactName: data.emergencyContactName?.trim() || "",
    emergencyContactRelationship: data.emergencyContactRelationship?.trim() || "",
    emergencyContactPhone: data.emergencyContactPhone?.trim() || "",
    hireDate: data.hireDate?.trim() || null,
    employmentType: data.employmentType?.trim() || "",
    probationPeriod: data.probationPeriod?.trim() || "",
    companyName: data.companyName?.trim() || "",
    branch: data.branch?.trim() || "",
    team: data.team?.trim() || "",
    designation: data.designation?.trim() || "",
    workLocation: data.workLocation?.trim() || "",
    workMode: data.workMode?.trim() || "",
    reportingManagerId: data.reportingManagerId?.trim() || null,
    departmentId: data.departmentId,
    shiftId: data.shiftId,
    position: data.position?.trim() || "",
    status: data.status === "on_leave" ? "inactive" : data.status,
    biometricId: data.biometricId?.trim() || undefined,
    salaryType: data.salaryType || "MONTHLY",
    basicSalary: data.basicSalary ?? 0,
    houseAllowance: data.houseAllowance ?? 0,
    medicalAllowance: data.medicalAllowance ?? 0,
    transportationAllowance: data.transportationAllowance ?? 0,
    otherAllowances: data.otherAllowances ?? 0,
    overtimeRate: data.overtimeRate ?? 1.5,
    overtimeEligible: data.overtimeEligible ?? false,
    currency: data.currency || "PKR",
    payrollGroup: data.payrollGroup?.trim() || "",
    payFrequency: data.payFrequency?.trim() || "",
    bankName: data.bankName?.trim() || "",
    accountTitle: data.accountTitle?.trim() || "",
    accountNumber: data.accountNumber?.trim() || "",
    iban: data.iban?.trim() || "",
    bankBranchName: data.bankBranchName?.trim() || "",
    taxNumber: data.taxNumber?.trim() || "",
    taxCategory: data.taxCategory?.trim() || "",
    isExemptEmployee: data.isExemptEmployee ?? false,
    hourlyRate: data.salaryType === "HOURLY" ? data.hourlyRate : undefined,
    overtimeHourlyRate: data.overtimeHourlyRate || undefined,
    monthlyTaxDeduction: data.monthlyTaxDeduction || undefined,
    photoUrl: data.photoUrl?.trim() || undefined,
    nicFrontDocumentUrl: data.nicFrontDocumentUrl?.trim() || "",
    nicBackDocumentUrl: data.nicBackDocumentUrl?.trim() || "",
    passportDocumentUrl: data.passportDocumentUrl?.trim() || "",
    qualificationDocumentUrl: data.qualificationDocumentUrl?.trim() || "",
    additionalCertificatesUrl: data.additionalCertificatesUrl?.trim() || "",
    resumeDocumentUrl: data.resumeDocumentUrl?.trim() || "",
    appointmentLetterUrl: data.appointmentLetterUrl?.trim() || "",
    experienceCertificateUrl: data.experienceCertificateUrl?.trim() || "",
    employerCertificateUrl: data.employerCertificateUrl?.trim() || "",
    signedContractUrl: data.signedContractUrl?.trim() || "",
    ndaDocumentUrl: data.ndaDocumentUrl?.trim() || "",
    otherDocumentsUrl: data.otherDocumentsUrl?.trim() || "",
    assetAllocations: (data.assetAllocations || []).map((item) => ({
      assetId: item.assetId?.trim() || undefined,
      name: item.name?.trim() || "",
      category: item.category?.trim() || "",
      serialNumber: item.serialNumber?.trim() || "",
      brand: item.brand?.trim() || "",
      model: item.model?.trim() || "",
      condition: item.condition?.trim() || "",
      notes: item.notes?.trim() || "",
    })),
  };
}

function normalizeEmployeeStatus(status?: string | null): EmployeeFormStatus {
  if (status === "active" || status === "inactive" || status === "on_leave") {
    return status;
  }
  return "active";
}

type EmployeeFormProps = {
  employee?: Employee;
  onSuccess?: () => void;
  onCancel?: () => void;
};

function employeeToFormValues(employee: Employee, defaultCurrency = "PKR"): FormValues {
  return {
    employeeId: employee.employeeId || "",
    firstName: employee.firstName || "",
    lastName: employee.lastName || "",
    email: employee.email || "",
    phone: employee.phone || "",
    dateOfBirth: toDateInputValue(employee.dateOfBirth),
    maritalStatus: employee.maritalStatus || "",
    nationality: employee.nationality || "",
    nationalId: employee.nationalId || "",
    country: employee.country || "",
    province: employee.province || "",
    city: employee.city || "",
    emergencyContactName: employee.emergencyContactName || "",
    emergencyContactRelationship: employee.emergencyContactRelationship || "",
    emergencyContactPhone: employee.emergencyContactPhone || "",
    hireDate: toDateInputValue(employee.hireDate),
    employmentType: employee.employmentType || "",
    probationPeriod: employee.probationPeriod || "",
    companyName: employee.companyName || "",
    branch: employee.branch || "",
    team: employee.team || "",
    designation: employee.designation || "",
    workLocation: employee.workLocation || "",
    workMode: employee.workMode || "",
    reportingManagerId: employee.reportingManagerId || "",
    departmentId: employee.departmentId ? String(employee.departmentId) : "",
    shiftId: employee.shiftId ? String(employee.shiftId) : "",
    position: employee.position || "",
    status: normalizeEmployeeStatus(employee.status),
    biometricId: employee.biometricId || "",
    basicSalary: toFormNumber(employee.basicSalary, 0),
    houseAllowance: toOptionalFormNumber(employee.houseAllowance),
    medicalAllowance: toFormNumber(employee.medicalAllowance, 0),
    transportationAllowance: toFormNumber(employee.transportationAllowance, 0),
    otherAllowances: toOptionalFormNumber(employee.otherAllowances),
    hourlyRate: toOptionalFormNumber(employee.hourlyRate),
    overtimeHourlyRate: toOptionalFormNumber(employee.overtimeHourlyRate),
    salaryType:
      employee.salaryType && String(employee.salaryType).toUpperCase() === "HOURLY"
        ? "HOURLY"
        : "MONTHLY",
    overtimeRate: toFormNumber(employee.overtimeRate, 1.5),
    overtimeEligible: employee.overtimeEligible ?? false,
    monthlyTaxDeduction: toOptionalFormNumber(employee.monthlyTaxDeduction),
    isExemptEmployee:
      employee.isExemptEmployee ??
      (employee.position?.toLowerCase().includes("manager") ? true : false),
    currency: employee.currency || defaultCurrency,
    payrollGroup: employee.payrollGroup || "",
    payFrequency: employee.payFrequency || "",
    bankName: employee.bankName || "",
    accountTitle: employee.accountTitle || "",
    accountNumber: employee.accountNumber || "",
    iban: employee.iban || "",
    bankBranchName: employee.bankBranchName || "",
    taxNumber: employee.taxNumber || "",
    taxCategory: employee.taxCategory || "",
    photoUrl: employee.photoUrl || "",
    nicFrontDocumentUrl: getNicFrontDocumentUrl(employee),
    nicBackDocumentUrl: getEmployeeDocumentUrl(employee, "NIC_BACK"),
    passportDocumentUrl: getEmployeeDocumentUrl(employee, "PASSPORT"),
    qualificationDocumentUrl: getEmployeeDocumentUrl(employee, "QUALIFICATION"),
    additionalCertificatesUrl: getEmployeeDocumentUrl(employee, "ADDITIONAL_CERTIFICATES"),
    resumeDocumentUrl: getEmployeeDocumentUrl(employee, "RESUME"),
    appointmentLetterUrl: getEmployeeDocumentUrl(employee, "APPOINTMENT_LETTER"),
    experienceCertificateUrl: getEmployeeDocumentUrl(employee, "EXPERIENCE_CERTIFICATE"),
    employerCertificateUrl: getEmployeeDocumentUrl(employee, "EMPLOYER_CERTIFICATE"),
    signedContractUrl: getEmployeeDocumentUrl(employee, "SIGNED_CONTRACT"),
    ndaDocumentUrl: getEmployeeDocumentUrl(employee, "NDA"),
    otherDocumentsUrl: getEmployeeDocumentUrl(employee, "OTHER_DOCUMENTS"),
    assetAllocations: [],
    confirmInfoCorrect: true,
    agreeToPolicies: true,
  };
}

function getInitialCreateState(): OnboardingDraft {
  const draft = loadCreateDraft();
  if (draft?.values) {
    return {
      values: { ...emptyCreateValues(), ...draft.values },
      activeStep: draft.activeStep || "basic",
      completedSteps: Array.isArray(draft.completedSteps) ? draft.completedSteps : [],
    };
  }
  return {
    values: emptyCreateValues(),
    activeStep: "basic",
    completedSteps: [],
  };
}

export function EmployeeForm({ employee, onSuccess, onCancel }: EmployeeFormProps) {
  const { toast } = useToast();
  const isEditing = !!employee;
  const [showConfirm, setShowConfirm] = useState(false);
  const [pendingData, setPendingData] = useState<FormValues | null>(null);
  const initialCreate = useRef(!employee ? getInitialCreateState() : null);
  const [activeStep, setActiveStep] = useState<OnboardingStepId>(() =>
    employee ? "basic" : normalizeStepId(initialCreate.current?.activeStep),
  );
  const [completedSteps, setCompletedSteps] = useState<OnboardingStepId[]>(() =>
    employee
      ? ONBOARDING_STEPS.map((s) => s.id)
      : (initialCreate.current?.completedSteps || []).map(normalizeStepId),
  );
  const activeStepIndex = ONBOARDING_STEPS.findIndex((s) => s.id === activeStep);
  const isLastStep = activeStepIndex === ONBOARDING_STEPS.length - 1;
  const isFirstStep = activeStepIndex <= 0;
  const skipDraftSave = useRef(false);

  const { data: departments = [] } = useQuery<Department[]>({
    queryKey: ["/api/departments"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/departments");
      if (!res.ok) return [];
      return await res.json();
    },
  });

  const { data: shifts = [] } = useQuery<Shift[]>({
    queryKey: ["/api/shifts"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/shifts");
      if (!res.ok) return [];
      return await res.json();
    },
  });

  const { data: companySettings } = useQuery<{ defaultCurrency?: string; companyName?: string }>({
    queryKey: ["/api/settings/company"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/settings/company");
      if (!res.ok) return { defaultCurrency: "PKR" };
      return await res.json();
    },
  });

  const { data: allEmployees = [] } = useQuery<Employee[]>({
    queryKey: ["/api/employees"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/employees");
      if (!res.ok) return [];
      return await res.json();
    },
  });

  const { data: existingAssignments = [] } = useQuery<
    Array<{
      assetId: string;
      condition?: string | null;
      notes?: string | null;
      asset: {
        name: string;
        category: string;
        serialNumber?: string | null;
        brand?: string | null;
        model?: string | null;
      };
    }>
  >({
    queryKey: ["/api/assets/employee", employee?.id],
    enabled: Boolean(employee?.id),
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/assets/employee/${employee!.id}`);
      if (!res.ok) return [];
      return await res.json();
    },
  });

  const managers = useMemo(
    () =>
      allEmployees.filter(
        (e) =>
          e.status === "active" &&
          (!employee || String(e.id) !== String(employee.id)),
      ),
    [allEmployees, employee],
  );

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema) as Resolver<FormValues>,
    mode: "onTouched",
    reValidateMode: "onChange",
    defaultValues: employee
      ? employeeToFormValues(employee, companySettings?.defaultCurrency || "PKR")
      : {
          ...initialCreate.current!.values,
          companyName:
            initialCreate.current!.values.companyName ||
            companySettings?.companyName ||
            "",
        },
  });

  const salaryType = form.watch("salaryType");
  const isHourly = salaryType === "HOURLY";
  const position = form.watch("position");
  const watchedValues = form.watch();
  
  useEffect(() => {
    if (position && position.toLowerCase().includes("manager")) {
      form.setValue("isExemptEmployee", true);
    }
  }, [position, form]);

  useEffect(() => {
    if (employee || form.getValues("companyName")) return;
    if (companySettings?.companyName) {
      form.setValue("companyName", companySettings.companyName);
    }
  }, [companySettings?.companyName, employee, form]);

  useEffect(() => {
    if (!employee) return;
    setActiveStep("basic");
    setCompletedSteps(ONBOARDING_STEPS.map((s) => s.id));
      form.reset(employeeToFormValues(employee, companySettings?.defaultCurrency || "PKR"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employee?.id]);

  useEffect(() => {
    if (!employee?.id) return;
    const mapped: AssetAllocationFormItem[] = existingAssignments.map((assignment) => ({
      assetId: assignment.assetId,
      name: assignment.asset.name,
      category: assignment.asset.category,
      serialNumber: assignment.asset.serialNumber || "",
      brand: assignment.asset.brand || "",
      model: assignment.asset.model || "",
      condition: assignment.condition || "Good",
      notes: assignment.notes || "",
    }));
    form.setValue("assetAllocations", mapped);
  }, [employee?.id, existingAssignments, form]);

  useEffect(() => {
    if (isEditing || skipDraftSave.current) return;
    const timer = window.setTimeout(() => {
      saveCreateDraft({
        values: form.getValues(),
        activeStep,
        completedSteps,
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [watchedValues, activeStep, completedSteps, isEditing, form]);

  useEffect(() => {
    return () => {
      if (!isEditing && !skipDraftSave.current) {
        saveCreateDraft({
          values: form.getValues(),
          activeStep,
          completedSteps,
        });
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function mutationFn(data: FormValues) {
    const payload = toApiPayload(data);
    if (isEditing) {
      const res = await apiRequest("PATCH", `/api/employees/${employee.id}`, payload);
      return await res.json();
    }
    const res = await apiRequest("POST", "/api/employees", payload);
    return await res.json();
  }

  const mutation = useMutation({
    mutationFn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      queryClient.invalidateQueries({ queryKey: ["/api/stats"] });
      queryClient.invalidateQueries({ queryKey: ["/api/assets"] });
      if (!isEditing) {
        skipDraftSave.current = true;
        clearCreateDraft();
      }
      toast({
        title: "Success",
        description: `Employee ${isEditing ? "updated" : "created"} successfully`,
      });
      onSuccess?.();
    },
    onError: (error: Error) => {
      console.error("Employee mutation error:", error);
      const message = error.message || `Failed to ${isEditing ? "update" : "create"} employee`;
      const isValidation =
        message.includes("required") ||
        message.includes("valid") ||
        message.includes("select") ||
        message.includes("already exists");
      toast({
        title: isValidation ? "Please check the form" : "Could not save employee",
        description: message,
        variant: "destructive",
      });
    },
  });

  const photoMutation = useMutation({
    mutationFn: async (photoUrl: string) => {
      if (!employee) return null;
      const res = await apiRequest("PATCH", `/api/employees/${employee.id}`, { photoUrl });
      if (!res.ok) {
        const errorText = await res.text();
        throw new Error(errorText || "Failed to update employee photo");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
    },
    onError: (error: any) => {
      toast({
        title: "Failed to save profile image",
        description: error.message || "Failed to update employee photo",
        variant: "destructive",
      });
    },
  });

  const handleClear = () => {
    if (isEditing && employee) {
      form.reset(employeeToFormValues(employee, companySettings?.defaultCurrency || "PKR"));
      setActiveStep("basic");
      setCompletedSteps(ONBOARDING_STEPS.map((s) => s.id));
      return;
    }

    clearCreateDraft();
    form.reset({
      ...emptyCreateValues(),
      companyName: companySettings?.companyName || "",
    });
    setActiveStep("basic");
    setCompletedSteps([]);
  };

  const markStepCompleted = (step: OnboardingStepId) => {
    setCompletedSteps((prev) => (prev.includes(step) ? prev : [...prev, step]));
  };

  const handleNext = async () => {
    const fields = STEP_FIELDS[activeStep] as (keyof FormValues)[];
    const valid = await form.trigger(fields as never);
    if (!valid) {
      toast({
        title: "Please fill all the required fields.",
        description: "Some required fields are missing before continuing.",
        variant: "destructive",
      });
      return;
    }

    markStepCompleted(activeStep);
    const next = ONBOARDING_STEPS[activeStepIndex + 1];
    if (next) {
      setActiveStep(next.id);
    }
  };

  const handleBack = () => {
    const prev = ONBOARDING_STEPS[activeStepIndex - 1];
    if (prev) {
      setActiveStep(prev.id);
    }
  };

  const handleStepSelect = async (step: OnboardingStepId) => {
    const targetIndex = ONBOARDING_STEPS.findIndex((s) => s.id === step);
    if (targetIndex <= activeStepIndex || completedSteps.includes(step)) {
      setActiveStep(step);
      return;
    }

    const fields = STEP_FIELDS[activeStep] as (keyof FormValues)[];
    const valid = await form.trigger(fields as never);
    if (!valid) {
      toast({
        title: "Complete this step first",
        description: "Fix the highlighted fields before moving ahead.",
        variant: "destructive",
      });
      return;
    }
    markStepCompleted(activeStep);
    setActiveStep(step);
  };

  const onSubmit = (data: FormValues) => {
    if (!data.confirmInfoCorrect || !data.agreeToPolicies) {
      if (!data.confirmInfoCorrect) {
        form.setError("confirmInfoCorrect", {
          message: "Please confirm the information is correct",
        });
      }
      if (!data.agreeToPolicies) {
        form.setError("agreeToPolicies", {
          message: "Please agree to company policies",
        });
      }
      setActiveStep("review");
      toast({
        title: "Confirmations required",
        description: "Please check both confirmation boxes before submitting.",
        variant: "destructive",
      });
      return;
    }
    setPendingData(data);
    setShowConfirm(true);
  };

  const onInvalid = () => {
    const errors = form.formState.errors;
    const errorKeys = Object.keys(errors);
    for (const step of ONBOARDING_STEPS) {
      if (STEP_FIELDS[step.id].some((field) => errorKeys.includes(field))) {
        setActiveStep(step.id);
        break;
      }
    }
    toast({
      title: "Please fix the highlighted fields",
      description: "Some required fields are missing or invalid. Check the form and try again.",
      variant: "destructive",
    });
  };

  const watchedFirstName = form.watch("firstName");
  const watchedLastName = form.watch("lastName");
  const initials = useMemo(() => {
    const first = watchedFirstName?.[0] ?? "";
    const last = watchedLastName?.[0] ?? "";
    const combined = `${first}${last}`.trim();
    return combined || "EE";
  }, [watchedFirstName, watchedLastName]);

  const handleConfirm = () => {
    if (pendingData) {
      mutation.mutate(pendingData);
    }
  };

  return (
    <Form {...form}>
      <form
        autoComplete="off"
        onSubmit={(e) => {
          if (!isLastStep) {
            e.preventDefault();
            void handleNext();
            return;
          }
          void form.handleSubmit(onSubmit, onInvalid)(e);
        }}
        className="relative flex w-full flex-col px-8 pt-2"
      >
        <FormField
          control={form.control}
          name="photoUrl"
          render={({ field }) => (
            <FormItem className="mb-6 w-full space-y-0">
              <FormControl>
                <EmployeePhotoUploader
                  value={field.value}
                  fallbackLabel={initials}
                  onChange={(val) => {
                    field.onChange(val);
                    if (isEditing) {
                      photoMutation.mutate(val);
                    }
                  }}
                />
              </FormControl>
            </FormItem>
          )}
        />

        <div className="mb-6 h-px w-full bg-[rgba(38,52,83,0.5)]" />

        <EmployeeOnboardingSteps
          control={form.control}
          departments={departments}
          shifts={shifts}
          managers={managers}
          isHourly={isHourly}
          activeStep={activeStep}
          completedSteps={completedSteps}
          onStepSelect={handleStepSelect}
          values={watchedValues}
          onAssetAllocationsChange={(next) => form.setValue("assetAllocations", next, { shouldDirty: true })}
        />

        <div className="sticky bottom-0 z-20 -mx-8 mt-8 flex justify-center border-t border-[rgba(38,52,83,0.35)] bg-[rgba(5,8,20,0.95)] px-8 py-4 backdrop-blur-sm">
          <div className="flex w-full max-w-[720px] items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              {!isFirstStep && (
                <button
                  type="button"
                  onClick={handleBack}
                  data-testid="button-wizard-back"
                  className="relative h-[46px] px-4 bg-[rgba(14,22,42,0.8)] border-0 rounded-[14px] text-xs text-[#c3c8d9] hover:opacity-80 transition-opacity overflow-hidden shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] flex items-center gap-2"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                >
                  <ArrowLeft className="relative z-10 h-4 w-4" />
                  <span className="relative z-10">Previous</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleClear}
                data-testid="button-wizard-clear"
                className="relative h-[46px] w-[100px] bg-[rgba(14,22,42,0.8)] border-0 rounded-[14px] text-xs text-[#ff3e7a] hover:opacity-80 transition-opacity overflow-hidden shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] disabled:opacity-50 disabled:cursor-not-allowed"
                style={{ fontFamily: "'Aeonik', sans-serif" }}
              >
                <span className="relative z-10">Clear</span>
              </button>
            </div>

            <div className="flex items-center gap-3">
              {isLastStep ? (
                <PurpleLiquidButton
                  type="submit"
                  disabled={mutation.isPending}
                  data-testid="button-save-employee"
                  icon={Plus}
                  iconSize={20}
                  width={180}
                  height={46}
                  borderRadius={14}
                  className="text-xs disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {mutation.isPending
                    ? "Saving..."
                    : isEditing
                      ? "Update Employee"
                      : "Submit Employee"}
                </PurpleLiquidButton>
              ) : (
                <PurpleLiquidButton
                  type="button"
                  onClick={handleNext}
                  data-testid="button-wizard-next"
                  aria-label="Next"
                  icon={ArrowRight}
                  iconSize={20}
                  width={46}
                  height={46}
                  borderRadius={14}
                />
              )}
            </div>
          </div>
        </div>
      </form>
      <ConfirmDialog
        open={showConfirm}
        onOpenChange={setShowConfirm}
        onConfirm={handleConfirm}
        title={isEditing ? "Update Employee" : "Finish Employee Onboarding"}
        description={
          isEditing
            ? `Are you sure you want to update ${pendingData?.firstName} ${pendingData?.lastName}'s information?`
            : `Complete onboarding and create the employee record for ${pendingData?.firstName} ${pendingData?.lastName}?`
        }
        confirmText={isEditing ? "Update" : "Finish"}
      />
    </Form>
  );
}
