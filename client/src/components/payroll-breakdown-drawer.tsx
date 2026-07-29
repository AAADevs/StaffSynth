import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { usePermissions } from "@/hooks/usePermissions";
import { format } from "date-fns";
import {
  Calendar,
  DollarSign,
  AlertCircle,
  User,
  Pencil,
} from "lucide-react";
import { Separator } from "@/components/ui/separator";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";

interface PayrollEntry {
  id: number;
  payrollPeriodId: number;
  employeeId: number;
  employee?: {
    id: number;
    firstName: string;
    lastName: string;
    employeeId: string;
  };
  baseSalary: number;
  regularPay: number;
  overtimePay: number;
  medicalAllowance: number;
  transportationAllowance: number;
  houseAllowance?: number;
  otherAllowances?: number;
  absentDeduction: number;
  grossPay: number;
  taxDeduction: number;
  loanDeduction: number;
  advanceDeduction: number;
  netPay: number;
  currency: string;
  calculationType: string;
  status: "draft" | "approved" | "paid" | "pending_approval";
  calculatedAt: string;
  calculatedBy: string | null;
  notes?: string | null;
  snapshotData?: {
    employeeId: number;
    periodStart: string;
    periodEnd: string;
    workHours: number;
    absentDays: number;
    overtimeHours: number;
    totalDays: number;
    presentDays: number;
    leaveDays: number;
    unpaidLeaveDays?: number;
    holidayDays: number;
    snapshotDate: string;
  };
}

type PayrollSnapshot = NonNullable<PayrollEntry["snapshotData"]>;

interface PayrollBreakdownDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entry: PayrollEntry | null;
  periodStart?: string;
  periodEnd?: string;
}

