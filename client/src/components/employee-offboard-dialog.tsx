import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Check, Package } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import { ConfirmDialog } from "@/components/confirm-dialog";
import {
  EmployeeOffboardExportDialog,
  type OffboardExportEmployee,
} from "@/components/employee-offboard-export-dialog";
import { ASSET_CONDITIONS } from "@/components/employee-asset-allocation-step";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import type { Employee } from "@/types";

const OFFBOARDING_STEPS = [
  {
    id: "info",
    label: "Information",
    description: "Reason for leaving and employment exit details",
  },
  {
    id: "clearances",
    label: "Clearances",
    description: "Department clearances before exit",
  },
  {
    id: "assets",
    label: "Asset Handover",
    description: "Return or write off allocated company assets (AHR)",
  },
  {
    id: "payroll",
    label: "Payroll",
    description: "Final payroll amounts and settlement",
  },
  {
    id: "review",
    label: "Review",
    description: "Confirm details before completing offboarding",
  },
] as const;

type OffboardingStepId = (typeof OFFBOARDING_STEPS)[number]["id"];
type ClearanceStatus = "Pending" | "Approved" | "Rejected";
type AssetHandoverDisposition = "RETURNED" | "LOST" | "PENDING";
type ReasonForLeaving =
  | "Resignation"
  | "Termination"
  | "Retirement"
  | "Contract End"
  | "Absconded"
  | "Deceased"
  | "Other";
type ExitType = "Voluntary" | "Involuntary" | "";
type PaymentMethod = "Bank Transfer" | "Cash" | "Cheque" | "Other" | "";

const REASONS_FOR_LEAVING: ReasonForLeaving[] = [
  "Resignation",
  "Termination",
  "Retirement",
  "Contract End",
  "Absconded",
  "Deceased",
  "Other",
];

const PAYMENT_METHODS: Exclude<PaymentMethod, "">[] = [
  "Bank Transfer",
  "Cash",
  "Cheque",
  "Other",
];

const CLEARANCE_OPTIONS: ClearanceStatus[] = ["Pending", "Approved", "Rejected"];

const HANDOVER_DISPOSITIONS: Array<{
  value: AssetHandoverDisposition;
  label: string;
}> = [
  { value: "RETURNED", label: "Returned" },
  { value: "LOST", label: "Lost / Unrecovered" },
  { value: "PENDING", label: "Pending" },
];

type AssetHandoverLine = {
  assignmentId: string;
  disposition: AssetHandoverDisposition;
  condition: string;
  notes: string;
};

type OffboardFormState = {
  reasonForLeaving: ReasonForLeaving | "";
  resignationDate: string;
  lastWorkingDay: string;
  noticePeriod: string;
  effectiveTerminationDate: string;
  exitType: ExitType;
  rehireEligible: boolean;
  hrRemarks: string;
  reportingManagerClearance: ClearanceStatus;
  hrClearance: ClearanceStatus;
  itClearance: ClearanceStatus;
  financeClearance: ClearanceStatus;
  administrationClearance: ClearanceStatus;
  lastSalary: string;
  pendingSalary: string;
  leaveEncashment: string;
  bonus: string;
  overtime: string;
  deductions: string;
  loanRecovery: string;
  finalSettlementAmount: string;
  paymentMethod: PaymentMethod;
  settlementDate: string;
  assetHandovers: AssetHandoverLine[];
  confirmInfoCorrect: boolean;
};

const EMPTY_FORM: OffboardFormState = {
  reasonForLeaving: "",
  resignationDate: "",
  lastWorkingDay: "",
  noticePeriod: "",
  effectiveTerminationDate: "",
  exitType: "",
  rehireEligible: false,
  hrRemarks: "",
  reportingManagerClearance: "Pending",
  hrClearance: "Pending",
  itClearance: "Pending",
  financeClearance: "Pending",
  administrationClearance: "Pending",
  lastSalary: "",
  pendingSalary: "",
  leaveEncashment: "",
  bonus: "",
  overtime: "",
  deductions: "",
  loanRecovery: "",
  finalSettlementAmount: "",
  paymentMethod: "",
  settlementDate: "",
  assetHandovers: [],
  confirmInfoCorrect: false,
};

type AssignedAssetRow = {
  id: string;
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
};

const LABEL_CLASS = "mb-1 block shrink-0 text-xs leading-5 text-[#f9faff]";
const INPUT_CLASS =
  "h-[50px] bg-[rgba(14,22,42,0.6)] border-0 rounded-[10px] text-sm text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)] focus-visible:ring-0 focus-visible:ring-offset-0 px-[15px]";
