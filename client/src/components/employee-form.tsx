import { useState, useEffect, useMemo, type ComponentProps } from "react";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import {
  Form,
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
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { type Employee, type Department, type Shift } from "@shared/schema";
import { z } from "zod";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmployeePhotoUploader } from "@/components/employee-photo-uploader";
import {
  isValidPhoneNumber,
  PHONE_INPUT_MAX_LENGTH,
  PHONE_VALIDATION_MESSAGE,
} from "@/lib/phone";
import { cn } from "@/lib/utils";

const FORM_ROW_HEIGHT = 102;
const FORM_START_TOP = 193;

function formRowTop(index: number) {
  return FORM_START_TOP + index * FORM_ROW_HEIGHT;
}

const DIVIDER_AFTER_PERSONAL_TOP = formRowTop(6);
const PAYROLL_HEADING_TOP = DIVIDER_AFTER_PERSONAL_TOP + 21;
const PAYROLL_ROW_1_TOP = PAYROLL_HEADING_TOP + 52;
const PAYROLL_ROW_2_TOP = PAYROLL_ROW_1_TOP + FORM_ROW_HEIGHT;
const PAYROLL_ROW_3_TOP = PAYROLL_ROW_2_TOP + FORM_ROW_HEIGHT;

const EMPLOYEE_FORM_LABEL_CLASS =
  "mb-1 block shrink-0 text-xs leading-5 text-[#f9faff]";

function EmployeeFormField({
  className,
  children,
  ...props
}: ComponentProps<typeof FormItem>) {
  return (
    <FormItem
      className={cn(
        "absolute flex h-[96px] flex-col space-y-0 overflow-hidden",
        className,
      )}
      {...props}
    >
      {children}
    </FormItem>
  );
}