export function PayrollBreakdownDrawer({
  open,
  onOpenChange,
  entry,
}: PayrollBreakdownDrawerProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { hasPermission } = usePermissions();
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editForm, setEditForm] = useState({
    grossPay: "",
    taxDeduction: "",
    loanDeduction: "",
    advanceDeduction: "",
    notes: "",
  });

  const normalizedRole = user?.role?.toLowerCase().replace(/[\s-]/g, "_");
  const isSuperAdmin = normalizedRole === "super_admin";

  const updatePayrollEntryMutation = useMutation({
    mutationFn: async (data: {
      id: number;
      grossPay: number;
      taxDeduction: number;
      loanDeduction: number;
      advanceDeduction: number;
      notes?: string;
    }) => {
      const res = await apiRequest("PATCH", `/api/payroll/entries/${data.id}`, data);
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to update payroll entry");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["/api/payroll/periods", entry?.payrollPeriodId, "entries"],
      });
      setEditDialogOpen(false);
      toast({
        title: "Success",
        description: "Payroll entry updated",
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const { data: computedSnapshot } = useQuery<PayrollSnapshot | null>({
    queryKey: ["/api/payroll/entries", entry?.id, "snapshot"],
    queryFn: async () => {
      if (!entry?.id) return null;
      const res = await fetch(`/api/payroll/entries/${entry.id}/snapshot`, {
        credentials: "include",
      });
      if (!res.ok) return null;
      return res.json();
    },
    enabled: !!entry?.id,
  });

  if (!entry) return null;

  const isReadOnly = entry.status === "approved" || entry.status === "paid";
  const snapshot = (computedSnapshot || entry.snapshotData || null) as PayrollSnapshot | null;
  const canEditPayroll = isSuperAdmin || hasPermission("payroll", "edit");
  const workHours = Number(snapshot?.workHours || 0);
  const overtimeHours = Number(snapshot?.overtimeHours || 0);
  const houseAllowance = Number(entry.houseAllowance || 0);
  const otherAllowances = Number(entry.otherAllowances || 0);
  const unpaidLeaveDays = Number(snapshot?.unpaidLeaveDays || 0);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-2xl bg-[rgba(8,13,31,0.98)] border-l border-[rgba(38,52,83,0.6)] overflow-y-auto text-[#f9faff]">
        <SheetHeader className="border-b border-[rgba(38,52,83,0.6)] pb-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <SheetTitle className="text-xl font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Payroll Breakdown
              </SheetTitle>
              <SheetDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                {entry.employee
                  ? `${entry.employee.firstName} ${entry.employee.lastName}`
                  : `Employee ${entry.employeeId}`}
              </SheetDescription>
            </div>
            {canEditPayroll && !isReadOnly && (
              <PurpleLiquidButton
                icon={Pencil}
                iconSize={14}
                height={34}
                borderRadius={10}
                className="disabled:opacity-50 disabled:cursor-not-allowed"
                onClick={() => {
                  setEditForm({
                    grossPay: String(entry.grossPay ?? 0),
                    taxDeduction: String(entry.taxDeduction ?? 0),
                    loanDeduction: String(entry.loanDeduction ?? 0),
                    advanceDeduction: String(entry.advanceDeduction ?? 0),
                    notes: entry.notes ?? "",
                  });
                  setEditDialogOpen(true);
                }}
              >
                Edit Entry
              </PurpleLiquidButton>
            )}
          </div>
        </SheetHeader>

        <div className="mt-6 space-y-6">
          <div className="bg-[rgba(14,22,42,0.6)] rounded-lg p-4 border border-[rgba(38,52,83,0.5)]">
            <div className="flex items-center gap-2 mb-3">
              <User className="w-4 h-4 text-[#c3c8d9]" />
              <h3 className="font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Employee Information
              </h3>
            </div>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <p className="text-[#c3c8d9]">Employee ID</p>
                <p className="font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {entry.employee?.employeeId || entry.employeeId}
                </p>
              </div>
              <div>
                <p className="text-[#c3c8d9]">Calculation Type</p>
                <p className="font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {entry.calculationType}
                </p>
              </div>
            </div>
          </div>

          <div className="bg-[rgba(14,22,42,0.6)] rounded-lg p-4 border border-[rgba(38,52,83,0.5)]">
            <div className="flex items-center gap-2 mb-3">
              <Calendar className="w-4 h-4 text-[#c3c8d9]" />
              <h3 className="font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Attendance Summary
              </h3>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-sm text-[#c3c8d9] mb-1">Work Hours</p>
                <p className="text-lg font-semibold tabular-nums" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  <span className="text-[#f9faff]">{workHours.toFixed(2)}</span>{" "}
                  <span className="text-[12px] text-[#c3c8d9] font-medium">hrs</span>
                </p>
              </div>
              <div>
                <p className="text-sm text-[#c3c8d9] mb-1">Overtime Hours</p>
                <p className="text-lg font-semibold tabular-nums" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  <span className="text-[#f9faff]">{overtimeHours.toFixed(2)}</span>{" "}
                  <span className="text-[12px] text-[#c3c8d9] font-medium">hrs</span>
                </p>
              </div>
              <div>
                <p className="text-sm text-[#c3c8d9] mb-1">Absent Days</p>
                <p className="text-lg font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {snapshot?.absentDays ?? 0} days
                </p>
              </div>
              <div>
                <p className="text-sm text-[#c3c8d9] mb-1">Present Days</p>
                <p className="text-lg font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {snapshot?.presentDays ?? 0} days
                </p>
              </div>
              <div>
                <p className="text-sm text-[#c3c8d9] mb-1">Paid Leave Days</p>
                <p className="text-lg font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {snapshot?.leaveDays ?? 0} days
                </p>
              </div>
              <div>
                <p className="text-sm text-[#c3c8d9] mb-1">Unpaid Leave Days</p>
                <p className="text-lg font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {unpaidLeaveDays} days
                </p>
              </div>
              <div>
                <p className="text-sm text-[#c3c8d9] mb-1">Holiday Days</p>
                <p className="text-lg font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {snapshot?.holidayDays ?? 0} days
                </p>
              </div>
            </div>
          </div>

          <div className="bg-[rgba(14,22,42,0.6)] rounded-lg p-4 border border-[rgba(38,52,83,0.5)]">
            <div className="flex items-center gap-2 mb-3">
              <DollarSign className="w-4 h-4 text-[#c3c8d9]" />
              <h3 className="font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Salary Breakdown
              </h3>
            </div>
            <div className="space-y-3">
              {entry.calculationType === "MONTHLY" && (
                <div className="flex justify-between items-center py-2 border-b border-[rgba(38,52,83,0.5)]">
                  <span className="text-[#c3c8d9]">Base Salary</span>
                  <span className="font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    {entry.currency} {entry.baseSalary.toFixed(2)}
                  </span>
                </div>
              )}
              {(entry.calculationType === "HOURLY" || entry.calculationType === "EXEMPT") && (
                <div className="flex justify-between items-center py-2 border-b border-[rgba(38,52,83,0.5)]">
                  <span className="text-[#c3c8d9]">Regular Pay</span>
                  <span className="font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    {entry.currency} {entry.regularPay.toFixed(2)}
                  </span>
                </div>
              )}
              {entry.overtimePay > 0 && (
                <div className="flex justify-between items-center py-2 border-b border-[rgba(38,52,83,0.5)]">
                  <span className="text-[#c3c8d9]">Overtime Pay</span>
                  <span className="font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    {entry.currency} {entry.overtimePay.toFixed(2)}
                  </span>
                </div>
              )}
              {entry.medicalAllowance > 0 && (
                <div className="flex justify-between items-center py-2 border-b border-[rgba(38,52,83,0.5)]">
                  <span className="text-[#c3c8d9]">Medical Allowance</span>
                  <span className="font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    {entry.currency} {entry.medicalAllowance.toFixed(2)}
                  </span>
                </div>
              )}
              {entry.transportationAllowance > 0 && (
                <div className="flex justify-between items-center py-2 border-b border-[rgba(38,52,83,0.5)]">
                  <span className="text-[#c3c8d9]">Transportation Allowance</span>
                  <span className="font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    {entry.currency} {entry.transportationAllowance.toFixed(2)}
                  </span>
                </div>
              )}
              {houseAllowance > 0 && (
                <div className="flex justify-between items-center py-2 border-b border-[rgba(38,52,83,0.5)]">
                  <span className="text-[#c3c8d9]">House Allowance</span>
                  <span className="font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    {entry.currency} {houseAllowance.toFixed(2)}
                  </span>
                </div>
              )}
              {otherAllowances > 0 && (
                <div className="flex justify-between items-center py-2 border-b border-[rgba(38,52,83,0.5)]">
                  <span className="text-[#c3c8d9]">Other Allowances</span>
                  <span className="font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    {entry.currency} {otherAllowances.toFixed(2)}
                  </span>
                </div>
              )}
              {entry.absentDeduction > 0 && (
                <div className="flex justify-between items-center py-2 border-b border-[rgba(38,52,83,0.5)]">
                  <span className="text-[#ff7b9b]">Absent Deduction</span>
                  <span className="font-medium text-[#ff7b9b]">
                    -{entry.currency} {entry.absentDeduction.toFixed(2)}
                  </span>
                </div>
              )}
              <Separator className="my-2 bg-[rgba(38,52,83,0.5)]" />
              <div className="flex justify-between items-center py-2">
                <span className="font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Gross Pay
                </span>
                <span className="font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {entry.currency} {entry.grossPay.toFixed(2)}
                </span>
              </div>
            </div>
          </div>

          {(entry.taxDeduction > 0 || entry.loanDeduction > 0 || entry.advanceDeduction > 0) && (
            <div className="bg-[rgba(14,22,42,0.6)] rounded-lg p-4 border border-[rgba(38,52,83,0.5)]">
              <div className="flex items-center gap-2 mb-3">
                <AlertCircle className="w-4 h-4 text-[#c3c8d9]" />
                <h3 className="font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Deductions
                </h3>
              </div>
              <div className="space-y-3">
                {entry.taxDeduction > 0 && (
                  <div className="flex justify-between items-center py-2 border-b border-[rgba(38,52,83,0.5)]">
                    <span className="text-[#c3c8d9]">Tax Deduction</span>
                    <span className="font-medium text-[#ff7bd4] tabular-nums">
                      -{entry.currency} {entry.taxDeduction.toFixed(2)}
                    </span>
                  </div>
                )}
                {entry.loanDeduction > 0 && (
                  <div className="flex justify-between items-center py-2 border-b border-[rgba(38,52,83,0.5)]">
                    <span className="text-[#c3c8d9]">Loan Deduction</span>
                    <span className="font-medium text-[#ff7bd4] tabular-nums">
                      -{entry.currency} {entry.loanDeduction.toFixed(2)}
                    </span>
                  </div>
                )}
                {entry.advanceDeduction > 0 && (
                  <div className="flex justify-between items-center py-2 border-b border-[rgba(38,52,83,0.5)]">
                    <span className="text-[#c3c8d9]">Advance Deduction</span>
                    <span className="font-medium text-[#ff7bd4] tabular-nums">
                      -{entry.currency} {entry.advanceDeduction.toFixed(2)}
                    </span>
                  </div>
                )}
                <Separator className="my-2 bg-[rgba(38,52,83,0.5)]" />
                <div className="flex justify-between items-center py-2">
                  <span className="font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Total Deductions
                  </span>
                  <span className="font-semibold text-[#ff7bd4] tabular-nums">
                    -{entry.currency}{" "}
                    {(entry.taxDeduction + entry.loanDeduction + entry.advanceDeduction).toFixed(2)}
                  </span>
                </div>
              </div>
            </div>
          )}

          <div className="bg-[rgba(47,140,255,0.12)] rounded-lg p-4 border border-[rgba(47,140,255,0.35)]">
            <div className="flex justify-between items-center">
              <span className="text-lg font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Net Pay
              </span>
              <span className="text-2xl font-bold text-[#2f8cff] tabular-nums" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Rs {Number(entry.netPay || 0).toLocaleString("en-PK", { maximumFractionDigits: 0 })}
              </span>
            </div>
          </div>

          {isReadOnly && (
            <div className="bg-[rgba(255,191,36,0.12)] rounded-lg p-3 border border-[rgba(255,191,36,0.35)]">
              <p className="text-sm text-[#fbbf24]">
                <AlertCircle className="w-4 h-4 inline mr-1" />
                This payroll entry is {entry.status} and cannot be modified.
              </p>
            </div>
          )}

          <div className="text-xs text-[#8a90a3] border-t border-[rgba(38,52,83,0.5)] pt-4">
            <p>Calculated: {format(new Date(entry.calculatedAt), "MMM d, yyyy 'at' h:mm a")}</p>
            {snapshot && (
              <p>
                Snapshot Date: {format(new Date(snapshot.snapshotDate), "MMM d, yyyy 'at' h:mm a")}
              </p>
            )}
          </div>
        </div>

        <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
          <DialogContent className="bg-[rgba(8,13,31,0.98)] border border-[rgba(38,52,83,0.6)] shadow-[0_20px_60px_rgba(0,0,0,0.45)] text-[#f9faff]">
            <DialogHeader>
              <DialogTitle className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Edit Payroll Entry
              </DialogTitle>
              <DialogDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Update payroll amounts for this employee
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Gross Pay
                </Label>
                <Input
                  value={editForm.grossPay}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, grossPay: e.target.value }))}
                  className="bg-[rgba(14,22,42,0.8)] border-[rgba(38,52,83,0.6)] text-[#f9faff]"
                />
              </div>
              <div className="space-y-2">
                <Label className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Tax Deduction
                </Label>
                <Input
                  value={editForm.taxDeduction}
                  onChange={(e) =>
                    setEditForm((prev) => ({ ...prev, taxDeduction: e.target.value }))
                  }
                  className="bg-[rgba(14,22,42,0.8)] border-[rgba(38,52,83,0.6)] text-[#f9faff]"
                />
              </div>
              <div className="space-y-2">
                <Label className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Loan Deduction
                </Label>
                <Input
                  value={editForm.loanDeduction}
                  onChange={(e) =>
                    setEditForm((prev) => ({ ...prev, loanDeduction: e.target.value }))
                  }
                  className="bg-[rgba(14,22,42,0.8)] border-[rgba(38,52,83,0.6)] text-[#f9faff]"
                />
              </div>
              <div className="space-y-2">
                <Label className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Advance Deduction
                </Label>
                <Input
                  value={editForm.advanceDeduction}
                  onChange={(e) =>
                    setEditForm((prev) => ({ ...prev, advanceDeduction: e.target.value }))
                  }
                  className="bg-[rgba(14,22,42,0.8)] border-[rgba(38,52,83,0.6)] text-[#f9faff]"
                />
              </div>
              <div className="space-y-2">
                <Label className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Notes (Optional)
                </Label>
                <Input
                  value={editForm.notes}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, notes: e.target.value }))}
                  className="bg-[rgba(14,22,42,0.8)] border-[rgba(38,52,83,0.6)] text-[#f9faff]"
                />
              </div>
              <div className="text-sm text-[#8a90a3]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Net Pay Preview: {entry.currency}{" "}
                {Math.max(
                  0,
                  (Number(editForm.grossPay) || 0) -
                    (Number(editForm.taxDeduction) || 0) -
                    (Number(editForm.loanDeduction) || 0) -
                    (Number(editForm.advanceDeduction) || 0),
                ).toFixed(2)}
              </div>
            </div>
            <DialogFooter>
              <PurpleLiquidButton
                onClick={() => setEditDialogOpen(false)}
                height={36}
                borderRadius={10}
                className="disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Cancel
              </PurpleLiquidButton>
              <PurpleLiquidButton
                onClick={() => {
                  updatePayrollEntryMutation.mutate({
                    id: entry.id,
                    grossPay: Number(editForm.grossPay) || 0,
                    taxDeduction: Number(editForm.taxDeduction) || 0,
                    loanDeduction: Number(editForm.loanDeduction) || 0,
                    advanceDeduction: Number(editForm.advanceDeduction) || 0,
                    notes: editForm.notes?.trim() ? editForm.notes.trim() : undefined,
                  });
                }}
                disabled={updatePayrollEntryMutation.isPending}
                height={36}
                borderRadius={10}
                className="disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {updatePayrollEntryMutation.isPending ? "Saving..." : "Save Changes"}
              </PurpleLiquidButton>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </SheetContent>
    </Sheet>
  );
}