const SELECT_TRIGGER_CLASS =
  "h-[50px] bg-[rgba(14,22,42,0.6)] border-0 rounded-[10px] text-sm text-[#f9faff] focus:ring-0 focus:ring-offset-0 px-[15px]";
const NUMBER_INPUT_CLASS = `${INPUT_CLASS} [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none`;
const TEXTAREA_CLASS =
  "min-h-[90px] bg-[rgba(14,22,42,0.6)] border-0 rounded-[10px] text-sm text-[#f9faff] focus-visible:ring-0 focus-visible:ring-offset-0 px-[15px] py-3";
const SECONDARY_BTN =
  "relative h-[46px] px-4 bg-[rgba(14,22,42,0.8)] border-0 rounded-[14px] text-xs text-[#c3c8d9] hover:opacity-80 transition-opacity overflow-hidden shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed";

type EmployeeOffboardDialogProps = {
  employee: Employee | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h4
      className="col-span-2 mt-2 mb-0 text-sm font-medium text-[#c3c8d9]"
      style={{ fontFamily: "'Aeonik', sans-serif" }}
    >
      {children}
    </h4>
  );
}

function ReviewRow({ label, value }: { label: string; value: unknown }) {
  const display =
    value == null || value === ""
      ? "—"
      : typeof value === "boolean"
        ? value
          ? "Yes"
          : "No"
        : String(value);

  return (
    <div className="flex items-start justify-between gap-3 border-b border-[rgba(38,52,83,0.35)] py-2">
      <span className="text-xs text-[#676d7f]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
        {label}
      </span>
      <span
        className="max-w-[60%] break-words text-right text-xs text-[#f9faff]"
        style={{ fontFamily: "'Aeonik', sans-serif" }}
      >
        {display}
      </span>
    </div>
  );
}

function FieldShell({
  label,
  required,
  fullWidth,
  children,
}: {
  label: string;
  required?: boolean;
  fullWidth?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("flex flex-col space-y-0", fullWidth && "col-span-2")}>
      <label className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
        {label}
        {required ? <span className="text-[#ff3e7a]"> *</span> : null}
      </label>
      {children}
    </div>
  );
}

function ClearanceField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: ClearanceStatus;
  onChange: (value: ClearanceStatus) => void;
}) {
  return (
    <FieldShell label={label}>
      <Select value={value} onValueChange={(v) => onChange(v as ClearanceStatus)}>
        <SelectTrigger className={SELECT_TRIGGER_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.95)]">
          {CLEARANCE_OPTIONS.map((option) => (
            <SelectItem key={option} value={option} className="text-[#f9faff]">
              {option}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FieldShell>
  );
}

function MoneyField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <FieldShell label={label}>
      <Input
        type="number"
        min="0"
        step="0.01"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="0"
        className={NUMBER_INPUT_CLASS}
        style={{ fontFamily: "'Aeonik', sans-serif" }}
      />
    </FieldShell>
  );
}

function parseMoneyInput(value: string) {
  if (!value.trim()) return 0;
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
}