function EmployeeFieldError({ className }: { className?: string }) {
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

/** Aligned with staffsynth PG backend createEmployeeSchema */
const formSchema = z
  .object({
    employeeId: z
      .string()
      .trim()
      .min(1, "Employee ID is required")
      .max(50, "Employee ID must be 50 characters or less"),
    firstName: z
      .string()
      .trim()
      .min(1, "First name is required")
      .max(100, "First name is too long"),
    lastName: z
      .string()
      .trim()
      .min(1, "Last name is required")
      .max(100, "Last name is too long"),
    email: z
      .string()
      .trim()
      .min(1, "Email is required")
      .email("Please enter a valid email address"),
    phone: z
      .string()
      .trim()
      .optional()
      .refine(isValidPhoneNumber, PHONE_VALIDATION_MESSAGE),
    departmentId: z
      .string({ required_error: "Please select a department" })
      .uuid("Please select a valid department"),
    shiftId: z
      .string({ required_error: "Please select a shift" })
      .uuid("Please select a valid shift"),
    position: z.string().trim().optional(),
    status: z.enum(["active", "inactive", "on_leave"], {
      required_error: "Please select a status",
    }),
    biometricId: z.string().trim().optional(),
    basicSalary: z.coerce.number().min(0, "Basic salary cannot be negative").default(0),
    medicalAllowance: z.coerce.number().min(0, "Medical allowance cannot be negative").default(0),
    transportationAllowance: z.coerce
      .number()
      .min(0, "Transportation allowance cannot be negative")
      .default(0),
    hourlyRate: z.coerce.number().min(0).optional(),
    overtimeHourlyRate: z.coerce.number().min(0).optional(),
    overtimeRate: z.coerce.number().min(1, "Overtime multiplier must be at least 1").default(1.5),
    overtimeEligible: z.boolean().default(false),
    monthlyTaxDeduction: z.coerce.number().min(0).optional(),
    isExemptEmployee: z.boolean().default(false),
    currency: z.string().default("PKR"),
    photoUrl: z.string().default(""),
    salaryType: z.enum(["MONTHLY", "HOURLY"]).default("MONTHLY"),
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

/** Prisma Decimal / API string salaries → form numbers */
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

function toApiPayload(data: FormValues) {
  return {
    employeeId: data.employeeId.trim(),
    firstName: data.firstName.trim(),
    lastName: data.lastName.trim(),
    email: data.email.trim(),
    phone: data.phone?.trim() || "",
    departmentId: data.departmentId,
    shiftId: data.shiftId,
    position: data.position?.trim() || "",
    status: data.status === "on_leave" ? "inactive" : data.status,
    biometricId: data.biometricId?.trim() || undefined,
    salaryType: data.salaryType || "MONTHLY",
    basicSalary: data.basicSalary || 0,
    medicalAllowance: data.medicalAllowance || 0,
    transportationAllowance: data.transportationAllowance || 0,
    overtimeRate: data.overtimeRate || 1.5,
    overtimeEligible: data.overtimeEligible ?? false,
    currency: data.currency || "PKR",
    isExemptEmployee: data.isExemptEmployee ?? false,
    hourlyRate: data.salaryType === "HOURLY" ? data.hourlyRate : undefined,
    overtimeHourlyRate: data.overtimeHourlyRate || undefined,
    monthlyTaxDeduction: data.monthlyTaxDeduction || undefined,
    photoUrl: data.photoUrl?.trim() || undefined,
  };
}

type FormValues = z.infer<typeof formSchema>;
type EmployeeFormStatus = FormValues["status"];

function normalizeEmployeeStatus(status?: string | null): EmployeeFormStatus {
  if (status === "active" || status === "inactive" || status === "on_leave") {
    return status;
  }
  return "active";
}

type EmployeeFormProps = {
  employee?: Employee;
  onSuccess?: () => void;
};

function employeeToFormValues(
  employee: Employee | undefined,
  defaultCurrency = "PKR",
): FormValues {
  return {
    employeeId: employee?.employeeId || "",
    firstName: employee?.firstName || "",
    lastName: employee?.lastName || "",
    email: employee?.email || "",
    phone: employee?.phone || "",
    departmentId: employee?.departmentId ? String(employee.departmentId) : undefined,
    shiftId: employee?.shiftId ? String(employee.shiftId) : undefined,
    position: employee?.position || "",
    status: normalizeEmployeeStatus(employee?.status),
    biometricId: employee?.biometricId || "",
    basicSalary: toFormNumber(employee?.basicSalary, 0),
    medicalAllowance: toFormNumber(employee?.medicalAllowance, 0),
    transportationAllowance: toFormNumber(employee?.transportationAllowance, 0),
    hourlyRate: toOptionalFormNumber(employee?.hourlyRate),
    overtimeHourlyRate: toOptionalFormNumber(employee?.overtimeHourlyRate),
    salaryType:
      employee?.salaryType && String(employee.salaryType).toUpperCase() === "HOURLY"
        ? "HOURLY"
        : "MONTHLY",
    overtimeRate: toFormNumber(employee?.overtimeRate, 1.5),
    overtimeEligible: employee?.overtimeEligible ?? false,
    monthlyTaxDeduction: toOptionalFormNumber(employee?.monthlyTaxDeduction),
    isExemptEmployee:
      employee?.isExemptEmployee ??
      (employee?.position?.toLowerCase().includes("manager") ? true : false),
    currency: employee?.currency || defaultCurrency,
    photoUrl: employee?.photoUrl || "",
  };
}

export function EmployeeForm({ employee, onSuccess }: EmployeeFormProps) {
  const { toast } = useToast();
  const isEditing = !!employee;
  const [showConfirm, setShowConfirm] = useState(false);
  const [pendingData, setPendingData] = useState<FormValues | null>(null);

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

  // Fetch company settings to get default currency
  const { data: companySettings } = useQuery<{ defaultCurrency?: string }>({
    queryKey: ["/api/settings/company"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/settings/company");
      if (!res.ok) return { defaultCurrency: "PKR" };
      return await res.json();
    },
  });

  // Get currency symbol helper
  const getCurrencySymbol = (currencyCode: string): string => {
    const currencyMap: Record<string, string> = {
      PKR: "₨",
      USD: "$",
      EUR: "€",
      GBP: "£",
      AED: "د.إ",
      SAR: "﷼",
      INR: "₹",
    };
    return currencyMap[currencyCode] || currencyCode;
  };

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema) as Resolver<FormValues>,
    mode: "onTouched",
    reValidateMode: "onChange",
    defaultValues: employeeToFormValues(employee, companySettings?.defaultCurrency || "PKR"),
  });

  // Get current currency (from form or default from settings) - must be after form initialization
  const currentCurrency = form.watch("currency") || companySettings?.defaultCurrency || "PKR";
  const currencySymbol = getCurrencySymbol(currentCurrency);

  const salaryType = form.watch("salaryType");
  const isHourly = salaryType === "HOURLY";
  const position = form.watch("position");
  
  // Auto-set isExemptEmployee to true if position contains "manager" (case insensitive)
  useEffect(() => {
    if (position && position.toLowerCase().includes("manager")) {
      form.setValue("isExemptEmployee", true);
    }
  }, [position, form]);

  const overtimeEligibleTop =
    PAYROLL_ROW_2_TOP + FORM_ROW_HEIGHT + (isHourly ? FORM_ROW_HEIGHT * 2 : 0);
  const taxTop = overtimeEligibleTop + 75;
  const exemptTop = taxTop + 130; // Tax field has description text (~30px extra), so needs 130px not 93px
  const dividerTop = exemptTop + 75; // Exempt checkbox+text area is ~75px tall (no input box)

  // Reset form when employee changes (for editing) or when company settings load
  useEffect(() => {
    if (employee) {
      form.reset(employeeToFormValues(employee, companySettings?.defaultCurrency || "PKR"));
    } else if (companySettings?.defaultCurrency && !form.getValues("currency")) {
      // Set default currency for new employees when settings load
      form.setValue("currency", companySettings.defaultCurrency);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employee?.id, companySettings?.defaultCurrency]); // Only reset when employee ID or default currency changes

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

  const onSubmit = (data: FormValues) => {
    setPendingData(data);
    setShowConfirm(true);
  };

  const onInvalid = () => {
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
      <form onSubmit={form.handleSubmit(onSubmit, onInvalid)} className="relative w-full pb-[160px]" style={{ minHeight: `${dividerTop + 200}px` }}>
        {/* Profile Photo Section - top: 92px */}
        <FormField
          control={form.control}
          name="photoUrl"
          render={({ field }) => (
            <FormItem className="absolute left-[32px] top-[92px] flex items-center justify-between w-[656px]">
              <div className="flex items-center gap-2.5">
                <div className="relative w-[60px] h-[60px] rounded-full bg-[rgba(255,255,255,0.3)] border-0 flex items-center justify-center overflow-hidden flex-shrink-0 shadow-[inset_0_0_10px_rgba(255,255,255,0.1)]" style={{ transform: 'translateZ(0)', backfaceVisibility: 'hidden', WebkitFontSmoothing: 'antialiased', MozOsxFontSmoothing: 'grayscale' }}>
                  {/* Liquid-button border effect - using SVG for smooth circular border */}
                  <svg 
                    className="absolute inset-0 w-full h-full z-0 pointer-events-none"
                    style={{ transform: 'translateZ(0)', backfaceVisibility: 'hidden' }}
                  >
                    <defs>
                      <linearGradient id="circleBorderGradient" x1="0%" y1="0%" x2="100%" y2="100%" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stopColor="rgba(255,255,255,0.4)" />
                        <stop offset="25%" stopColor="rgba(255,255,255,0.15)" />
                        <stop offset="50%" stopColor="rgba(255,255,255,0.05)" />
                        <stop offset="75%" stopColor="rgba(255,255,255,0.15)" />
                        <stop offset="100%" stopColor="rgba(255,255,255,0.4)" />
                      </linearGradient>
                    </defs>
                    <circle
                      cx="30"
                      cy="30"
                      r="29"
                      fill="none"
                      stroke="url(#circleBorderGradient)"
                      strokeWidth="1.5"
                      style={{ transform: 'rotate(-45deg)', transformOrigin: '30px 30px' }}
                    />
                  </svg>
                  {field.value ? (
                    <img 
                      src={field.value.startsWith("data:") || field.value.startsWith("http") 
                        ? field.value 
                        : field.value.startsWith("/") 
                          ? field.value 
                          : `/uploads/${field.value}`} 
                      alt="Profile" 
                      className="w-full h-full object-cover rounded-full relative z-10"
                    />
                  ) : (
                    <div className="w-6 h-6 text-[#c3c8d9] relative z-10">
                      <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                        <path d="M12 12C14.21 12 16 10.21 16 8C16 5.79 14.21 4 12 4C9.79 4 8 5.79 8 8C8 10.21 9.79 12 12 12ZM12 14C9.33 14 4 15.34 4 18V20H20V18C20 15.34 14.67 14 12 14Z" fill="currentColor"/>
                      </svg>
                    </div>
                  )}
                </div>
                <div className="text-[10px] text-[#c3c8d9] leading-[18px] tracking-[0.5px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  <p className="mb-0">• JPG, PNG, or WEBP up to 5MB</p>
                  <p>• Crop to a square before saving</p>
                </div>
              </div>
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
            </FormItem>
          )}
        />

        {/* Divider - top: 172px */}
        <div className="absolute flex h-px items-center justify-center left-1/2 top-[172px] -translate-x-1/2 w-[656px]">
          <div className="bg-[rgba(38,52,83,0.5)] h-px w-full" />
        </div>

        {/* Employee ID - top: 193px, left: 32px */}
          <FormField
            control={form.control}
            name="employeeId"
            render={({ field }) => (
            <EmployeeFormField className="left-[32px] w-[318px]" style={{ top: formRowTop(0) }}>
              <FormLabel className={EMPLOYEE_FORM_LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Employee ID <span className="text-[#ff3e7a]">*</span>
              </FormLabel>
                <FormControl>
                <Input
                  placeholder="EMP0001"
                  {...field}
                  data-testid="input-employee-id"
                  className="h-[50px] bg-[rgba(14,22,42,0.6)] border-0 rounded-[10px] text-sm text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)] focus-visible:ring-0 focus-visible:ring-offset-0 px-[15px]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                />
                </FormControl>
              <EmployeeFieldError />
              </EmployeeFormField>
            )}
          />

        {/* Status - top: 193px, left: 267px */}
          <FormField
            control={form.control}
            name="status"
            render={({ field }) => (
            <EmployeeFormField className="left-[370px] w-[318px]" style={{ top: formRowTop(0) }}>
              <FormLabel className={EMPLOYEE_FORM_LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Status
              </FormLabel>
              <Select onValueChange={field.onChange} value={field.value}>
                  <FormControl>
                  <SelectTrigger 
                    data-testid="select-status"
                    className="h-[50px] bg-[rgba(14,22,42,0.6)] border-0 rounded-[10px] text-sm text-[#f9faff] focus:ring-0 focus:ring-offset-0 px-[15px]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                      <SelectValue placeholder="Select status" />
                    </SelectTrigger>
                  </FormControl>
                <SelectContent className="bg-[rgba(14,22,42,0.95)] border-[rgba(38,52,83,0.5)]">
                  <SelectItem value="active" className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Active</SelectItem>
                  <SelectItem value="inactive" className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Inactive</SelectItem>
                  <SelectItem value="on_leave" className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>On Leave</SelectItem>
                  </SelectContent>
                </Select>
                <EmployeeFieldError />
              </EmployeeFormField>
            )}
          />

        {/* First Name - top: 286px, left: 32px */}
          <FormField
            control={form.control}
            name="firstName"
            render={({ field }) => (
            <EmployeeFormField className="left-[32px] w-[318px]" style={{ top: formRowTop(1) }}>
              <FormLabel className={EMPLOYEE_FORM_LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                First Name <span className="text-[#ff3e7a]">*</span>
              </FormLabel>
                <FormControl>
                <Input
                  placeholder="John"
                  {...field}
                  data-testid="input-first-name"
                  className="h-[50px] bg-[rgba(14,22,42,0.6)] border-0 rounded-[10px] text-sm text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)] focus-visible:ring-0 focus-visible:ring-offset-0 px-[15px]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                />
                </FormControl>
              <EmployeeFieldError />
              </EmployeeFormField>
            )}
          />

        {/* Last Name - top: 286px, left: 267px */}
          <FormField
            control={form.control}
            name="lastName"
            render={({ field }) => (
            <EmployeeFormField className="left-[370px] w-[318px]" style={{ top: formRowTop(1) }}>
              <FormLabel className={EMPLOYEE_FORM_LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Last Name <span className="text-[#ff3e7a]">*</span>
              </FormLabel>
                <FormControl>
                <Input
                  placeholder="Doe"
                  {...field}
                  data-testid="input-last-name"
                  className="h-[50px] bg-[rgba(14,22,42,0.6)] border-0 rounded-[10px] text-sm text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)] focus-visible:ring-0 focus-visible:ring-offset-0 px-[15px]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                />
                </FormControl>
              <EmployeeFieldError />
              </EmployeeFormField>
            )}
          />

        {/* Email - top: 379px, left: 32px */}
          <FormField
            control={form.control}
            name="email"
            render={({ field }) => (
            <EmployeeFormField className="left-[32px] w-[318px]" style={{ top: formRowTop(2) }}>
              <FormLabel className={EMPLOYEE_FORM_LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Email <span className="text-[#ff3e7a]">*</span>
              </FormLabel>
                <FormControl>
                <Input
                  type="email"
                  placeholder="john.doe@gmail.com"
                  {...field}
                  data-testid="input-email"
                  className="h-[50px] bg-[rgba(14,22,42,0.6)] border-0 rounded-[10px] text-sm text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)] focus-visible:ring-0 focus-visible:ring-offset-0 px-[15px]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                />
                </FormControl>
              <EmployeeFieldError />
              </EmployeeFormField>
            )}
          />

        {/* Phone - top: 379px, left: 267px */}
          <FormField
            control={form.control}
            name="phone"
            render={({ field }) => (
            <EmployeeFormField className="left-[370px] w-[318px]" style={{ top: formRowTop(2) }}>
              <FormLabel className={EMPLOYEE_FORM_LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Phone (optional)
              </FormLabel>
                <FormControl>
                <Input 
                  placeholder="03001234567" 
                  {...field} 
                  value={field.value ?? ""}
                  maxLength={PHONE_INPUT_MAX_LENGTH}
                  inputMode="tel"
                  autoComplete="tel"
                  data-testid="input-phone"
                  className="h-[50px] bg-[rgba(14,22,42,0.6)] border-0 rounded-[10px] text-sm text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)] focus-visible:ring-0 focus-visible:ring-offset-0 px-[15px]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                />
                </FormControl>
              <EmployeeFieldError />
              </EmployeeFormField>
            )}
          />

        {/* Department - top: 472px, left: 32px */}
          <FormField
            control={form.control}
            name="departmentId"
            render={({ field }) => (
            <EmployeeFormField className="left-[32px] w-[318px]" style={{ top: formRowTop(3) }}>
              <FormLabel className={EMPLOYEE_FORM_LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Department <span className="text-[#ff3e7a]">*</span>
              </FormLabel>
                <Select
                  onValueChange={field.onChange}
                  value={field.value ?? ""}
                >
                  <FormControl>
                  <SelectTrigger 
                    data-testid="select-department"
                    className="h-[50px] bg-[rgba(14,22,42,0.6)] border-0 rounded-[10px] text-sm text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)] focus:ring-0 focus:ring-offset-0 px-[15px]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                      <SelectValue placeholder="Select department" />
                    </SelectTrigger>
                  </FormControl>
                <SelectContent className="bg-[rgba(14,22,42,0.95)] border-[rgba(38,52,83,0.5)]">
                    {departments
                      .filter((dept) => (dept as Department & { isActive?: boolean }).isActive !== false)
                      .map((dept) => (
                    <SelectItem key={dept.id} value={dept.id.toString()} className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        {dept.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <EmployeeFieldError />
              </EmployeeFormField>
            )}
          />

        {/* Shift - top: 472px, left: 267px */}
          <FormField
            control={form.control}
            name="shiftId"
            render={({ field }) => (
            <EmployeeFormField className="left-[370px] w-[318px]" style={{ top: formRowTop(3) }}>
              <FormLabel className={EMPLOYEE_FORM_LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Shift <span className="text-[#ff3e7a]">*</span>
              </FormLabel>
                <Select
                  onValueChange={field.onChange}
                  value={field.value ?? ""}
                >
                  <FormControl>
                  <SelectTrigger 
                    data-testid="select-shift"
                    className="h-[50px] bg-[rgba(14,22,42,0.6)] border-0 rounded-[10px] text-sm text-[#f9faff] placeholder:text-[#676d7f] focus:ring-0 focus:ring-offset-0 px-[15px]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                      <SelectValue placeholder="Select shift" />
                    </SelectTrigger>
                  </FormControl>
                <SelectContent className="bg-[rgba(14,22,42,0.95)] border-[rgba(38,52,83,0.5)]">
                    {shifts.map((shift) => (
                    <SelectItem key={shift.id} value={shift.id.toString()} className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        {shift.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <EmployeeFieldError />
              </EmployeeFormField>
            )}
          />

        {/* Position - top: 565px, left: 32px, width: 459px */}
          <FormField
            control={form.control}
            name="position"
            render={({ field }) => (
            <EmployeeFormField className="left-[32px] w-[656px]" style={{ top: formRowTop(4) }}>
              <FormLabel className={EMPLOYEE_FORM_LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Position (optional)
              </FormLabel>
                <FormControl>
                <Input 
                  placeholder="Software Engineer" 
                  {...field} 
                  value={field.value ?? ""} 
                  data-testid="input-position"
                  className="h-[50px] bg-[rgba(14,22,42,0.6)] border-0 rounded-[10px] text-sm text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)] focus-visible:ring-0 focus-visible:ring-offset-0 px-[15px]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                />
                </FormControl>
              <EmployeeFieldError />
              </EmployeeFormField>
            )}
          />

        {/* Biometric ID - top: 658px, left: 32px */}
          <FormField
            control={form.control}
            name="biometricId"
            render={({ field }) => (
            <EmployeeFormField className="left-[32px] w-[318px]" style={{ top: formRowTop(5) }}>
              <FormLabel className={EMPLOYEE_FORM_LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Biometric ID (optional)
              </FormLabel>
                <FormControl>
                <Input 
                  placeholder="Device user ID" 
                  {...field} 
                  value={field.value ?? ""} 
                  data-testid="input-biometric-id"
                  className="h-[50px] bg-[rgba(14,22,42,0.6)] border-0 rounded-[10px] text-sm text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)] focus-visible:ring-0 focus-visible:ring-offset-0 px-[15px]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                />
                </FormControl>
              <EmployeeFieldError />
              </EmployeeFormField>
            )}
          />

        {/* Divider - top: 756px */}
        <div className="absolute flex h-px items-center justify-center left-1/2 -translate-x-1/2 w-[656px]" style={{ top: DIVIDER_AFTER_PERSONAL_TOP }}>
          <div className="bg-[rgba(38,52,83,0.5)] h-px w-full" />
        </div>

        {/* Payroll Information Heading - top: 777px */}
        <h3 className="absolute left-[32px] text-xl font-medium text-[#f9faff] leading-8" style={{ top: PAYROLL_HEADING_TOP, fontFamily: "'Aeonik', sans-serif" }}>
          Payroll Information
        </h3>
          
        {/* Salary Type - top: 829px, left: 32px */}
            <FormField
              control={form.control}
              name="salaryType"
              render={({ field }) => (
            <EmployeeFormField className="left-[32px] w-[318px]" style={{ top: PAYROLL_ROW_1_TOP }}>
              <FormLabel className={EMPLOYEE_FORM_LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Salary Type
              </FormLabel>
                  <Select onValueChange={(val) => field.onChange(val.toUpperCase())} value={field.value ?? "MONTHLY"}>
                    <FormControl>
                  <SelectTrigger 
                    data-testid="select-salary-type"
                    className="h-[50px] bg-[rgba(14,22,42,0.6)] border-0 rounded-[10px] text-sm text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)] focus:ring-0 focus:ring-offset-0 px-[15px]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                        <SelectValue placeholder="Select salary type" />
                      </SelectTrigger>
                    </FormControl>
                <SelectContent className="bg-[rgba(14,22,42,0.95)] border-[rgba(38,52,83,0.5)]">
                  <SelectItem value="HOURLY" className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Hourly</SelectItem>
                  <SelectItem value="MONTHLY" className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Monthly</SelectItem>
                    </SelectContent>
                  </Select>
                  <EmployeeFieldError />
                </EmployeeFormField>
              )}
            />

        {/* Currency - top: 829px, left: 267px */}
            <FormField
              control={form.control}
              name="currency"
              render={({ field }) => (
            <EmployeeFormField className="left-[370px] w-[318px]" style={{ top: PAYROLL_ROW_1_TOP }}>
              <FormLabel className={EMPLOYEE_FORM_LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Currency
              </FormLabel>
                  <Select onValueChange={field.onChange} value={field.value ?? "PKR"}>
                    <FormControl>
                  <SelectTrigger 
                    data-testid="select-currency"
                    className="h-[50px] bg-[rgba(14,22,42,0.6)] border-0 rounded-[10px] text-sm text-[#f9faff] placeholder:text-[#676d7f] focus:ring-0 focus:ring-offset-0 px-[15px]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                        <SelectValue placeholder="Select currency" />
                      </SelectTrigger>
                    </FormControl>
                <SelectContent className="bg-[rgba(14,22,42,0.95)] border-[rgba(38,52,83,0.5)]">
                  <SelectItem value="PKR" className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>PKR - Pakistani Rupee</SelectItem>
                  <SelectItem value="USD" className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>USD - US Dollar</SelectItem>
                  <SelectItem value="AED" className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>AED - UAE Dirham</SelectItem>
                  <SelectItem value="EUR" className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>EUR - Euro</SelectItem>
                    </SelectContent>
                  </Select>
                  <EmployeeFieldError />
                </EmployeeFormField>
              )}
            />

        {/* Basic Salary - top: 922px, left: 32px, width: 150px */}
            <FormField
              control={form.control}
              name="basicSalary"
              render={({ field }) => (
            <EmployeeFormField className="left-[32px] w-[205px]" style={{ top: PAYROLL_ROW_2_TOP }}>
              <FormLabel className={cn(EMPLOYEE_FORM_LABEL_CLASS, "min-h-[32px]")} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Basic Salary
              </FormLabel>
                  <FormControl>
                    <Input 
                      type="number" 
                      step="0.01" 
                      placeholder="5000.00" 
                      value={field.value || ""}
                      onChange={(e) => field.onChange(e.target.value === "" ? undefined : parseFloat(e.target.value))}
                      name={field.name}
                      onBlur={field.onBlur}
                      ref={field.ref}
                      data-testid="input-basic-salary" 
                  className="h-[50px] bg-[rgba(14,22,42,0.6)] border-0 rounded-[10px] text-sm text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)] focus-visible:ring-0 focus-visible:ring-offset-0 px-[15px] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                    />
                  </FormControl>
              <EmployeeFieldError />
                </EmployeeFormField>
              )}
            />

        {/* Medical Allowance - top: 922px, left: 187px, width: 150px */}
            <FormField
              control={form.control}
              name="medicalAllowance"
              render={({ field }) => (
            <EmployeeFormField className="left-[251px] w-[205px]" style={{ top: PAYROLL_ROW_2_TOP }}>
              <FormLabel className={cn(EMPLOYEE_FORM_LABEL_CLASS, "min-h-[32px]")} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Medical Allowance
              </FormLabel>
                  <FormControl>
                    <Input 
                      type="number" 
                      step="0.01" 
                      placeholder="500.00" 
                      value={field.value || ""}
                      onChange={(e) => field.onChange(e.target.value === "" ? undefined : parseFloat(e.target.value))}
                      name={field.name}
                      onBlur={field.onBlur}
                      ref={field.ref}
                      data-testid="input-medical-allowance" 
                  className="h-[50px] bg-[rgba(14,22,42,0.6)] border-0 rounded-[10px] text-sm text-[#f9faff] placeholder:text-[#676d7f] focus-visible:ring-0 focus-visible:ring-offset-0 px-[15px] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                    />
                  </FormControl>
              <EmployeeFieldError />
                </EmployeeFormField>
              )}
            />

        {/* Transportation Allowance - top: 922px, left: 342px, width: 150px */}
            <FormField
              control={form.control}
              name="transportationAllowance"
              render={({ field }) => (
            <EmployeeFormField className="left-[470px] w-[205px]" style={{ top: PAYROLL_ROW_2_TOP }}>
              <FormLabel className={cn(EMPLOYEE_FORM_LABEL_CLASS, "min-h-[32px]")} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Transportation Allowance
              </FormLabel>
                  <FormControl>
                    <Input 
                      type="number" 
                      step="0.01" 
                  placeholder="200.00" 
                      value={field.value || ""}
                      onChange={(e) => field.onChange(e.target.value === "" ? undefined : parseFloat(e.target.value))}
                      name={field.name}
                      onBlur={field.onBlur}
                      ref={field.ref}
                      data-testid="input-transportation-allowance" 
                  className="h-[50px] bg-[rgba(14,22,42,0.6)] border-0 rounded-[10px] text-sm text-[#f9faff] placeholder:text-[#676d7f] focus-visible:ring-0 focus-visible:ring-offset-0 px-[15px] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                    />
                  </FormControl>
              <EmployeeFieldError />
                </EmployeeFormField>
              )}
            />

          {/* Hourly Rate Fields - only for hourly employees */}
          {isHourly && (
          <>
              <FormField
                control={form.control}
                name="hourlyRate"
                render={({ field }) => (
                <EmployeeFormField className="left-[32px] w-[318px]" style={{ top: PAYROLL_ROW_3_TOP }}>
                  <FormLabel className={EMPLOYEE_FORM_LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Hourly Rate
                  </FormLabel>
                    <FormControl>
                      <Input 
                        type="number" 
                        step="0.01" 
                        placeholder="25.00" 
                        value={field.value || ""}
                        onChange={(e) => field.onChange(e.target.value === "" ? undefined : parseFloat(e.target.value))}
                        name={field.name}
                        onBlur={field.onBlur}
                        ref={field.ref}
                        data-testid="input-hourly-rate" 
                      className="h-[50px] bg-[rgba(14,22,42,0.6)] border-0 rounded-[10px] text-sm text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)] focus-visible:ring-0 focus-visible:ring-offset-0 px-[15px]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                      />
                    </FormControl>
                    <EmployeeFieldError />
                  </EmployeeFormField>
                )}
              />
              <FormField
                control={form.control}
                name="overtimeHourlyRate"
                render={({ field }) => (
                <EmployeeFormField className="left-[370px] w-[318px]" style={{ top: PAYROLL_ROW_3_TOP + FORM_ROW_HEIGHT }}>
                  <FormLabel className={EMPLOYEE_FORM_LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Overtime Hourly Rate (Optional)
                  </FormLabel>
                    <FormControl>
                      <Input 
                        type="number" 
                        step="0.01" 
                        placeholder="37.50" 
                        value={field.value || ""}
                        onChange={(e) => field.onChange(e.target.value === "" ? undefined : parseFloat(e.target.value))}
                        name={field.name}
                        onBlur={field.onBlur}
                        ref={field.ref}
                        data-testid="input-overtime-hourly-rate" 
                      className="h-[50px] bg-[rgba(14,22,42,0.6)] border-0 rounded-[10px] text-sm text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)] focus-visible:ring-0 focus-visible:ring-offset-0 px-[15px]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                      />
                    </FormControl>
                    <EmployeeFieldError />
                  </EmployeeFormField>
                )}
              />
              <FormField
                control={form.control}
                name="overtimeRate"
                render={({ field }) => (
                <EmployeeFormField className="left-[32px] w-[318px]" style={{ top: PAYROLL_ROW_3_TOP + FORM_ROW_HEIGHT * 2 }}>
                  <FormLabel className={EMPLOYEE_FORM_LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Overtime Multiplier
                  </FormLabel>
                    <FormControl>
                      <Input 
                        type="number" 
                        step="0.1" 
                        placeholder="1.5" 
                        value={field.value || ""}
                        onChange={(e) => field.onChange(e.target.value === "" ? undefined : parseFloat(e.target.value))}
                        name={field.name}
                        onBlur={field.onBlur}
                        ref={field.ref}
                        data-testid="input-overtime-rate" 
                      className="h-[50px] bg-[rgba(14,22,42,0.6)] border-0 rounded-[10px] text-sm text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)] focus-visible:ring-0 focus-visible:ring-offset-0 px-[15px]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                      />
                    </FormControl>
                    <EmployeeFieldError />
                  </EmployeeFormField>
                )}
              />
          </>
          )}

        {/* Overtime Eligibility Checkbox - dynamic top */}
          <FormField
            control={form.control}
            name="overtimeEligible"
            render={({ field }) => (
            <FormItem className="absolute left-[32px] w-[656px] flex flex-row items-start space-x-3 space-y-0" style={{ top: `${overtimeEligibleTop}px` }}>
              <FormControl>
                <Checkbox
                  checked={field.value}
                  onCheckedChange={field.onChange}
                  data-testid="checkbox-overtime-eligible"
                  className="mt-1"
                />
              </FormControl>
              <div className="space-y-1 leading-none flex-1">
                <FormLabel className="text-xs text-[#f9faff] leading-5" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Assign Overtime
                </FormLabel>
                <p className="text-xs text-[#c3c8d9] leading-5" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Enable this only if the employee should receive overtime badges and overtime pay.
                </p>
                <EmployeeFieldError />
              </div>
            </FormItem>
            )}
          />

        {/* Monthly Tax Deduction - dynamic top, left: 32px, width: 459px */}
          <FormField
            control={form.control}
            name="monthlyTaxDeduction"
            render={({ field }) => (
            <FormItem className="absolute left-[32px] w-[656px] flex flex-col space-y-0" style={{ top: `${taxTop}px` }}>
              <FormLabel className={EMPLOYEE_FORM_LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Monthly Tax Deduction
              </FormLabel>
                <FormControl>
                  <Input 
                    type="number" 
                    step="0.01" 
                    placeholder="0.00" 
                    value={field.value || ""}
                    onChange={(e) => field.onChange(e.target.value === "" ? undefined : parseFloat(e.target.value))}
                    name={field.name}
                    onBlur={field.onBlur}
                    ref={field.ref}
                    data-testid="input-monthly-tax-deduction" 
                  className="h-[50px] bg-[rgba(14,22,42,0.6)] border-0 rounded-[10px] text-sm text-[rgba(195,200,217,0.5)] placeholder:text-[rgba(195,200,217,0.5)] focus-visible:ring-0 focus-visible:ring-offset-0 px-[15px] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                  />
                </FormControl>
                <EmployeeFieldError />
              <p className="text-xs text-[#c3c8d9] leading-5 mt-1" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Enter the monthly tax deduction amount, or leave empty to set as 0.
                </p>
              </FormItem>
            )}
          />

        {/* Exempt Employee Checkbox - dynamic top */}
          <FormField
            control={form.control}
            name="isExemptEmployee"
            render={({ field }) => (
            <FormItem className="absolute left-[32px] w-[656px] flex flex-row items-start space-x-3 space-y-0" style={{ top: `${exemptTop}px` }}>
              <FormControl>
                <Checkbox
                  checked={field.value}
                  onCheckedChange={field.onChange}
                  data-testid="checkbox-exempt-employee"
                  className="mt-1"
                />
              </FormControl>
              <div className="space-y-1 leading-none flex-1">
                <FormLabel className="text-xs text-[#f9faff] leading-5" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Exempt Employee
                </FormLabel>
                <p className="text-xs text-[#c3c8d9] leading-5" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Check if employee is exempt from overtime pay (e.g., managers). Automatically set for positions containing "manager".
                </p>
                <EmployeeFieldError />
              </div>
            </FormItem>
            )}
          />

        {/* Divider - dynamic top */}
        <div className="absolute flex h-px items-center justify-center left-1/2 -translate-x-1/2 w-[656px]" style={{ top: `${dividerTop}px` }}>
          <div className="bg-[rgba(38,52,83,0.5)] h-px w-full" />
        </div>

        {/* Action Buttons - fixed at bottom */}
        <div className="absolute left-1/2 -translate-x-1/2 bottom-[20px] flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => onSuccess?.()}
            className="relative h-[46px] w-[163px] bg-[rgba(14,22,42,0.8)] border-0 rounded-[14px] text-xs text-[#ff3e7a] hover:opacity-80 transition-opacity overflow-hidden shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] disabled:opacity-50 disabled:cursor-not-allowed"
            style={{ fontFamily: "'Aeonik', sans-serif" }}
          >
            {/* Liquid-button border effect */}
            <div
              className="absolute inset-0 rounded-[14px] z-0"
              style={{
                padding: '1px',
                background: 'linear-gradient(-45deg, rgba(255,62,122,0.4) 0%, rgba(255,62,122,0.15) 25%, rgba(255,62,122,0.05) 50%, rgba(255,62,122,0.15) 75%, rgba(255,62,122,0.4) 100%)',
                WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                WebkitMaskComposite: 'xor',
                mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                maskComposite: 'exclude',
                pointerEvents: 'none'
              }}
            />
            <span className="relative z-10">Cancel</span>
          </button>
          <PurpleLiquidButton
            type="submit"
            disabled={mutation.isPending}
            data-testid="button-save-employee"
            icon={Plus}
            iconSize={20}
            width={163}
            height={46}
            borderRadius={14}
            className="text-xs disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {mutation.isPending ? "Saving..." : isEditing ? "Update Employee" : "Add Employee"}
          </PurpleLiquidButton>
        </div>
      </form>
      <ConfirmDialog
        open={showConfirm}
        onOpenChange={setShowConfirm}
        onConfirm={handleConfirm}
        title={isEditing ? "Update Employee" : "Create Employee"}
        description={
          isEditing
            ? `Are you sure you want to update ${pendingData?.firstName} ${pendingData?.lastName}'s information?`
            : `Are you sure you want to create a new employee record for ${pendingData?.firstName} ${pendingData?.lastName}?`
        }
        confirmText={isEditing ? "Update" : "Create"}
      />
    </Form>
  );
}
