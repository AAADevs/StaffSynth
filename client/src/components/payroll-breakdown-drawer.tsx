import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { Textarea } from "@/components/ui/textarea";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { usePermissions } from "@/hooks/usePermissions";
import { format } from "date-fns";
import {
  Clock,
  Calendar,
  DollarSign,
  AlertCircle,
  CheckCircle2,
  XCircle,
  Hourglass,
  User,
  FileText,
  Plus,
  Shield,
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
  absentDeduction: number;
  grossPay: number;
  taxDeduction: number;
  loanDeduction: number;
  advanceDeduction: number;
  netPay: number;
  currency: string;
  calculationType: string;
  status: "draft" | "approved" | "paid";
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
    holidayDays: number;
    snapshotDate: string;
  };
}

type PayrollSnapshot = NonNullable<PayrollEntry["snapshotData"]>;

interface PayrollOverrideRequest {
  id: number;
  payrollEntryId: number;
  employeeId: number;
  fromAbsentDays: number;
  toLeaveDays: number;
  requestedBy: string;
  requestedByRole: string;
  requestReason: string;
  status: "pending" | "approved" | "rejected";
  approvedBy: string | null;
  approvedByRole: string | null;
  approvalReason: string | null;
  approvedAt: string | null;
  createdAt: string;
}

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
  periodStart,
  periodEnd,
}: PayrollBreakdownDrawerProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { hasPermission } = usePermissions();
  const [requestDialogOpen, setRequestDialogOpen] = useState(false);
  const [approveDialogOpen, setApproveDialogOpen] = useState(false);
  const [rejectDialogOpen, setRejectDialogOpen] = useState(false);
  const [selectedRequest, setSelectedRequest] = useState<PayrollOverrideRequest | null>(null);
  const [fromAbsentDays, setFromAbsentDays] = useState("");
  const [toLeaveDays, setToLeaveDays] = useState("");
  const [requestReason, setRequestReason] = useState("");
  const [approvalReason, setApprovalReason] = useState("");
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editForm, setEditForm] = useState({
    grossPay: "",
    taxDeduction: "",
    loanDeduction: "",
    advanceDeduction: "",
    notes: "",
  });

  // Check user role
  const normalizedRole = user?.role?.toLowerCase().replace(/[\s-]/g, "_");
  const isAdmin = normalizedRole === "admin" || normalizedRole === "super_admin";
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
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'client/components/payroll-breakdown-drawer.tsx:155',message:'edit save click',data:{entryId:data.id,grossPay:data.grossPay,taxDeduction:data.taxDeduction,loanDeduction:data.loanDeduction,advanceDeduction:data.advanceDeduction},timestamp:Date.now(),sessionId:'debug-session',runId:'pre-fix',hypothesisId:'H1'})}).catch(()=>{});
      // #endregion
      const res = await apiRequest("PATCH", `/api/payroll/entries/${data.id}`, data);
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to update payroll entry");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/payroll/periods", entry?.payrollPeriodId, "entries"] });
      setEditDialogOpen(false);
      toast({
        title: "Success",
        description: "Payroll entry updated",
      });
    },
    onError: (error: Error) => {
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'client/components/payroll-breakdown-drawer.tsx:170',message:'edit save error',data:{message:error.message},timestamp:Date.now(),sessionId:'debug-session',runId:'pre-fix',hypothesisId:'H1'})}).catch(()=>{});
      // #endregion
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  // Fetch payroll override requests for this entry
  const { data: overrideRequests = [], refetch: refetchRequests } = useQuery<PayrollOverrideRequest[]>({
    queryKey: ["/api/payroll/override-requests/entry", entry?.id],
    queryFn: async () => {
      if (!entry?.id) return [];
      const res = await apiRequest("GET", `/api/payroll/override-requests/entry/${entry.id}`);
      if (!res.ok) return [];
      return res.json();
    },
    enabled: !!entry?.id,
  });

  const { data: computedSnapshot } = useQuery<PayrollSnapshot | null>({
    queryKey: ["/api/payroll/entries", entry?.id, "snapshot"],
    queryFn: async () => {
      if (!entry?.id) return null;
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'client/components/payroll-breakdown-drawer.tsx:193',message:'snapshot fetch start',data:{entryId:entry.id},timestamp:Date.now(),sessionId:'debug-session',runId:'pre-fix',hypothesisId:'H6'})}).catch(()=>{});
      // #endregion
      const res = await fetch(`/api/payroll/entries/${entry.id}/snapshot`, {
        credentials: "include",
      });
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'client/components/payroll-breakdown-drawer.tsx:197',message:'snapshot fetch response',data:{entryId:entry.id,status:res.status},timestamp:Date.now(),sessionId:'debug-session',runId:'pre-fix',hypothesisId:'H6'})}).catch(()=>{});
      // #endregion
      if (!res.ok) return null;
      return res.json();
    },
    enabled: !!entry?.id,
  });

  // Create override request mutation
  const createRequestMutation = useMutation({
    mutationFn: async (data: { fromAbsentDays: number; toLeaveDays: number; requestReason: string }) => {
      const res = await apiRequest("POST", "/api/payroll/override-requests", {
        payrollEntryId: entry!.id,
        fromAbsentDays: data.fromAbsentDays,
        toLeaveDays: data.toLeaveDays,
        requestReason: data.requestReason,
      });
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to create override request");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/payroll/override-requests/entry", entry?.id] });
      queryClient.invalidateQueries({ queryKey: ["/api/payroll/periods", entry?.payrollPeriodId, "entries"] });
      setRequestDialogOpen(false);
      setFromAbsentDays("");
      setToLeaveDays("");
      setRequestReason("");
      toast({
        title: "Success",
        description: "Compensation request created successfully",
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

  // Approve override request mutation
  const approveRequestMutation = useMutation({
    mutationFn: async (data: { requestId: number; approvalReason: string }) => {
      const res = await apiRequest("POST", `/api/payroll/override-requests/${data.requestId}/approve`, {
        approvalReason: data.approvalReason,
      });
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to approve override request");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/payroll/override-requests/entry", entry?.id] });
      queryClient.invalidateQueries({ queryKey: ["/api/payroll/periods", entry?.payrollPeriodId, "entries"] });
      setApproveDialogOpen(false);
      setApprovalReason("");
      setSelectedRequest(null);
      toast({
        title: "Success",
        description: "Override request approved. Payroll entry recalculated.",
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

  // Reject override request mutation
  const rejectRequestMutation = useMutation({
    mutationFn: async (data: { requestId: number; approvalReason: string }) => {
      const res = await apiRequest("POST", `/api/payroll/override-requests/${data.requestId}/reject`, {
        approvalReason: data.approvalReason,
      });
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to reject override request");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/payroll/override-requests/entry", entry?.id] });
      setRejectDialogOpen(false);
      setApprovalReason("");
      setSelectedRequest(null);
      toast({
        title: "Success",
        description: "Override request rejected",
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

  if (!entry) return null;

  const isReadOnly = entry.status === "approved" || entry.status === "paid";
  const snapshot = (computedSnapshot || entry.snapshotData || null) as PayrollSnapshot | null;
  const canRequestCompensation = isAdmin && !isReadOnly && (snapshot?.absentDays || 0) > 0;
  const pendingRequest = overrideRequests.find((r) => r.status === "pending");
  const canEditPayroll = isSuperAdmin || hasPermission("payroll", "edit");
  const workHours = Number(snapshot?.workHours || 0);
  const overtimeHours = Number(snapshot?.overtimeHours || 0);

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "pending":
        return (
          <Badge variant="outline" className="bg-[rgba(255,191,36,0.15)] text-[#fbbf24] border-[rgba(255,191,36,0.35)]">
            <Hourglass className="w-3 h-3 mr-1" />
            Pending
          </Badge>
        );
      case "approved":
        return (
          <Badge variant="outline" className="bg-[rgba(92,255,113,0.15)] text-[#7dff9a] border-[rgba(92,255,113,0.35)]">
            <CheckCircle2 className="w-3 h-3 mr-1" />
            Approved
          </Badge>
        );
      case "rejected":
        return (
          <Badge variant="outline" className="bg-[rgba(255,62,122,0.15)] text-[#ff7b9b] border-[rgba(255,62,122,0.35)]">
            <XCircle className="w-3 h-3 mr-1" />
            Rejected
          </Badge>
        );
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-2xl bg-[rgba(8,13,31,0.98)] border-l border-[rgba(38,52,83,0.6)] overflow-y-auto text-[#f9faff]">
        <SheetHeader className="border-b border-[rgba(38,52,83,0.6)] pb-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <SheetTitle className="text-xl font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>
                Payroll Breakdown
              </SheetTitle>
              <SheetDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik'" }}>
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
          {/* Employee Info */}
          <div className="bg-[rgba(14,22,42,0.6)] rounded-lg p-4 border border-[rgba(38,52,83,0.5)]">
            <div className="flex items-center gap-2 mb-3">
              <User className="w-4 h-4 text-[#c3c8d9]" />
              <h3 className="font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>Employee Information</h3>
            </div>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <p className="text-[#c3c8d9]">Employee ID</p>
                <p className="font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>
                  {entry.employee?.employeeId || entry.employeeId}
                </p>
              </div>
              <div>
                <p className="text-[#c3c8d9]">Calculation Type</p>
                <p className="font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>{entry.calculationType}</p>
              </div>
            </div>
          </div>

          {/* Attendance Summary */}
          <div className="bg-[rgba(14,22,42,0.6)] rounded-lg p-4 border border-[rgba(38,52,83,0.5)]">
            <div className="flex items-center gap-2 mb-3">
              <Calendar className="w-4 h-4 text-[#c3c8d9]" />
              <h3 className="font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>Attendance Summary</h3>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-sm text-[#c3c8d9] mb-1">Work Hours</p>
                <p className="text-lg font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>
                  {workHours.toFixed(2)} hrs
                </p>
              </div>
              <div>
                <p className="text-sm text-[#c3c8d9] mb-1">Overtime Hours</p>
                <p className="text-lg font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>
                  {overtimeHours.toFixed(2)} hrs
                </p>
              </div>
              <div>
                <p className="text-sm text-[#c3c8d9] mb-1">Absent Days</p>
                <p className="text-lg font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>
                  {snapshot?.absentDays ?? 0} days
                </p>
              </div>
              <div>
                <p className="text-sm text-[#c3c8d9] mb-1">Present Days</p>
                <p className="text-lg font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>
                  {snapshot?.presentDays ?? 0} days
                </p>
              </div>
              <div>
                <p className="text-sm text-[#c3c8d9] mb-1">Leave Days</p>
                <p className="text-lg font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>
                  {snapshot?.leaveDays ?? 0} days
                </p>
              </div>
              <div>
                <p className="text-sm text-[#c3c8d9] mb-1">Holiday Days</p>
                <p className="text-lg font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>
                  {snapshot?.holidayDays ?? 0} days
                </p>
              </div>
            </div>
          </div>

          {/* Salary Breakdown */}
          <div className="bg-[rgba(14,22,42,0.6)] rounded-lg p-4 border border-[rgba(38,52,83,0.5)]">
            <div className="flex items-center gap-2 mb-3">
              <DollarSign className="w-4 h-4 text-[#c3c8d9]" />
              <h3 className="font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>Salary Breakdown</h3>
            </div>
            <div className="space-y-3">
              {entry.calculationType === "MONTHLY" && (
                <div className="flex justify-between items-center py-2 border-b border-[rgba(38,52,83,0.5)]">
                  <span className="text-[#c3c8d9]">Base Salary</span>
                  <span className="font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>
                    {entry.currency} {entry.baseSalary.toFixed(2)}
                  </span>
                </div>
              )}
              {entry.calculationType === "HOURLY" || entry.calculationType === "EXEMPT" ? (
                <div className="flex justify-between items-center py-2 border-b border-[rgba(38,52,83,0.5)]">
                  <span className="text-[#c3c8d9]">Regular Pay</span>
                  <span className="font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>
                    {entry.currency} {entry.regularPay.toFixed(2)}
                  </span>
                </div>
              ) : null}
              {entry.overtimePay > 0 && (
                <div className="flex justify-between items-center py-2 border-b border-[rgba(38,52,83,0.5)]">
                  <span className="text-[#c3c8d9]">Overtime Pay</span>
                  <span className="font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>
                    {entry.currency} {entry.overtimePay.toFixed(2)}
                  </span>
                </div>
              )}
              {entry.medicalAllowance > 0 && (
                <div className="flex justify-between items-center py-2 border-b border-[rgba(38,52,83,0.5)]">
                  <span className="text-[#c3c8d9]">Medical Allowance</span>
                  <span className="font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>
                    {entry.currency} {entry.medicalAllowance.toFixed(2)}
                  </span>
                </div>
              )}
              {entry.transportationAllowance > 0 && (
                <div className="flex justify-between items-center py-2 border-b border-[rgba(38,52,83,0.5)]">
                  <span className="text-[#c3c8d9]">Transportation Allowance</span>
                  <span className="font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>
                    {entry.currency} {entry.transportationAllowance.toFixed(2)}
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
                <span className="font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>Gross Pay</span>
                <span className="font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>
                  {entry.currency} {entry.grossPay.toFixed(2)}
                </span>
              </div>
            </div>
          </div>

          {/* Deductions */}
          {(entry.taxDeduction > 0 || entry.loanDeduction > 0 || entry.advanceDeduction > 0) && (
            <div className="bg-[rgba(14,22,42,0.6)] rounded-lg p-4 border border-[rgba(38,52,83,0.5)]">
              <div className="flex items-center gap-2 mb-3">
                <AlertCircle className="w-4 h-4 text-[#c3c8d9]" />
                <h3 className="font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>Deductions</h3>
              </div>
              <div className="space-y-3">
                {entry.taxDeduction > 0 && (
                  <div className="flex justify-between items-center py-2 border-b border-[rgba(38,52,83,0.5)]">
                    <span className="text-[#c3c8d9]">Tax Deduction</span>
                    <span className="font-medium text-[#ff7b9b]">
                      -{entry.currency} {entry.taxDeduction.toFixed(2)}
                    </span>
                  </div>
                )}
                {entry.loanDeduction > 0 && (
                  <div className="flex justify-between items-center py-2 border-b border-[rgba(38,52,83,0.5)]">
                    <span className="text-[#c3c8d9]">Loan Deduction</span>
                    <span className="font-medium text-[#ff7b9b]">
                      -{entry.currency} {entry.loanDeduction.toFixed(2)}
                    </span>
                  </div>
                )}
                {entry.advanceDeduction > 0 && (
                  <div className="flex justify-between items-center py-2 border-b border-[rgba(38,52,83,0.5)]">
                    <span className="text-[#c3c8d9]">Advance Deduction</span>
                    <span className="font-medium text-[#ff7b9b]">
                      -{entry.currency} {entry.advanceDeduction.toFixed(2)}
                    </span>
                  </div>
                )}
                <Separator className="my-2 bg-[rgba(38,52,83,0.5)]" />
                <div className="flex justify-between items-center py-2">
                  <span className="font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>Total Deductions</span>
                  <span className="font-semibold text-[#ff7b9b]">
                    -{entry.currency}{" "}
                    {(entry.taxDeduction + entry.loanDeduction + entry.advanceDeduction).toFixed(2)}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Net Pay */}
          <div className="bg-[rgba(47,140,255,0.12)] rounded-lg p-4 border border-[rgba(47,140,255,0.35)]">
            <div className="flex justify-between items-center">
              <span className="text-lg font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>Net Pay</span>
              <span className="text-2xl font-bold text-[#7cb4ff]" style={{ fontFamily: "'Aeonik'" }}>
                {entry.currency} {entry.netPay.toFixed(2)}
              </span>
            </div>
          </div>

          {/* Compensation Requests Section */}
          <div className="bg-[rgba(14,22,42,0.6)] rounded-lg p-4 border border-[rgba(38,52,83,0.5)]">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-[#c3c8d9]" />
                <h3 className="font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>Compensation Requests</h3>
              </div>
              {canRequestCompensation && !pendingRequest && (
                <Button
                  size="sm"
                  onClick={() => {
                    setFromAbsentDays(snapshot?.absentDays?.toString() || "1");
                    setToLeaveDays("1");
                    setRequestReason("");
                    setRequestDialogOpen(true);
                  }}
                  className="bg-[rgba(8,13,31,0.7)] text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)] border border-[rgba(38,52,83,0.5)]"
                >
                  <Plus className="w-3 h-3 mr-1" />
                  Request Compensation
                </Button>
              )}
            </div>
            {overrideRequests.length === 0 ? (
              <p className="text-sm text-[#c3c8d9]">No compensation requests for this payroll entry.</p>
            ) : (
              <div className="space-y-3">
                {overrideRequests.map((request) => (
                  <div
                    key={request.id}
                    className="bg-[rgba(8,13,31,0.6)] rounded-lg p-3 border border-[rgba(38,52,83,0.5)]"
                  >
                    <div className="flex items-start justify-between mb-2">
                      <div className="flex-1">
                        <p className="text-sm font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>
                          Convert {request.fromAbsentDays} absent {request.fromAbsentDays === 1 ? "day" : "days"} to {request.toLeaveDays} paid leave {request.toLeaveDays === 1 ? "day" : "days"}
                        </p>
                        <p className="text-xs text-[#c3c8d9] mt-1">{request.requestReason}</p>
                      </div>
                      {getStatusBadge(request.status)}
                    </div>
                    {isSuperAdmin && request.status === "pending" && (
                      <div className="mt-3 pt-3 border-t border-[rgba(38,52,83,0.5)] flex gap-2">
                        <Button
                          size="sm"
                          onClick={() => {
                            setSelectedRequest(request);
                            setApprovalReason("");
                            setApproveDialogOpen(true);
                          }}
                          className="bg-[rgba(92,255,113,0.2)] text-[#c4ffd0] hover:bg-[rgba(92,255,113,0.3)] border border-[rgba(92,255,113,0.35)] flex-1"
                        >
                          <CheckCircle2 className="w-3 h-3 mr-1" />
                          Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setSelectedRequest(request);
                            setApprovalReason("");
                            setRejectDialogOpen(true);
                          }}
                          className="border-[rgba(255,62,122,0.4)] text-[#ff7b9b] hover:bg-[rgba(255,62,122,0.1)] flex-1"
                        >
                          <XCircle className="w-3 h-3 mr-1" />
                          Reject
                        </Button>
                      </div>
                    )}
                    <div className="mt-2 pt-2 border-t border-[rgba(38,52,83,0.5)]">
                      <p className="text-xs text-[#c3c8d9]">
                        Requested: {format(new Date(request.createdAt), "MMM d, yyyy 'at' h:mm a")}
                      </p>
                      {request.approvedAt && (
                        <p className="text-xs text-[#c3c8d9]">
                          {request.status === "approved" ? "Approved" : "Rejected"}:{" "}
                          {format(new Date(request.approvedAt), "MMM d, yyyy 'at' h:mm a")}
                        </p>
                      )}
                      {request.approvalReason && (
                        <p className="text-xs text-[#c3c8d9] mt-1">
                          Reason: {request.approvalReason}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Read-only Notice */}
          {isReadOnly && (
            <div className="bg-[rgba(255,191,36,0.12)] rounded-lg p-3 border border-[rgba(255,191,36,0.35)]">
              <p className="text-sm text-[#fbbf24]">
                <AlertCircle className="w-4 h-4 inline mr-1" />
                This payroll entry is {entry.status} and cannot be modified.
              </p>
            </div>
          )}

          {/* Calculation Info */}
          <div className="text-xs text-[#8a90a3] border-t border-[rgba(38,52,83,0.5)] pt-4">
            <p>Calculated: {format(new Date(entry.calculatedAt), "MMM d, yyyy 'at' h:mm a")}</p>
            {snapshot && (
              <p>Snapshot Date: {format(new Date(snapshot.snapshotDate), "MMM d, yyyy 'at' h:mm a")}</p>
            )}
          </div>
        </div>

        {/* Request Compensation Dialog */}
        <Dialog open={requestDialogOpen} onOpenChange={setRequestDialogOpen}>
          <DialogContent className="bg-[rgba(8,13,31,0.98)] border border-[rgba(38,52,83,0.6)] shadow-lg text-[#f9faff]">
            <DialogHeader>
              <DialogTitle className="text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>Request Compensation</DialogTitle>
              <DialogDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik'" }}>
                Convert absent days to paid leave days for this payroll entry
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="fromAbsentDays" className="text-[#c3c8d9]">Absent Days to Convert</Label>
                <Input
                  id="fromAbsentDays"
                  type="number"
                  min="1"
                  max={snapshot?.absentDays || 1}
                  value={fromAbsentDays}
                  onChange={(e) => setFromAbsentDays(e.target.value)}
                  className="bg-[rgba(14,22,42,0.8)] border-[rgba(38,52,83,0.6)] text-[#f9faff]"
                />
                <p className="text-xs text-[#8a90a3]">
                  Available: {snapshot?.absentDays || 0} absent days
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="toLeaveDays" className="text-[#c3c8d9]">Paid Leave Days to Add</Label>
                <Input
                  id="toLeaveDays"
                  type="number"
                  min="1"
                  value={toLeaveDays}
                  onChange={(e) => setToLeaveDays(e.target.value)}
                  className="bg-[rgba(14,22,42,0.8)] border-[rgba(38,52,83,0.6)] text-[#f9faff]"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="requestReason" className="text-[#c3c8d9]">Reason *</Label>
                <Textarea
                  id="requestReason"
                  value={requestReason}
                  onChange={(e) => setRequestReason(e.target.value)}
                  placeholder="Explain why this compensation is needed..."
                  className="bg-[rgba(14,22,42,0.8)] border-[rgba(38,52,83,0.6)] text-[#f9faff] min-h-[100px]"
                  required
                />
              </div>
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setRequestDialogOpen(false)}
                className="border-[rgba(38,52,83,0.6)] text-[#c3c8d9] hover:bg-[rgba(14,22,42,0.8)]"
              >
                Cancel
              </Button>
              <Button
                onClick={() => {
                  if (!requestReason.trim()) {
                    toast({
                      title: "Error",
                      description: "Please provide a reason for the compensation request",
                      variant: "destructive",
                    });
                    return;
                  }
                  createRequestMutation.mutate({
                    fromAbsentDays: parseInt(fromAbsentDays) || 1,
                    toLeaveDays: parseInt(toLeaveDays) || 1,
                    requestReason: requestReason.trim(),
                  });
                }}
                disabled={createRequestMutation.isPending}
                className="bg-[rgba(8,13,31,0.7)] text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)] border border-[rgba(38,52,83,0.5)]"
              >
                {createRequestMutation.isPending ? "Submitting..." : "Submit Request"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Approve Request Dialog */}
        <Dialog open={approveDialogOpen} onOpenChange={setApproveDialogOpen}>
          <DialogContent className="bg-[rgba(8,13,31,0.98)] border border-[rgba(38,52,83,0.6)] shadow-lg text-[#f9faff]">
            <DialogHeader>
              <DialogTitle className="text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>Approve Compensation Request</DialogTitle>
              <DialogDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik'" }}>
                This will recalculate the payroll entry with updated absent/leave days. Attendance records will remain unchanged.
              </DialogDescription>
            </DialogHeader>
            {selectedRequest && (
              <div className="space-y-4 py-4">
                <div className="bg-[rgba(14,22,42,0.6)] rounded-lg p-3 border border-[rgba(38,52,83,0.5)]">
                  <p className="text-sm text-[#c3c8d9] mb-1">Request Details</p>
                  <p className="text-sm font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>
                    Convert {selectedRequest.fromAbsentDays} absent {selectedRequest.fromAbsentDays === 1 ? "day" : "days"} to {selectedRequest.toLeaveDays} paid leave {selectedRequest.toLeaveDays === 1 ? "day" : "days"}
                  </p>
                  <p className="text-xs text-[#c3c8d9] mt-2">{selectedRequest.requestReason}</p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="approvalReason" className="text-[#c3c8d9]">Approval Reason *</Label>
                  <Textarea
                    id="approvalReason"
                    value={approvalReason}
                    onChange={(e) => setApprovalReason(e.target.value)}
                    placeholder="Provide a reason for approval..."
                    className="bg-[rgba(14,22,42,0.8)] border-[rgba(38,52,83,0.6)] text-[#f9faff] min-h-[100px]"
                    required
                  />
                </div>
              </div>
            )}
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setApproveDialogOpen(false)}
                className="border-[rgba(38,52,83,0.6)] text-[#c3c8d9] hover:bg-[rgba(14,22,42,0.8)]"
              >
                Cancel
              </Button>
              <Button
                onClick={() => {
                  if (!approvalReason.trim()) {
                    toast({
                      title: "Error",
                      description: "Please provide an approval reason",
                      variant: "destructive",
                    });
                    return;
                  }
                  if (selectedRequest) {
                    approveRequestMutation.mutate({
                      requestId: selectedRequest.id,
                      approvalReason: approvalReason.trim(),
                    });
                  }
                }}
                disabled={approveRequestMutation.isPending || !selectedRequest}
                className="bg-[rgba(92,255,113,0.2)] text-[#c4ffd0] hover:bg-[rgba(92,255,113,0.3)] border border-[rgba(92,255,113,0.35)]"
              >
                {approveRequestMutation.isPending ? "Approving..." : "Approve Request"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Reject Request Dialog */}
        <Dialog open={rejectDialogOpen} onOpenChange={setRejectDialogOpen}>
          <DialogContent className="bg-[rgba(8,13,31,0.98)] border border-[rgba(38,52,83,0.6)] shadow-lg text-[#f9faff]">
            <DialogHeader>
              <DialogTitle className="text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>Reject Compensation Request</DialogTitle>
              <DialogDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik'" }}>
                This will reject the compensation request. The payroll entry will remain unchanged.
              </DialogDescription>
            </DialogHeader>
            {selectedRequest && (
              <div className="space-y-4 py-4">
                <div className="bg-[rgba(14,22,42,0.6)] rounded-lg p-3 border border-[rgba(38,52,83,0.5)]">
                  <p className="text-sm text-[#c3c8d9] mb-1">Request Details</p>
                  <p className="text-sm font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>
                    Convert {selectedRequest.fromAbsentDays} absent {selectedRequest.fromAbsentDays === 1 ? "day" : "days"} to {selectedRequest.toLeaveDays} paid leave {selectedRequest.toLeaveDays === 1 ? "day" : "days"}
                  </p>
                  <p className="text-xs text-[#c3c8d9] mt-2">{selectedRequest.requestReason}</p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="rejectionReason" className="text-[#c3c8d9]">Rejection Reason *</Label>
                  <Textarea
                    id="rejectionReason"
                    value={approvalReason}
                    onChange={(e) => setApprovalReason(e.target.value)}
                    placeholder="Provide a reason for rejection..."
                    className="bg-[rgba(14,22,42,0.8)] border-[rgba(38,52,83,0.6)] text-[#f9faff] min-h-[100px]"
                    required
                  />
                </div>
              </div>
            )}
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setRejectDialogOpen(false)}
                className="border-[rgba(38,52,83,0.6)] text-[#c3c8d9] hover:bg-[rgba(14,22,42,0.8)]"
              >
                Cancel
              </Button>
              <Button
                onClick={() => {
                  if (!approvalReason.trim()) {
                    toast({
                      title: "Error",
                      description: "Please provide a rejection reason",
                      variant: "destructive",
                    });
                    return;
                  }
                  if (selectedRequest) {
                    rejectRequestMutation.mutate({
                      requestId: selectedRequest.id,
                      approvalReason: approvalReason.trim(),
                    });
                  }
                }}
                disabled={rejectRequestMutation.isPending || !selectedRequest}
                className="bg-[rgba(255,62,122,0.2)] text-[#ff7b9b] hover:bg-[rgba(255,62,122,0.3)] border border-[rgba(255,62,122,0.35)]"
              >
                {rejectRequestMutation.isPending ? "Rejecting..." : "Reject Request"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        {/* Edit Payroll Entry Dialog */}
        <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
          <DialogContent className="bg-[rgba(8,13,31,0.98)] border border-[rgba(38,52,83,0.6)] shadow-[0_20px_60px_rgba(0,0,0,0.45)] text-[#f9faff]">
            <DialogHeader>
              <DialogTitle className="text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>Edit Payroll Entry</DialogTitle>
              <DialogDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik'" }}>
                Update payroll amounts for this employee
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik'" }}>Gross Pay</Label>
                <Input
                  value={editForm.grossPay}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, grossPay: e.target.value }))}
                  className="bg-[rgba(14,22,42,0.8)] border-[rgba(38,52,83,0.6)] text-[#f9faff]"
                />
              </div>
              <div className="space-y-2">
                <Label className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik'" }}>Tax Deduction</Label>
                <Input
                  value={editForm.taxDeduction}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, taxDeduction: e.target.value }))}
                  className="bg-[rgba(14,22,42,0.8)] border-[rgba(38,52,83,0.6)] text-[#f9faff]"
                />
              </div>
              <div className="space-y-2">
                <Label className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik'" }}>Loan Deduction</Label>
                <Input
                  value={editForm.loanDeduction}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, loanDeduction: e.target.value }))}
                  className="bg-[rgba(14,22,42,0.8)] border-[rgba(38,52,83,0.6)] text-[#f9faff]"
                />
              </div>
              <div className="space-y-2">
                <Label className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik'" }}>Advance Deduction</Label>
                <Input
                  value={editForm.advanceDeduction}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, advanceDeduction: e.target.value }))}
                  className="bg-[rgba(14,22,42,0.8)] border-[rgba(38,52,83,0.6)] text-[#f9faff]"
                />
              </div>
              <div className="space-y-2">
                <Label className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik'" }}>Notes (Optional)</Label>
                <Input
                  value={editForm.notes}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, notes: e.target.value }))}
                  className="bg-[rgba(14,22,42,0.8)] border-[rgba(38,52,83,0.6)] text-[#f9faff]"
                />
              </div>
              <div className="text-sm text-[#8a90a3]" style={{ fontFamily: "'Aeonik'" }}>
                Net Pay Preview: {entry.currency}{" "}
                {Math.max(
                  0,
                  (Number(editForm.grossPay) || 0)
                    - (Number(editForm.taxDeduction) || 0)
                    - (Number(editForm.loanDeduction) || 0)
                    - (Number(editForm.advanceDeduction) || 0)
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