function formatMoneyDisplay(value: string) {
  if (!value.trim()) return "—";
  const num = Number(value);
  if (!Number.isFinite(num)) return value;
  return num.toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

export function EmployeeOffboardDialog({
  employee,
  open,
  onOpenChange,
}: EmployeeOffboardDialogProps) {
  const { toast } = useToast();
  const [activeStep, setActiveStep] = useState<OffboardingStepId>("info");
  const [completedSteps, setCompletedSteps] = useState<OffboardingStepId[]>([]);
  const [form, setForm] = useState<OffboardFormState>(EMPTY_FORM);
  const [showConfirm, setShowConfirm] = useState(false);
  const [exportEmployee, setExportEmployee] = useState<OffboardExportEmployee | null>(null);
  const [exportOpen, setExportOpen] = useState(false);

  const activeStepIndex = OFFBOARDING_STEPS.findIndex((step) => step.id === activeStep);
  const activeMeta = OFFBOARDING_STEPS[activeStepIndex];
  const isFirstStep = activeStepIndex === 0;
  const isLastStep = activeStepIndex === OFFBOARDING_STEPS.length - 1;

  const employeeName = useMemo(
    () =>
      employee ? `${employee.firstName || ""} ${employee.lastName || ""}`.trim() : "",
    [employee],
  );

  const { data: assignedAssets = [], isLoading: assetsLoading } = useQuery<AssignedAssetRow[]>({
    queryKey: ["/api/assets/employee", employee?.id],
    enabled: Boolean(open && employee?.id),
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/assets/employee/${employee!.id}`);
      if (!res.ok) return [];
      return await res.json();
    },
  });

  useEffect(() => {
    if (!open || !employee?.id) return;
    setForm((prev) => {
      const byId = new Map(prev.assetHandovers.map((line) => [line.assignmentId, line]));
      return {
        ...prev,
        assetHandovers: assignedAssets.map((assignment) => {
          const existing = byId.get(assignment.id);
          return (
            existing || {
              assignmentId: assignment.id,
              disposition: "PENDING" as AssetHandoverDisposition,
              condition: assignment.condition || "Good",
              notes: assignment.notes || "",
            }
          );
        }),
      };
    });
  }, [open, employee?.id, assignedAssets]);

  const reset = () => {
    setActiveStep("info");
    setCompletedSteps([]);
    setForm(EMPTY_FORM);
    setShowConfirm(false);
  };

  const mutation = useMutation({
    mutationFn: async () => {
      if (!employee) throw new Error("No employee selected");
      const { confirmInfoCorrect: _confirm, ...payload } = form;
      const res = await apiRequest("POST", `/api/employees/${employee.id}/offboard`, payload);
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      queryClient.invalidateQueries({ queryKey: ["/api/employees/disabled"] });
      queryClient.invalidateQueries({ queryKey: ["/api/users"] });
      queryClient.invalidateQueries({ queryKey: ["/api/assets"] });
      const retentionLabel =
        data?.dataRetentionUntilLabel ||
        (data?.dataRetentionUntil
          ? new Date(data.dataRetentionUntil).toLocaleDateString("en-GB", {
              year: "numeric",
              month: "long",
              day: "numeric",
              timeZone: "UTC",
            })
          : "30 days from today");
      toast({
        title: "Employee offboarded",
        description: `${employeeName} is disabled. Record will be permanently deleted on ${retentionLabel}.`,
      });
      setExportEmployee({
        id: String(data?.id || employee?.id || ""),
        firstName: data?.firstName ?? employee?.firstName,
        lastName: data?.lastName ?? employee?.lastName,
        employeeId: data?.employeeId ?? employee?.employeeId,
        dataRetentionUntil: data?.dataRetentionUntil ?? null,
        dataRetentionUntilLabel: data?.dataRetentionUntilLabel ?? null,
      });
      reset();
      onOpenChange(false);
      setExportOpen(true);
    },
    onError: (error: Error) => {
      toast({
        title: "Offboarding failed",
        description: error.message || "Could not complete offboarding.",
        variant: "destructive",
      });
    },
  });

  const update = <K extends keyof OffboardFormState>(key: K, value: OffboardFormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const updateHandover = (
    assignmentId: string,
    patch: Partial<Omit<AssetHandoverLine, "assignmentId">>,
  ) => {
    setForm((prev) => ({
      ...prev,
      assetHandovers: prev.assetHandovers.map((line) =>
        line.assignmentId === assignmentId ? { ...line, ...patch } : line,
      ),
    }));
  };

  const pendingAssetCount = form.assetHandovers.filter((line) => line.disposition === "PENDING")
    .length;

  const updatePayrollField = (
    key:
      | "lastSalary"
      | "pendingSalary"
      | "leaveEncashment"
      | "bonus"
      | "overtime"
      | "deductions"
      | "loanRecovery",
    value: string,
  ) => {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      const computed =
        parseMoneyInput(next.lastSalary) +
        parseMoneyInput(next.pendingSalary) +
        parseMoneyInput(next.leaveEncashment) +
        parseMoneyInput(next.bonus) +
        parseMoneyInput(next.overtime) -
        parseMoneyInput(next.deductions) -
        parseMoneyInput(next.loanRecovery);
      return {
        ...next,
        finalSettlementAmount: String(Math.max(0, Number(computed.toFixed(2)))),
      };
    });
  };

  const markStepCompleted = (step: OffboardingStepId) => {
    setCompletedSteps((prev) => (prev.includes(step) ? prev : [...prev, step]));
  };

  const validateStep = () => {
    if (activeStep === "info") {
      if (!form.reasonForLeaving || !form.lastWorkingDay) {
        toast({
          title: "Please fill all the required fields.",
          description: "Reason for leaving and last working day are required.",
          variant: "destructive",
        });
        return false;
      }
    }
    if (activeStep === "assets" && form.assetHandovers.length > 0 && pendingAssetCount > 0) {
      toast({
        title: "Complete asset handover",
        description:
          "Mark every allocated asset as Returned or Lost before continuing. Pending items block AHR clearance.",
        variant: "destructive",
      });
      return false;
    }
    if (activeStep === "review") {
      if (form.assetHandovers.length > 0 && pendingAssetCount > 0) {
        toast({
          title: "Asset handover incomplete",
          description:
            "Return or write off all allocated assets on the Asset Handover step before finishing.",
          variant: "destructive",
        });
        setActiveStep("assets");
        return false;
      }
      if (!form.confirmInfoCorrect) {
        toast({
          title: "Please confirm the information is correct",
          description: "Confirm the review checkbox before finishing.",
          variant: "destructive",
        });
        return false;
      }
    }
    return true;
  };

  const handleNext = () => {
    if (!validateStep()) return;
    markStepCompleted(activeStep);
    const next = OFFBOARDING_STEPS[activeStepIndex + 1];
    if (next) setActiveStep(next.id);
  };

  const handleBack = () => {
    const prev = OFFBOARDING_STEPS[activeStepIndex - 1];
    if (prev) setActiveStep(prev.id);
  };

  const handleStepSelect = (step: OffboardingStepId) => {
    const targetIndex = OFFBOARDING_STEPS.findIndex((s) => s.id === step);
    if (targetIndex <= activeStepIndex || completedSteps.includes(step)) {
      setActiveStep(step);
      return;
    }
    if (!validateStep()) {
      toast({
        title: "Complete this step first",
        description: "Fix the required fields before moving ahead.",
        variant: "destructive",
      });
      return;
    }
    markStepCompleted(activeStep);
    setActiveStep(step);
  };

  const handleClear = () => {
    setForm({
      ...EMPTY_FORM,
      assetHandovers: assignedAssets.map((assignment) => ({
        assignmentId: assignment.id,
        disposition: "PENDING" as AssetHandoverDisposition,
        condition: assignment.condition || "Good",
        notes: assignment.notes || "",
      })),
    });
    setActiveStep("info");
    setCompletedSteps([]);
  };

  const handleFinishClick = () => {
    if (!validateStep()) return;
    setShowConfirm(true);
  };

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) reset();
          onOpenChange(next);
        }}
      >
        <DialogContent className="max-h-[92vh] max-w-[720px] overflow-y-auto border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.98)] p-0 text-[#f9faff]">
          <div className="px-8 pt-8">
            <DialogHeader>
              <DialogTitle
                className="text-lg font-medium text-[#f9faff]"
                style={{ fontFamily: "'Aeonik', sans-serif" }}
              >
                Offboard Employee
              </DialogTitle>
              
            </DialogHeader>

            <div className="mb-6 mt-6 h-px w-full bg-[rgba(38,52,83,0.5)]" />

            <div className="mb-6 flex items-center gap-2 overflow-x-auto">
              {OFFBOARDING_STEPS.map((step, index) => {
                const isActive = step.id === activeStep;
                const isCompleted = completedSteps.includes(step.id);
                const isPast = index < activeStepIndex;

                return (
                  <div key={step.id} className="flex min-w-[110px] flex-1 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleStepSelect(step.id)}
                      className={cn(
                        "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-medium transition-colors",
                        isActive && "bg-[#b24cff] text-white",
                        (isCompleted || isPast) &&
                          !isActive &&
                          "bg-[rgba(178,76,255,0.25)] text-[#f9faff]",
                        !isActive &&
                          !isCompleted &&
                          !isPast &&
                          "bg-[rgba(14,22,42,0.8)] text-[#676d7f]",
                      )}
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                      aria-current={isActive ? "step" : undefined}
                    >
                      {isCompleted && !isActive ? <Check className="h-3.5 w-3.5" /> : index + 1}
                    </button>
                    <div className="min-w-0 flex-1">
                      <p
                        className={cn(
                          "truncate text-xs leading-4",
                          isActive ? "text-[#f9faff]" : "text-[#676d7f]",
                        )}
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                      >
                        {step.label}
                      </p>
                      {index < OFFBOARDING_STEPS.length - 1 && (
                        <div
                          className={cn(
                            "mt-1.5 h-px w-full",
                            index < activeStepIndex
                              ? "bg-[rgba(178,76,255,0.5)]"
                              : "bg-[rgba(38,52,83,0.5)]",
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
                className="text-lg font-medium leading-7 text-[#f9faff]"
                style={{ fontFamily: "'Aeonik', sans-serif" }}
              >
                Step {activeStepIndex + 1}: {activeMeta.label}
              </h3>
              <p
                className="text-xs leading-5 text-[#c3c8d9]"
                style={{ fontFamily: "'Aeonik', sans-serif" }}
              >
                {activeMeta.description}
              </p>
            </div>

            {activeStep === "info" && (
              <div className="grid grid-cols-2 gap-x-5 gap-y-4 pb-2">
                <SectionTitle>Reason for Leaving</SectionTitle>
                <FieldShell label="Reason" required fullWidth>
                  <Select
                    value={form.reasonForLeaving || undefined}
                    onValueChange={(v) => update("reasonForLeaving", v as ReasonForLeaving)}
                  >
                    <SelectTrigger
                      className={SELECT_TRIGGER_CLASS}
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      <SelectValue placeholder="Select reason" />
                    </SelectTrigger>
                    <SelectContent className="border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.95)]">
                      {REASONS_FOR_LEAVING.map((reason) => (
                        <SelectItem key={reason} value={reason} className="text-[#f9faff]">
                          {reason}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FieldShell>

                <SectionTitle>Employment Details</SectionTitle>
                <FieldShell label="Last Working Day" required>
                  <Input
                    type="date"
                    value={form.lastWorkingDay}
                    onChange={(e) => update("lastWorkingDay", e.target.value)}
                    className={INPUT_CLASS}
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  />
                </FieldShell>
                <FieldShell label="Notice Period">
                  <Input
                    value={form.noticePeriod}
                    onChange={(e) => update("noticePeriod", e.target.value)}
                    placeholder="e.g. 30 days"
                    className={INPUT_CLASS}
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  />
                </FieldShell>
                <FieldShell label="Resignation Date">
                  <Input
                    type="date"
                    value={form.resignationDate}
                    onChange={(e) => update("resignationDate", e.target.value)}
                    className={INPUT_CLASS}
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  />
                </FieldShell>
                <FieldShell label="Effective Termination Date">
                  <Input
                    type="date"
                    value={form.effectiveTerminationDate}
                    onChange={(e) => update("effectiveTerminationDate", e.target.value)}
                    className={INPUT_CLASS}
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  />
                </FieldShell>
                <FieldShell label="Exit Type">
                  <Select
                    value={form.exitType || undefined}
                    onValueChange={(v) => update("exitType", v as ExitType)}
                  >
                    <SelectTrigger
                      className={SELECT_TRIGGER_CLASS}
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      <SelectValue placeholder="Select exit type" />
                    </SelectTrigger>
                    <SelectContent className="border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.95)]">
                      <SelectItem value="Voluntary" className="text-[#f9faff]">
                        Voluntary
                      </SelectItem>
                      <SelectItem value="Involuntary" className="text-[#f9faff]">
                        Involuntary
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </FieldShell>
                <FieldShell label="Rehire Eligible">
                  <Select
                    value={form.rehireEligible ? "Yes" : "No"}
                    onValueChange={(v) => update("rehireEligible", v === "Yes")}
                  >
                    <SelectTrigger
                      className={SELECT_TRIGGER_CLASS}
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.95)]">
                      <SelectItem value="Yes" className="text-[#f9faff]">
                        Yes
                      </SelectItem>
                      <SelectItem value="No" className="text-[#f9faff]">
                        No
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </FieldShell>
                <FieldShell label="HR Remarks" fullWidth>
                  <Textarea
                    value={form.hrRemarks}
                    onChange={(e) => update("hrRemarks", e.target.value)}
                    className={TEXTAREA_CLASS}
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  />
                </FieldShell>
              </div>
            )}

            {activeStep === "clearances" && (
              <div className="grid grid-cols-2 gap-x-5 gap-y-4 pb-2">
                <SectionTitle>Department Clearances</SectionTitle>
                <ClearanceField
                  label="Reporting Manager Clearance"
                  value={form.reportingManagerClearance}
                  onChange={(v) => update("reportingManagerClearance", v)}
                />
                <ClearanceField
                  label="HR Clearance"
                  value={form.hrClearance}
                  onChange={(v) => update("hrClearance", v)}
                />
                <ClearanceField
                  label="IT Clearance"
                  value={form.itClearance}
                  onChange={(v) => update("itClearance", v)}
                />
                <ClearanceField
                  label="Finance Clearance"
                  value={form.financeClearance}
                  onChange={(v) => update("financeClearance", v)}
                />
                <ClearanceField
                  label="Administration Clearance"
                  value={form.administrationClearance}
                  onChange={(v) => update("administrationClearance", v)}
                />
              </div>
            )}

            {activeStep === "assets" && (
              <div className="space-y-4 pb-2">
                <div className="rounded-[12px] bg-[rgba(14,22,42,0.4)] p-4">
                  <h4
                    className="mb-1 flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-[#b24cff]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                    <Package className="h-3.5 w-3.5" />
                    Asset Handover (AHR)
                  </h4>
                  <p
                    className="text-[11px] leading-4 text-[#676d7f]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                    Record return or write-off of company assets before exit. Mark each item as
                    Returned (back to inventory) or Lost / Unrecovered.
                  </p>
                </div>

                {assetsLoading ? (
                  <p
                    className="text-xs text-[#676d7f]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                    Loading allocated assets…
                  </p>
                ) : assignedAssets.length === 0 ? (
                  <div className="rounded-[12px] bg-[rgba(14,22,42,0.35)] p-4">
                    <p
                      className="text-xs text-[#c3c8d9]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      No active assets allocated to this employee. You can continue.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {assignedAssets.map((assignment) => {
                      const line = form.assetHandovers.find(
                        (item) => item.assignmentId === assignment.id,
                      ) || {
                        assignmentId: assignment.id,
                        disposition: "PENDING" as AssetHandoverDisposition,
                        condition: assignment.condition || "Good",
                        notes: "",
                      };

                      return (
                        <div
                          key={assignment.id}
                          className="rounded-[12px] bg-[rgba(14,22,42,0.45)] p-4"
                        >
                          <div className="mb-3">
                            <p
                              className="text-sm text-[#f9faff]"
                              style={{ fontFamily: "'Aeonik', sans-serif" }}
                            >
                              {assignment.asset.name}
                              <span className="ml-2 text-xs text-[#676d7f]">
                                {assignment.asset.category}
                              </span>
                            </p>
                            <p
                              className="mt-0.5 text-[11px] text-[#676d7f]"
                              style={{ fontFamily: "'Aeonik', sans-serif" }}
                            >
                              {[assignment.asset.brand, assignment.asset.model]
                                .filter(Boolean)
                                .join(" · ") || "—"}
                              {assignment.asset.serialNumber
                                ? ` · SN ${assignment.asset.serialNumber}`
                                : ""}
                            </p>
                          </div>
                          <div className="grid grid-cols-2 gap-3">
                            <FieldShell label="Disposition">
                              <Select
                                value={line.disposition}
                                onValueChange={(v) =>
                                  updateHandover(assignment.id, {
                                    disposition: v as AssetHandoverDisposition,
                                  })
                                }
                              >
                                <SelectTrigger
                                  className={SELECT_TRIGGER_CLASS}
                                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                                >
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent className="border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.95)]">
                                  {HANDOVER_DISPOSITIONS.map((option) => (
                                    <SelectItem
                                      key={option.value}
                                      value={option.value}
                                      className="text-[#f9faff]"
                                    >
                                      {option.label}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </FieldShell>
                            <FieldShell label="Condition">
                              <Select
                                value={line.condition || "Good"}
                                onValueChange={(v) =>
                                  updateHandover(assignment.id, { condition: v })
                                }
                              >
                                <SelectTrigger
                                  className={SELECT_TRIGGER_CLASS}
                                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                                >
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent className="border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.95)]">
                                  {ASSET_CONDITIONS.map((condition) => (
                                    <SelectItem
                                      key={condition}
                                      value={condition}
                                      className="text-[#f9faff]"
                                    >
                                      {condition}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </FieldShell>
                            <FieldShell label="Handover notes" fullWidth>
                              <Input
                                value={line.notes}
                                onChange={(e) =>
                                  updateHandover(assignment.id, { notes: e.target.value })
                                }
                                placeholder="Optional AHR notes"
                                className={INPUT_CLASS}
                                style={{ fontFamily: "'Aeonik', sans-serif" }}
                              />
                            </FieldShell>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {activeStep === "payroll" && (
              <div className="grid grid-cols-2 gap-x-5 gap-y-4 pb-2">
                <SectionTitle>Payroll</SectionTitle>
                <MoneyField
                  label="Last Salary"
                  value={form.lastSalary}
                  onChange={(v) => updatePayrollField("lastSalary", v)}
                />
                <MoneyField
                  label="Pending Salary"
                  value={form.pendingSalary}
                  onChange={(v) => updatePayrollField("pendingSalary", v)}
                />
                <MoneyField
                  label="Leave Encashment"
                  value={form.leaveEncashment}
                  onChange={(v) => updatePayrollField("leaveEncashment", v)}
                />
                <MoneyField
                  label="Bonus"
                  value={form.bonus}
                  onChange={(v) => updatePayrollField("bonus", v)}
                />
                <MoneyField
                  label="Overtime"
                  value={form.overtime}
                  onChange={(v) => updatePayrollField("overtime", v)}
                />
                <MoneyField
                  label="Deductions"
                  value={form.deductions}
                  onChange={(v) => updatePayrollField("deductions", v)}
                />
                <MoneyField
                  label="Loan Recovery"
                  value={form.loanRecovery}
                  onChange={(v) => updatePayrollField("loanRecovery", v)}
                />

                <SectionTitle>Settlement</SectionTitle>
                <MoneyField
                  label="Final Settlement Amount"
                  value={form.finalSettlementAmount}
                  onChange={(v) => update("finalSettlementAmount", v)}
                />
                <FieldShell label="Payment Method">
                  <Select
                    value={form.paymentMethod || undefined}
                    onValueChange={(v) => update("paymentMethod", v as PaymentMethod)}
                  >
                    <SelectTrigger
                      className={SELECT_TRIGGER_CLASS}
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      <SelectValue placeholder="Select method" />
                    </SelectTrigger>
                    <SelectContent className="border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.95)]">
                      {PAYMENT_METHODS.map((method) => (
                        <SelectItem key={method} value={method} className="text-[#f9faff]">
                          {method}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FieldShell>
                <FieldShell label="Settlement Date">
                  <Input
                    type="date"
                    value={form.settlementDate}
                    onChange={(e) => update("settlementDate", e.target.value)}
                    className={INPUT_CLASS}
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  />
                </FieldShell>
              </div>
            )}

            {activeStep === "review" && (
              <div className="space-y-4 pb-2">
                <div className="rounded-[12px] bg-[rgba(14,22,42,0.45)] p-4">
                  <h4
                    className="mb-2 text-sm font-medium text-[#f9faff]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                    Reason for Leaving
                  </h4>
                  <ReviewRow label="Reason" value={form.reasonForLeaving} />
                </div>
                <div className="rounded-[12px] bg-[rgba(14,22,42,0.45)] p-4">
                  <h4
                    className="mb-2 text-sm font-medium text-[#f9faff]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                    Employment Details
                  </h4>
                  <ReviewRow label="Last Working Day" value={form.lastWorkingDay} />
                  <ReviewRow label="Notice Period" value={form.noticePeriod} />
                  <ReviewRow label="Resignation Date" value={form.resignationDate} />
                  <ReviewRow
                    label="Effective Termination Date"
                    value={form.effectiveTerminationDate}
                  />
                  <ReviewRow label="Exit Type" value={form.exitType} />
                  <ReviewRow label="Rehire Eligible" value={form.rehireEligible} />
                  <ReviewRow label="HR Remarks" value={form.hrRemarks} />
                </div>
                <div className="rounded-[12px] bg-[rgba(14,22,42,0.45)] p-4">
                  <h4
                    className="mb-2 text-sm font-medium text-[#f9faff]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                    Clearances
                  </h4>
                  <ReviewRow label="Reporting Manager" value={form.reportingManagerClearance} />
                  <ReviewRow label="HR" value={form.hrClearance} />
                  <ReviewRow label="IT" value={form.itClearance} />
                  <ReviewRow label="Finance" value={form.financeClearance} />
                  <ReviewRow label="Administration" value={form.administrationClearance} />
                </div>
                <div className="rounded-[12px] bg-[rgba(14,22,42,0.45)] p-4">
                  <h4
                    className="mb-2 text-sm font-medium text-[#f9faff]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                    Asset Handover (AHR)
                  </h4>
                  {form.assetHandovers.length === 0 ? (
                    <ReviewRow label="Assets" value="None allocated" />
                  ) : (
                    form.assetHandovers.map((line) => {
                      const assignment = assignedAssets.find((a) => a.id === line.assignmentId);
                      const dispositionLabel =
                        HANDOVER_DISPOSITIONS.find((d) => d.value === line.disposition)?.label ||
                        line.disposition;
                      return (
                        <ReviewRow
                          key={line.assignmentId}
                          label={assignment?.asset.name || "Asset"}
                          value={`${dispositionLabel}${line.condition ? ` · ${line.condition}` : ""}`}
                        />
                      );
                    })
                  )}
                </div>
                <div className="rounded-[12px] bg-[rgba(14,22,42,0.45)] p-4">
                  <h4
                    className="mb-2 text-sm font-medium text-[#f9faff]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                    Payroll
                  </h4>
                  <ReviewRow label="Last Salary" value={formatMoneyDisplay(form.lastSalary)} />
                  <ReviewRow label="Pending Salary" value={formatMoneyDisplay(form.pendingSalary)} />
                  <ReviewRow
                    label="Leave Encashment"
                    value={formatMoneyDisplay(form.leaveEncashment)}
                  />
                  <ReviewRow label="Bonus" value={formatMoneyDisplay(form.bonus)} />
                  <ReviewRow label="Overtime" value={formatMoneyDisplay(form.overtime)} />
                  <ReviewRow label="Deductions" value={formatMoneyDisplay(form.deductions)} />
                  <ReviewRow label="Loan Recovery" value={formatMoneyDisplay(form.loanRecovery)} />
                </div>
                <div className="rounded-[12px] bg-[rgba(14,22,42,0.45)] p-4">
                  <h4
                    className="mb-2 text-sm font-medium text-[#f9faff]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                    Settlement
                  </h4>
                  <ReviewRow
                    label="Final Settlement Amount"
                    value={formatMoneyDisplay(form.finalSettlementAmount)}
                  />
                  <ReviewRow label="Payment Method" value={form.paymentMethod} />
                  <ReviewRow label="Settlement Date" value={form.settlementDate} />
                </div>

                <div className="flex items-start gap-3 pt-2">
                  <Checkbox
                    checked={form.confirmInfoCorrect}
                    onCheckedChange={(v) => update("confirmInfoCorrect", v === true)}
                    className="mt-1"
                  />
                  <span
                    className="text-xs leading-5 text-[#f9faff]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                    I confirm that the offboarding information is correct.
                  </span>
                </div>
                <p
                  className="text-[11px] text-[#c3c8d9]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                >
                  On complete: status becomes Disabled, login is turned off, and the employee moves
                  to the Disabled Employees list. Their data is kept for 30 days, then permanently
                  deleted. You will get options to download CSV/PDF or email the records.
                </p>
              </div>
            )}
          </div>

          <div className="sticky bottom-0 z-20 mt-8 flex justify-center border-t border-[rgba(38,52,83,0.35)] bg-[rgba(5,8,20,0.95)] px-8 py-4 backdrop-blur-sm">
            <div className="flex w-full max-w-[720px] items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                {!isFirstStep && (
                  <button
                    type="button"
                    onClick={handleBack}
                    disabled={mutation.isPending}
                    className={SECONDARY_BTN}
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                    <ArrowLeft className="relative z-10 h-4 w-4" />
                   
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleClear}
                  disabled={mutation.isPending}
                  className="relative h-[46px] w-[100px] overflow-hidden rounded-[14px] border-0 bg-[rgba(14,22,42,0.8)] text-xs text-[#ff3e7a] shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] transition-opacity hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-50"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                >
                  <span className="relative z-10">Clear</span>
                </button>
              </div>

              <div className="flex items-center gap-3">
                {isLastStep ? (
                  <PurpleLiquidButton
                    type="button"
                    onClick={handleFinishClick}
                    disabled={mutation.isPending}
                    width={200}
                    height={46}
                    borderRadius={14}
                    className="text-xs disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {mutation.isPending ? "Completing..." : "Complete Offboarding"}
                  </PurpleLiquidButton>
                ) : (
                  <PurpleLiquidButton
                    type="button"
                    onClick={handleNext}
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
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={showConfirm}
        onOpenChange={setShowConfirm}
        onConfirm={() => {
          setShowConfirm(false);
          mutation.mutate();
        }}
        title="Finish Employee Offboarding"
        description={
          employeeName
            ? `Complete offboarding for ${employeeName}? Status will become Disabled. Their record will be kept for 30 days, then permanently deleted.`
            : "Complete offboarding for this employee? Their record will be kept for 30 days, then permanently deleted."
        }
        confirmText="Finish"
      />

      <EmployeeOffboardExportDialog
        employee={exportEmployee}
        open={exportOpen}
        onOpenChange={(next) => {
          setExportOpen(next);
          if (!next) setExportEmployee(null);
        }}
      />
    </>
  );
}
