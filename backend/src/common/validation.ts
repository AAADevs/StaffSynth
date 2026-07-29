import { z } from 'zod';

const RoleEnum = z.enum(["ADMIN", "MANAGER", "USER"]);
const passwordPolicyMessage =
  "Password must be at least 8 characters and include uppercase, lowercase, number, and special character.";

const strongPasswordSchema = z
  .string()
  .min(8, passwordPolicyMessage)
  .regex(/[A-Z]/, passwordPolicyMessage)
  .regex(/[a-z]/, passwordPolicyMessage)
  .regex(/[0-9]/, passwordPolicyMessage)
  .regex(/[^A-Za-z0-9]/, passwordPolicyMessage);

export const registerSchema = z.object({
  email: z.string().email(),
  password: strongPasswordSchema,
  firstName: z.string().min(2, "First name is required"),
  lastName: z.string().min(2, "Last name is required"),
  // companyName is optional because it's not sent during an invitation
  companyName: z.string().min(2, "Company name is required").optional(),
  invitationToken: z.string().optional(),
});


export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string(),
});

export const verifySignInOtpSchema = z.object({
  email: z.string().email(),
  code: z.string().regex(/^\d{6}$/, "Verification code must be 6 digits"),
});

export const verifySignupOtpSchema = verifySignInOtpSchema;

export const forgotPasswordSchema = z.object({
  email: z.string().email(),
});

export const verifyResetOtpSchema = z.object({
  email: z.string().email(),
  code: z.string().regex(/^\d{6}$/, "Verification code must be 6 digits"),
});

export const resetPasswordSchema = z.object({
  resetToken: z.string().min(1, "Reset token is required"),
  password: strongPasswordSchema,
});

export const resendAuthOtpSchema = z.object({
  email: z.string().email(),
  purpose: z.enum(["SIGN_IN", "SIGN_UP", "PASSWORD_RESET"]),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required"),
  newPassword: strongPasswordSchema,
});

export const createDepartmentSchema = z.object({
  name: z.string().min(2),
  isActive: z.boolean().optional(),
});

export const updateDepartmentSchema = createDepartmentSchema.partial();

export const deleteDepartmentSchema = z.object({
  id: z.string().uuid("Invalid department ID format"),
});

export const createShiftSchema = z.object({
  name: z.string().min(2, "Name must be at least 2 characters"),
  
  // Adjusted regex to match HH:mm:ss based on your previous data
  startTime: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d):([0-5]\d)$/, "Invalid format (HH:mm:ss)"),
  endTime: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d):([0-5]\d)$/, "Invalid format (HH:mm:ss)"),
  
  description: z.string().optional().default(""),
  
  // Validates a required array containing only valid day names
  daysOfWeek: z.array(
    z.enum(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"])
  ).min(1, "Select at least one day"),
  
  // Coerce ensures string inputs from forms are treated as numbers
  clockInLateMargin: z.coerce.number().int().nonnegative().default(0),
  clockOutEarlyMargin: z.coerce.number().int().nonnegative().default(0),
  
  crossesMidnight: z.boolean().default(false),
});

export const deleteShiftSchema = z.object({
  id: z.string().uuid("Invalid shift ID format"),
});

export const deleteEmployeeSchema = z.object({
  id: z.string().uuid("Invalid employee ID format"),
});

export const employeeIdParamSchema = z.object({
  employeeId: z.string().uuid("Invalid employee ID format"),
});

export const createAssetSchema = z.object({
  name: z.string().trim().min(1, "Asset name is required").max(120),
  category: z.string().trim().min(1, "Category is required").max(50),
  serialNumber: z.string().trim().max(100).optional().or(z.literal("")),
  brand: z.string().trim().max(80).optional().or(z.literal("")),
  model: z.string().trim().max(80).optional().or(z.literal("")),
  notes: z.string().trim().max(500).optional().or(z.literal("")),
});

export const assetAllocationItemSchema = z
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
        message: "Asset name is required for new assets",
        path: ["name"],
      });
    }
    if (!item.category?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Category is required for new assets",
        path: ["category"],
      });
    }
  });

export const assignReportingManagerSchema = z.object({
  reportingManagerId: z
    .string()
    .uuid("Invalid reporting manager ID format")
    .nullable()
    .optional()
    .or(z.literal("")),
});


export const createEmployeeSchema = z.object({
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
    .regex(/^[\p{L}\s'-]+$/u, "First name can only contain letters"),
  lastName: z
    .string()
    .trim()
    .min(1, "Last name is required")
    .regex(/^[\p{L}\s'-]+$/u, "Last name can only contain letters"),
  email: z.string().email().optional().or(z.literal("")),
  phone: z
    .string()
    .optional()
    .default("")
    .refine(
      (val) => {
        if (!val || !val.trim()) return true;
        if (val.trim().length > 20) return false;
        if (!/^[+]?[\d\s().-]+$/.test(val.trim())) return false;
        const digits = val.replace(/\D/g, "");
        return digits.length >= 10 && digits.length <= 15;
      },
      "Phone must be 10–15 digits (e.g. 03001234567 or +923001234567)",
    ),
  position: z.string().optional().default(""),
  
  // IDs for relations
  departmentId: z.string().uuid("Invalid department selection"),
  shiftId: z.string().uuid("Invalid shift selection"),
  biometricId: z.string().optional(),
  reportingManagerId: z.string().uuid().optional().nullable().or(z.literal("")),

  // Personal / identity
  dateOfBirth: z.string().optional().nullable().or(z.literal("")),
  maritalStatus: z.string().optional().or(z.literal("")),
  nationality: z.string().optional().or(z.literal("")),
  nationalId: z.string().optional().or(z.literal("")),
  country: z.string().optional().or(z.literal("")),
  province: z.string().optional().or(z.literal("")),
  city: z.string().optional().or(z.literal("")),
  emergencyContactName: z.string().optional().or(z.literal("")),
  emergencyContactRelationship: z.string().optional().or(z.literal("")),
  emergencyContactPhone: z.string().optional().or(z.literal("")),

  // Employment
  employmentType: z.string().optional().or(z.literal("")),
  probationPeriod: z.string().optional().or(z.literal("")),
  companyName: z.string().optional().or(z.literal("")),
  branch: z.string().optional().or(z.literal("")),
  team: z.string().optional().or(z.literal("")),
  designation: z.string().optional().or(z.literal("")),
  workLocation: z.string().optional().or(z.literal("")),
  workMode: z.string().optional().or(z.literal("")),
  
  // Finance & Salary (Coerced to handle form string inputs)
  salaryType: z.enum(["MONTHLY", "HOURLY"]).default("MONTHLY"),
  basicSalary: z.coerce.number().min(0).default(0),
  medicalAllowance: z.coerce.number().min(0).default(0),
  transportationAllowance: z.coerce.number().min(0).default(0),
  houseAllowance: z.coerce.number().min(0).default(0),
  otherAllowances: z.coerce.number().min(0).default(0),
  overtimeRate: z.coerce.number().min(0).default(1.5),
  overtimeEligible: z.boolean().default(false),
  currency: z.string().default("PKR"),
  payrollGroup: z.string().optional().or(z.literal("")),
  payFrequency: z.string().optional().or(z.literal("")),
  hourlyRate: z.coerce.number().min(0).optional().nullable(),
  overtimeHourlyRate: z.coerce.number().min(0).optional().nullable(),
  monthlyTaxDeduction: z.coerce.number().min(0).optional().nullable(),

  // Bank & Tax
  bankName: z.string().optional().or(z.literal("")),
  accountTitle: z.string().optional().or(z.literal("")),
  accountNumber: z.string().optional().or(z.literal("")),
  iban: z.string().optional().or(z.literal("")),
  bankBranchName: z.string().optional().or(z.literal("")),
  taxNumber: z.string().optional().or(z.literal("")),
  taxCategory: z.string().optional().or(z.literal("")),
  
  // Status and Dates
  status: z.enum(["active", "inactive", "terminated"]).default("active"),
  hireDate: z.string().optional().nullable(), // Accepts ISO strings or null
  isExemptEmployee: z.boolean().default(false),
  photoUrl: z.string().trim().max(1000).optional().or(z.literal("")),
  nicFrontDocumentUrl: z.string().trim().max(1000).optional().or(z.literal("")),
  nicBackDocumentUrl: z.string().trim().max(1000).optional().or(z.literal("")),
  qualificationDocumentUrl: z.string().trim().max(1000).optional().or(z.literal("")),
  employerCertificateUrl: z.string().trim().max(1000).optional().or(z.literal("")),
  passportDocumentUrl: z.string().trim().max(1000).optional().or(z.literal("")),
  additionalCertificatesUrl: z.string().trim().max(1000).optional().or(z.literal("")),
  resumeDocumentUrl: z.string().trim().max(1000).optional().or(z.literal("")),
  appointmentLetterUrl: z.string().trim().max(1000).optional().or(z.literal("")),
  experienceCertificateUrl: z.string().trim().max(1000).optional().or(z.literal("")),
  signedContractUrl: z.string().trim().max(1000).optional().or(z.literal("")),
  ndaDocumentUrl: z.string().trim().max(1000).optional().or(z.literal("")),
  otherDocumentsUrl: z.string().trim().max(1000).optional().or(z.literal("")),
  assetAllocations: z.array(assetAllocationItemSchema).optional().default([]),
});

export const updateEmployeeSchema = createEmployeeSchema.partial();

export type CreateEmployeeInput = z.infer<typeof createEmployeeSchema>;

const clearanceStatusSchema = z.enum(["Pending", "Approved", "Rejected"]);

export const reasonForLeavingSchema = z.enum([
  "Resignation",
  "Termination",
  "Retirement",
  "Contract End",
  "Absconded",
  "Deceased",
  "Other",
]);

export const exitTypeSchema = z.enum(["Voluntary", "Involuntary"]);

export const settlementPaymentMethodSchema = z.enum([
  "Bank Transfer",
  "Cash",
  "Cheque",
  "Other",
]);

const moneyAmountSchema = z.preprocess(
  (value) => {
    if (value === null || value === undefined || value === "") return 0;
    return value;
  },
  z.coerce.number({ invalid_type_error: "Invalid amount" }).min(0).max(1_000_000_000),
);

export const offboardEmployeeSchema = z.object({
  reasonForLeaving: reasonForLeavingSchema,
  resignationDate: z.string().optional().nullable().or(z.literal("")),
  lastWorkingDay: z.string().min(1, "Last working day is required"),
  noticePeriod: z.string().trim().max(100).optional().nullable().or(z.literal("")),
  effectiveTerminationDate: z.string().optional().nullable().or(z.literal("")),
  exitType: z.union([exitTypeSchema, z.literal(""), z.null()]).optional(),
  rehireEligible: z.boolean().default(false),
  hrRemarks: z.string().trim().max(2000).optional().nullable().or(z.literal("")),
  reportingManagerClearance: clearanceStatusSchema.default("Pending"),
  hrClearance: clearanceStatusSchema.default("Pending"),
  itClearance: clearanceStatusSchema.default("Pending"),
  financeClearance: clearanceStatusSchema.default("Pending"),
  administrationClearance: clearanceStatusSchema.default("Pending"),
  lastSalary: moneyAmountSchema,
  pendingSalary: moneyAmountSchema,
  leaveEncashment: moneyAmountSchema,
  bonus: moneyAmountSchema,
  overtime: moneyAmountSchema,
  deductions: moneyAmountSchema,
  loanRecovery: moneyAmountSchema,
  finalSettlementAmount: moneyAmountSchema,
  paymentMethod: z.union([settlementPaymentMethodSchema, z.literal(""), z.null()]).optional(),
  settlementDate: z.string().optional().nullable().or(z.literal("")),
  /** Asset handover (AHR) lines for exit clearance */
  assetHandovers: z
    .array(
      z.object({
        assignmentId: z.string().uuid("Invalid assignment ID"),
        disposition: z.enum(["RETURNED", "LOST", "PENDING"]),
        condition: z.string().trim().max(50).optional().or(z.literal("")),
        notes: z.string().trim().max(500).optional().or(z.literal("")),
      }),
    )
    .optional()
    .default([]),
});

export type OffboardEmployeeInput = z.infer<typeof offboardEmployeeSchema>;

export const emailOffboardExportSchema = z.object({
  email: z
    .string()
    .trim()
    .email("Enter a valid email address")
    .max(255),
  includeCsv: z.boolean().default(true),
  includePdf: z.boolean().default(true),
}).refine((data) => data.includeCsv || data.includePdf, {
  message: "Select at least one attachment (CSV or PDF)",
  path: ["includeCsv"],
});

export type EmailOffboardExportInput = z.infer<typeof emailOffboardExportSchema>;

export const createDeviceSchema = z.object({
  name: z.string().min(2),
  ip: z.string(), // IP validation depends on zod version, keeping it simple
  port: z.number().int().default(4370),
  isActive: z.boolean().default(true),
});

export const updateTenantSettingSchema = z.object({
  // Company Info
  companyName: z.string().min(1, "Company name is required").optional(),
  logoUrl: z.string().nullable().optional(), 
  address: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  country: z.string().optional(),
  zipCode: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().email().optional().or(z.literal("")),
  website: z.string().url().optional().or(z.literal("")),
  taxId: z.string().optional(),

  // Preferences
  timezone: z.string().default("Asia/Karachi"),
  currency: z.string().length(3).default("PKR"),
  dashboardComparisonPeriod: z.enum(["yesterday", "lastWeek", "lastMonth"]).default("yesterday"),
  allowedStaticIps: z.array(z.string()).optional(),


  // Technical & Rules (Coerce ensures string inputs from forms become numbers)
  zktecoDevicePort: z.coerce.number().int().default(4370),
  duplicatePunchWindowMinutes: z.coerce.number().int().min(0).max(60).default(2),
  maxShiftDurationHours: z.coerce.number().min(1).max(24).default(16),
  minHoursForHalfDay: z.coerce.number().min(0).max(12).default(4),
  minHoursForPresent: z.coerce.number().min(0).max(12).default(6),

  // Shift Fallbacks
  defaultShiftStartTime: z.string().regex(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/, {
  message: "Invalid time format (HH:mm)"
}).optional(),
defaultShiftEndTime: z.string().regex(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/, {
  message: "Invalid time format (HH:mm)"
}).optional(),

  // Working Days
  workingDays: z.record(z.string(), z.boolean()).optional(),

});

export const idParamSchema = z.object({
  id: z.string().uuid("Invalid ID format")
});

const overrideReasonField = z
  .string()
  .min(5, "overrideReason (or reason) is required (min 5 chars) for audit compliance");

export const upsertAttendanceSchema = z.object({
  employeeId: z.string().uuid("Invalid employee ID"),
  workDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "workDate must be YYYY-MM-DD"),
  status: z.enum([
    "PRESENT",
    "ABSENT",
    "HALF_DAY",
    "PAID_LEAVE",
    "LATE",
    "LEAVE",
    "HOLIDAY",
  ]),
  checkIn: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "checkIn must be HH:mm")
    .nullable()
    .optional(),
  checkOut: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "checkOut must be HH:mm")
    .nullable()
    .optional(),
  overrideReason: z.string().optional(),
  reason: z.string().optional(),
});

export const bulkAttendanceUpdateSchema = z.object({
  updates: z
    .array(
      z.object({
        employeeId: z.string().uuid(),
        workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        status: z.string(),
        checkIn: z.string().nullable().optional(),
        checkOut: z.string().nullable().optional(),
        overrideReason: z.string().optional(),
        reason: z.string().optional(),
      }),
    )
    .min(1),
  overrideReason: z.string().optional(),
  reason: z.string().optional(),
});

export const manualAttendanceDeleteSchema = z
  .object({
    overrideReason: overrideReasonField.optional(),
    reason: overrideReasonField.optional(),
  })
  .refine(
    (data) => (data.overrideReason ?? data.reason ?? "").trim().length >= 5,
    {
      message:
        "overrideReason (or reason) is required (min 5 chars) for audit compliance",
      path: ["overrideReason"],
    },
  );


export const createUserSchema = z.object({
  body: z.object({
    email: z.string().email("Invalid email address"),
    password: z.string().min(8, "Password must be at least 8 characters"),
    firstName: z.string().min(2, "First name is required"),
    lastName: z.string().min(2, "Last name is required"),
    role: RoleEnum, // Restricts input to ADMIN, MANAGER, or USER
  })
});

const optionalTrimmedString = (max = 255) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .or(z.literal(""));

export const myProfileUpdateSchema = z.object({
  firstName: optionalTrimmedString(80),
  lastName: optionalTrimmedString(80),
  email: z.string().trim().email("Invalid email address").max(255).optional().or(z.literal("")),
  phone: optionalTrimmedString(30),
  photoUrl: optionalTrimmedString(1000),
});

export const myHolidayQuerySchema = z.object({
  year: z.coerce.number().int().min(1900).max(2200).optional(),
  upcoming: z.coerce.boolean().optional(),
});

export const myDirectoryQuerySchema = z.object({
  q: optionalTrimmedString(120),
  departmentId: z.string().uuid("Invalid department ID").optional(),
});

export const myAnnouncementsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const myTaskCreateSchema = z.object({
  title: z.string().trim().min(2, "Title is required").max(160),
  description: optionalTrimmedString(2000),
  priority: z.enum(["low", "normal", "high"]).optional(),
  dueDate: z.string().datetime().optional().or(z.literal("")),
});

export const myTaskUpdateSchema = z.object({
  title: optionalTrimmedString(160),
  description: optionalTrimmedString(2000),
  priority: z.enum(["low", "normal", "high"]).optional(),
  status: z.enum(["todo", "in_progress", "done"]).optional(),
  dueDate: z.string().datetime().nullable().optional().or(z.literal("")),
}).refine((value) => Object.keys(value).length > 0, {
  message: "At least one field is required",
});