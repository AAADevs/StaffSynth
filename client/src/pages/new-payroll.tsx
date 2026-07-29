import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { usePermissions } from "@/hooks/usePermissions";
import { apiRequest } from "@/lib/queryClient";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Plus,
  Calculator,
  CheckCircle2,
  Lock,
  Calendar,
  Users,
  FileText,
  PauseCircle,
  PlayCircle,
  Download,
  Trash2,
  ChevronDown,
  ChevronRight,
  Building2,
  Wallet,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { format, endOfMonth, startOfMonth } from "date-fns";
import { PayrollBreakdownDrawer } from "@/components/payroll-breakdown-drawer";
import PayrollTabs from "@/components/payroll/PayrollTabs";
import { DeleteConfirmDialog } from "@/components/delete-confirm-dialog";
import type { Department } from "@/types/department";

const MONTHS = [
  { val: "01", name: "January" },
  { val: "02", name: "February" },
  { val: "03", name: "March" },
  { val: "04", name: "April" },
  { val: "05", name: "May" },
  { val: "06", name: "June" },
  { val: "07", name: "July" },
  { val: "08", name: "August" },
  { val: "09", name: "September" },
  { val: "10", name: "October" },
  { val: "11", name: "November" },
  { val: "12", name: "December" },
];

function formatPayrollAmount(value: number) {
  return Number(value || 0).toLocaleString("en-PK", {
    maximumFractionDigits: 0,
  });
}

function formatRs(value: number) {
  return `Rs ${formatPayrollAmount(value)}`;
}

function monthBounds(year: string, month: string) {
  const base = new Date(Number(year), Number(month) - 1, 1);
  return {
    periodStart: format(startOfMonth(base), "yyyy-MM-dd"),
    periodEnd: format(endOfMonth(base), "yyyy-MM-dd"),
  };
}

function formatPeriodLabel(periodStart: string, periodEnd: string) {
  const start = new Date(periodStart);
  const end = new Date(periodEnd);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return "Invalid period";
  }
  const isFullMonth =
    start.getFullYear() === end.getFullYear() &&
    start.getMonth() === end.getMonth() &&
    start.getDate() === 1 &&
    end.getDate() === endOfMonth(start).getDate();
  if (isFullMonth) {
    return format(start, "MMM yyyy");
  }
  return `${format(start, "MMM d")} - ${format(end, "MMM d, yyyy")}`;
}

function getInitials(firstName?: string, lastName?: string) {
  return `${firstName?.[0] ?? ""}${lastName?.[0] ?? ""}`.toUpperCase() || "EE";
}

interface PayrollPeriod {
  id: number;
  companyId: string;
  departmentId: string | null;
  department?: {
    id: string;
    name: string | null;
  } | null;
  periodStart: string;
  periodEnd: string;
  status: "draft" | "processing" | "approved" | "locked";
  approvedAt: string | null;
  approvedBy: string | null;
  lockedAt: string | null;
  lockedBy: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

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
  onHold?: boolean;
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

export default function Payroll() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { hasPermission } = usePermissions();
  const [, setLocation] = useLocation();
  const now = new Date();
  const [createPeriodOpen, setCreatePeriodOpen] = useState(false);
  const [selectedPeriodId, setSelectedPeriodId] = useState<number | null>(null);
  const [periodYear, setPeriodYear] = useState(String(now.getFullYear()));
  const [periodMonth, setPeriodMonth] = useState(
    String(now.getMonth() + 1).padStart(2, "0"),
  );
  const [departmentId, setDepartmentId] = useState("");
  const [notes, setNotes] = useState("");
  const [breakdownDrawerOpen, setBreakdownDrawerOpen] = useState(false);
  const [selectedEntry, setSelectedEntry] = useState<PayrollEntry | null>(null);
  const [approveConfirmOpen, setApproveConfirmOpen] = useState(false);
  const [overviewModalOpen, setOverviewModalOpen] = useState(false);
  const [periodToDelete, setPeriodToDelete] = useState<PayrollPeriod | null>(
    null,
  );
  const [collapsedDepartments, setCollapsedDepartments] = useState<Set<string>>(
    () => new Set(),
  );

  const periodYears = Array.from({ length: 5 }, (_, i) =>
    String(now.getFullYear() - i),
  );

  // Fetch departments for period creation
  const { data: departments = [] } = useQuery<Department[]>({
    queryKey: ["/api/departments"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/departments");
      if (!res.ok) throw new Error("Failed to fetch departments");
      return res.json();
    },
  });

  const activeDepartments = departments.filter((d) => d.isActive !== false);

  // Fetch payroll periods
  const { data: periods = [], isLoading: periodsLoading } = useQuery<
    PayrollPeriod[]
  >({
    queryKey: ["/api/payroll/periods"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/payroll/periods");
      if (!res.ok) throw new Error("Failed to fetch payroll periods");
      return res.json();
    },
  });

  // Fetch payroll entries for selected period
  const { data: entries = [], isLoading: entriesLoading } = useQuery<
    PayrollEntry[]
  >({
    queryKey: ["/api/payroll/periods", selectedPeriodId, "entries"],
    queryFn: async () => {
      if (!selectedPeriodId) return [];
      const res = await apiRequest(
        "GET",
        `/api/payroll/periods/${selectedPeriodId}/entries`,
      );
      if (!res.ok) throw new Error("Failed to fetch payroll entries");
      return res.json();
    },
    enabled: !!selectedPeriodId,
  });

  // Create period mutation
  const createPeriodMutation = useMutation({
    mutationFn: async (data: {
      periodStart: string;
      periodEnd: string;
      departmentId: string;
      notes?: string;
    }) => {
      const res = await apiRequest("POST", "/api/payroll/periods", data);
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to create payroll period");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/payroll/periods"] });
      setCreatePeriodOpen(false);
      setPeriodYear(String(new Date().getFullYear()));
      setPeriodMonth(String(new Date().getMonth() + 1).padStart(2, "0"));
      setDepartmentId("");
      setNotes("");
      toast({
        title: "Success",
        description: "Payroll period created successfully",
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

  // Calculate payroll mutation
  const calculatePayrollMutation = useMutation({
    mutationFn: async (periodId: number) => {
      const res = await apiRequest(
        "POST",
        `/api/payroll/periods/${periodId}/calculate`,
      );
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to calculate payroll");
      }
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/payroll/periods"] });
      queryClient.invalidateQueries({
        queryKey: ["/api/payroll/periods", data.periodId, "entries"],
      });
      setSelectedPeriodId(data.periodId);
      setOverviewModalOpen(true);
      toast({
        title: "Payroll ready for review",
        description: `${data.entriesCalculated} entries calculated. Review the overview, then approve or hold employees.`,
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

  // Approve payroll mutation
  const approvePayrollMutation = useMutation({
    mutationFn: async (periodId: number) => {
      const res = await apiRequest(
        "PATCH",
        `/api/payroll/periods/${periodId}/approve`,
      );
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to approve payroll");
      }
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/payroll/periods"] });
      queryClient.invalidateQueries({
        queryKey: ["/api/payroll/periods", data.periodId, "entries"],
      });
      setApproveConfirmOpen(false);
      setOverviewModalOpen(false);
      const heldNote =
        data.entriesHeld > 0 ? ` (${data.entriesHeld} held/excluded)` : "";
      toast({
        title: "Payroll approved",
        description: `${data.entriesApproved} entries approved${heldNote}`,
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

  const holdEntryMutation = useMutation({
    mutationFn: async (data: { entryId: number; onHold: boolean }) => {
      const res = await apiRequest(
        "PATCH",
        `/api/payroll/entries/${data.entryId}/hold`,
        { onHold: data.onHold },
      );
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to update hold status");
      }
      return res.json();
    },
    onSuccess: (entry: PayrollEntry) => {
      queryClient.invalidateQueries({
        queryKey: ["/api/payroll/periods", selectedPeriodId, "entries"],
      });
      toast({
        title: "Success",
        description: entry.onHold
          ? "Employee held/excluded from this payroll run"
          : "Employee released back into this payroll run",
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

  const exportPaymentFile = async (periodId: number) => {
    try {
      const res = await apiRequest(
        "GET",
        `/api/payroll/periods/${periodId}/payment-export`,
      );
      if (!res.ok) {
        const error = await res.json().catch(() => ({}));
        throw new Error(error.error || "Failed to export payment file");
      }
      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition") || "";
      const match = disposition.match(/filename="([^"]+)"/);
      const filename = match?.[1] || `payroll-payment-${periodId}.csv`;
      const missingBank = Number(res.headers.get("X-Payment-Missing-Bank") || 0);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      toast({
        title: "Payment file downloaded",
        description:
          missingBank > 0
            ? `CSV exported. ${missingBank} row(s) are missing bank details.`
            : "Bank transfer CSV exported successfully.",
      });
    } catch (error) {
      toast({
        title: "Error",
        description:
          error instanceof Error ? error.message : "Failed to export payment file",
        variant: "destructive",
      });
    }
  };

  // Lock payroll mutation
  const lockPayrollMutation = useMutation({
    mutationFn: async (periodId: number) => {
      const res = await apiRequest(
        "PATCH",
        `/api/payroll/periods/${periodId}/lock`,
      );
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || error.message || "Failed to lock payroll");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/payroll/periods"] });
      toast({
        title: "Success",
        description:
          "Payroll period locked successfully. This action is irreversible.",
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

  const deletePeriodMutation = useMutation({
    mutationFn: async (periodId: number) => {
      const res = await apiRequest(
        "DELETE",
        `/api/payroll/periods/${periodId}`,
      );
      if (!res.ok) {
        const error = await res.json();
        throw new Error(
          error.message || error.error || "Failed to delete payroll period",
        );
      }
      return res.json();
    },
    onSuccess: (_data, periodId) => {
      queryClient.invalidateQueries({ queryKey: ["/api/payroll/periods"] });
      if (selectedPeriodId === periodId) {
        setSelectedPeriodId(null);
      }
      setPeriodToDelete(null);
      toast({
        title: "Deleted",
        description: "Payroll period deleted successfully",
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

  const openDeleteConfirm = (period: PayrollPeriod) => {
    setPeriodToDelete(period);
  };

  const toggleDepartment = (departmentKey: string) => {
    setCollapsedDepartments((prev) => {
      const next = new Set(prev);
      if (next.has(departmentKey)) next.delete(departmentKey);
      else next.add(departmentKey);
      return next;
    });
  };

  const handleCreatePeriod = () => {
    if (!departmentId) {
      toast({
        title: "Error",
        description: "Please select a department",
        variant: "destructive",
      });
      return;
    }
    if (!periodYear || !periodMonth) {
      toast({
        title: "Error",
        description: "Please select month and year",
        variant: "destructive",
      });
      return;
    }
    const { periodStart, periodEnd } = monthBounds(periodYear, periodMonth);
    createPeriodMutation.mutate({
      periodStart,
      periodEnd,
      departmentId,
      notes: notes || undefined,
    });
  };

  const getStatusBadge = (status: string) => {
    const styleMap: Record<string, string> = {
      draft:
        "border-[rgba(255,191,36,0.4)] text-[#fbbf24] bg-[rgba(255,191,36,0.12)]",
      processing:
        "border-[rgba(47,140,255,0.4)] text-[#7cb4ff] bg-[rgba(47,140,255,0.12)]",
      approved:
        "border-[rgba(92,255,113,0.4)] text-[#c4ffd0] bg-[rgba(92,255,113,0.12)]",
      locked:
        "border-[rgba(178,76,255,0.4)] text-[#d7b7ff] bg-[rgba(178,76,255,0.12)]",
      paid: "border-[rgba(92,255,113,0.4)] text-[#c4ffd0] bg-[rgba(92,255,113,0.12)]",
    };
    return (
      <Badge
        variant="outline"
        className={`relative border text-xs font-semibold uppercase tracking-wide shadow-[inset_0_0_10px_rgba(255,255,255,0.08)] ${styleMap[status] || "border-[rgba(38,52,83,0.3)] text-[#c3c8d9] bg-[rgba(8,13,31,0.4)]"}`}
        style={{ fontFamily: "'Aeonik', sans-serif" }}
      >
        {status.toUpperCase()}
      </Badge>
    );
  };

  const payableEntries = entries.filter((entry) => !entry.onHold);
  const heldCount = entries.length - payableEntries.length;
  const totalGrossPay = payableEntries.reduce(
    (sum, entry) => sum + (entry.grossPay || 0),
    0,
  );
  const totalNetPay = payableEntries.reduce(
    (sum, entry) => sum + (entry.netPay || 0),
    0,
  );
  const totalDeductions = payableEntries.reduce(
    (sum, entry) =>
      sum + (entry.taxDeduction + entry.loanDeduction + entry.advanceDeduction),
    0,
  );
  const selectedPeriod = periods.find((p) => p.id === selectedPeriodId);
  const canApproveOrHold =
    hasPermission("payroll", "approve") || hasPermission("payroll", "edit");
  const canEditPayroll = hasPermission("payroll", "edit");

  const canToggleHold =
    canApproveOrHold &&
    (selectedPeriod?.status === "draft" ||
      selectedPeriod?.status === "processing" ||
      selectedPeriod?.status === "approved");
  const isReviewMode =
    selectedPeriod?.status === "processing" && entries.length > 0;

  const periodsByDepartment = useMemo(() => {
    const groups = new Map<
      string,
      { key: string; name: string; periods: PayrollPeriod[] }
    >();

    for (const period of periods) {
      const key = String(
        period.departmentId || period.department?.id || "__all__",
      );
      const name = period.department?.name || "All departments";
      const existing = groups.get(key);
      if (existing) {
        existing.periods.push(period);
      } else {
        groups.set(key, { key, name, periods: [period] });
      }
    }

    return Array.from(groups.values()).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
  }, [periods]);

  const periodStats = useMemo(() => {
    const needsAction = periods.filter(
      (p) => p.status === "draft" || p.status === "processing",
    ).length;
    const completed = periods.filter(
      (p) => p.status === "approved" || p.status === "locked",
    ).length;
    return {
      total: periods.length,
      departments: periodsByDepartment.length,
      needsAction,
      completed,
    };
  }, [periods, periodsByDepartment]);

  const renderPeriodActions = (period: PayrollPeriod) => (
    <div className="flex items-center gap-2 flex-wrap justify-end">
      {period.status === "draft" && canEditPayroll && (
        <PurpleLiquidButton
          onClick={(e) => {
            e.stopPropagation();
            calculatePayrollMutation.mutate(period.id);
          }}
          disabled={calculatePayrollMutation.isPending}
          icon={Calculator}
          iconSize={14}
          height={34}
          borderRadius={10}
          className="disabled:opacity-50 disabled:cursor-not-allowed"
        >
          Calculate
        </PurpleLiquidButton>
      )}
      {period.status === "processing" && (
        <PurpleLiquidButton
          onClick={(e) => {
            e.stopPropagation();
            setSelectedPeriodId(period.id);
            setOverviewModalOpen(true);
          }}
          icon={FileText}
          iconSize={14}
          height={34}
          borderRadius={10}
        >
          Review
        </PurpleLiquidButton>
      )}
      {(period.status === "approved" || period.status === "locked") && (
        <PurpleLiquidButton
          onClick={(e) => {
            e.stopPropagation();
            setLocation(`/payroll/periods/${period.id}`);
          }}
          icon={FileText}
          iconSize={14}
          height={34}
          borderRadius={10}
        >
          Entries
        </PurpleLiquidButton>
      )}
      {period.status === "approved" && (
        <>
          <button
            type="button"
            title="Payment CSV"
            onClick={(e) => {
              e.stopPropagation();
              exportPaymentFile(period.id);
            }}
            className="relative w-[34px] h-[34px] rounded-full bg-transparent overflow-hidden hover:opacity-80 transition-opacity shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] flex items-center justify-center"
          >
            <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] rounded-full" />
            <Download className="w-4 h-4 text-[#c3c8d9] relative z-10" />
          </button>
          <button
            type="button"
            title="Lock period"
            onClick={(e) => {
              e.stopPropagation();
              lockPayrollMutation.mutate(period.id);
            }}
            disabled={lockPayrollMutation.isPending}
            className="relative w-[34px] h-[34px] rounded-full bg-transparent overflow-hidden hover:opacity-80 transition-opacity shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] flex items-center justify-center disabled:opacity-50"
          >
            <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] rounded-full" />
            <Lock className="w-4 h-4 text-[#c3c8d9] relative z-10" />
          </button>
        </>
      )}
      {period.status === "locked" && (
        <button
          type="button"
          title="Payment CSV"
          onClick={(e) => {
            e.stopPropagation();
            exportPaymentFile(period.id);
          }}
          className="relative w-[34px] h-[34px] rounded-full bg-transparent overflow-hidden hover:opacity-80 transition-opacity shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] flex items-center justify-center"
        >
          <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] rounded-full" />
          <Download className="w-4 h-4 text-[#c3c8d9] relative z-10" />
        </button>
      )}
      <button
        type="button"
        title="Delete period"
        onClick={(e) => {
          e.stopPropagation();
          openDeleteConfirm(period);
        }}
        disabled={deletePeriodMutation.isPending}
        className="relative w-[34px] h-[34px] rounded-full bg-transparent overflow-hidden hover:opacity-80 transition-opacity shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] flex items-center justify-center disabled:opacity-50"
      >
        <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] rounded-full" />
        <div className="absolute inset-0 bg-[rgba(255,62,122,0.1)] rounded-full" />
        <Trash2 className="w-4 h-4 text-[#ff3e7a] relative z-10" />
      </button>
    </div>
  );

  return (
    <div
      className="relative w-full max-w-none"
      style={{ fontFamily: "'Aeonik', sans-serif" }}
    >
      <PayrollTabs activeTab="payroll" />

      <div className="relative bg-[rgba(8,13,31,0.6)] rounded-[16px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] overflow-hidden px-[25px] pb-6">
        <div className="absolute bg-[rgba(178,76,255,0.08)] blur-[100px] filter left-[-120px] rounded-full w-[400px] h-[400px] top-[80px] pointer-events-none" />
        <div className="absolute bg-[rgba(47,140,255,0.08)] blur-[100px] filter right-[-80px] rounded-full w-[320px] h-[320px] top-[200px] pointer-events-none" />

        <div className="relative pt-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            <div className="rounded-[12px] border border-[rgba(38,52,83,0.4)] bg-[rgba(14,22,42,0.5)] p-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-[10px] bg-[rgba(47,140,255,0.15)] flex items-center justify-center">
                  <Calendar className="w-5 h-5 text-[#2f8cff]" />
                </div>
                <div>
                  <p className="text-[12px] text-[#c3c8d9]">Periods</p>
                  <p className="text-[20px] text-[#f9faff] font-medium">
                    {periodStats.total}
                  </p>
                </div>
              </div>
            </div>
            <div className="rounded-[12px] border border-[rgba(38,52,83,0.4)] bg-[rgba(14,22,42,0.5)] p-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-[10px] bg-[rgba(178,76,255,0.15)] flex items-center justify-center">
                  <Building2 className="w-5 h-5 text-[#b24cff]" />
                </div>
                <div>
                  <p className="text-[12px] text-[#c3c8d9]">Departments</p>
                  <p className="text-[20px] text-[#f9faff] font-medium">
                    {periodStats.departments}
                  </p>
                </div>
              </div>
            </div>
            <div className="rounded-[12px] border border-[rgba(38,52,83,0.4)] bg-[rgba(14,22,42,0.5)] p-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-[10px] bg-[rgba(255,191,36,0.15)] flex items-center justify-center">
                  <FileText className="w-5 h-5 text-[#fbbf24]" />
                </div>
                <div>
                  <p className="text-[12px] text-[#c3c8d9]">Needs action</p>
                  <p className="text-[20px] text-[#f9faff] font-medium">
                    {periodStats.needsAction}
                  </p>
                </div>
              </div>
            </div>
            <div className="rounded-[12px] border border-[rgba(38,52,83,0.4)] bg-[rgba(14,22,42,0.5)] p-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-[10px] bg-[rgba(34,197,94,0.15)] flex items-center justify-center">
                  <Wallet className="w-5 h-5 text-[#22c55e]" />
                </div>
                <div>
                  <p className="text-[12px] text-[#c3c8d9]">Approved / locked</p>
                  <p className="text-[20px] text-[#f9faff] font-medium">
                    {periodStats.completed}
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
            <div>
              <h3 className="text-[16px] text-[#f9faff]">Payroll Periods</h3>
              <p className="text-[13px] text-[#c3c8d9] mt-0.5">
                Run payroll by department and month
              </p>
            </div>
            <PurpleLiquidButton
              onClick={() => setCreatePeriodOpen(true)}
              icon={Plus}
              iconSize={16}
              height={36}
              borderRadius={14}
            >
              Create Period
            </PurpleLiquidButton>
          </div>

          {periodsLoading ? (
            <div className="rounded-[12px] border border-[rgba(38,52,83,0.4)] bg-[rgba(14,22,42,0.4)] p-10 text-center text-[#c3c8d9] text-sm">
              Loading periods...
            </div>
          ) : periods.length === 0 ? (
            <div className="rounded-[12px] border border-[rgba(38,52,83,0.4)] bg-[rgba(14,22,42,0.4)] px-6 py-16 text-center">
              <Calendar className="w-12 h-12 mx-auto mb-3 text-[#c3c8d9] opacity-40" />
              <p className="text-[#f9faff] text-[15px] font-medium mb-1">
                No payroll periods yet
              </p>
              <p className="text-[#c3c8d9] text-[13px] mb-5 opacity-80">
                Create a department month to start calculating payroll.
              </p>
              <PurpleLiquidButton
                onClick={() => setCreatePeriodOpen(true)}
                icon={Plus}
                iconSize={16}
                height={40}
                borderRadius={14}
              >
                Create Period
              </PurpleLiquidButton>
            </div>
          ) : (
            <div className="space-y-3">
              {periodsByDepartment.map((group) => {
                const isExpanded = !collapsedDepartments.has(group.key);
                const draftCount = group.periods.filter(
                  (p) => p.status === "draft",
                ).length;
                const reviewCount = group.periods.filter(
                  (p) => p.status === "processing",
                ).length;
                return (
                  <div
                    key={group.key}
                    className="relative overflow-hidden rounded-[14px] border border-[rgba(38,52,83,0.4)] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1)]"
                    style={{ backgroundColor: "rgba(8,13,31,0.25)" }}
                  >
                    <div className="absolute bg-[rgba(178,76,255,0.35)] blur-[100px] w-[140px] h-[140px] -left-8 -top-10 rounded-full pointer-events-none" />
                    <div className="absolute bg-[rgba(47,140,255,0.25)] blur-[100px] w-[180px] h-[100px] right-0 top-8 rounded-full pointer-events-none" />
                    <div className="absolute inset-0 bg-[rgba(14,22,42,0.55)] rounded-[14px] pointer-events-none" />

                    <button
                      type="button"
                      onClick={() => toggleDepartment(group.key)}
                      className="relative w-full flex items-center justify-between gap-4 px-5 py-4 text-left hover:bg-[rgba(8,13,31,0.2)] transition-colors"
                    >
                      <div className="flex items-center gap-4 min-w-0">
                        <div className="w-11 h-11 rounded-[12px] bg-[rgba(47,140,255,0.15)] border border-[rgba(47,140,255,0.2)] flex items-center justify-center shrink-0">
                          <Users className="w-5 h-5 text-[#2f8cff]" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[18px] leading-6 text-[#f9faff] font-medium truncate">
                            {group.name}
                          </p>
                          <p className="text-[12px] text-[#8a90a3] mt-0.5">
                            {group.periods.length} period
                            {group.periods.length === 1 ? "" : "s"}
                            {draftCount > 0 ? ` · ${draftCount} draft` : ""}
                            {reviewCount > 0
                              ? ` · ${reviewCount} in review`
                              : ""}
                          </p>
                        </div>
                      </div>
                      {isExpanded ? (
                        <ChevronDown className="w-5 h-5 text-[#c3c8d9] shrink-0" />
                      ) : (
                        <ChevronRight className="w-5 h-5 text-[#c3c8d9] shrink-0" />
                      )}
                    </button>

                    {isExpanded && (
                      <div className="relative border-t border-[rgba(38,52,83,0.35)] px-3 pb-3 pt-2 space-y-2">
                        {group.periods.map((period) => (
                          <div
                            key={period.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => {
                              if (period.status === "processing") {
                                setSelectedPeriodId(period.id);
                                setOverviewModalOpen(true);
                                return;
                              }
                              if (
                                period.status === "approved" ||
                                period.status === "locked"
                              ) {
                                setLocation(`/payroll/periods/${period.id}`);
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                (e.currentTarget as HTMLElement).click();
                              }
                            }}
                            className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between rounded-[12px] bg-[rgba(8,13,31,0.45)] border border-[rgba(38,52,83,0.4)] px-4 py-3.5 hover:border-[rgba(47,140,255,0.4)] hover:bg-[rgba(8,13,31,0.6)] transition-colors cursor-pointer"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-10 h-10 rounded-[10px] bg-[rgba(14,22,42,0.8)] border border-[rgba(38,52,83,0.5)] flex items-center justify-center shrink-0">
                                <Calendar className="w-4 h-4 text-[#7cb4ff]" />
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2.5 flex-wrap">
                                  <p className="text-[15px] text-[#f9faff] font-medium whitespace-nowrap">
                                    {formatPeriodLabel(
                                      period.periodStart,
                                      period.periodEnd,
                                    )}
                                  </p>
                                  {getStatusBadge(period.status)}
                                </div>
                                <p className="text-[12px] text-[#8a90a3] mt-1">
                                  Created{" "}
                                  {format(
                                    new Date(period.createdAt),
                                    "MMM d, yyyy",
                                  )}
                                </p>
                              </div>
                            </div>
                            <div
                              onClick={(e) => e.stopPropagation()}
                              onKeyDown={(e) => e.stopPropagation()}
                            >
                              {renderPeriodActions(period)}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

        {/* Review overview modal */}
        <Dialog
          open={overviewModalOpen && !!selectedPeriod && isReviewMode}
          onOpenChange={(open) => {
            setOverviewModalOpen(open);
          }}
        >
          <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto bg-[rgba(8,13,31,0.98)] border border-[rgba(38,52,83,0.6)] shadow-[0_20px_60px_rgba(0,0,0,0.45)]">
            {selectedPeriod && (
              <>
                <DialogHeader>
                  <Badge
                    variant="outline"
                    className="mb-2 w-fit border-[rgba(47,140,255,0.4)] text-[#7cb4ff] bg-[rgba(47,140,255,0.12)] text-xs uppercase"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                    Awaiting review
                  </Badge>
                  <DialogTitle
                    className="text-xl text-[#f9faff]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                    Payroll Overview
                  </DialogTitle>
                  <DialogDescription
                    className="text-[#c3c8d9]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                    {selectedPeriod.department?.name
                      ? `${selectedPeriod.department.name} · `
                      : ""}
                    {formatPeriodLabel(
                      selectedPeriod.periodStart,
                      selectedPeriod.periodEnd,
                    )}
                    . Review totals and employees
                    {canApproveOrHold
                      ? ", then approve or hold anyone who should be excluded."
                      : ". You have view-only access — ask HR/Admin with approve permission to approve or hold."}
                  </DialogDescription>
                </DialogHeader>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {canEditPayroll && (
                    <PurpleLiquidButton
                      onClick={() =>
                        calculatePayrollMutation.mutate(selectedPeriod.id)
                      }
                      disabled={calculatePayrollMutation.isPending}
                      icon={Calculator}
                      iconSize={14}
                      height={36}
                      borderRadius={10}
                      className="disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {calculatePayrollMutation.isPending
                        ? "Recalculating..."
                        : "Recalculate"}
                    </PurpleLiquidButton>
                  )}
                  {canApproveOrHold && (
                    <PurpleLiquidButton
                      onClick={() => setApproveConfirmOpen(true)}
                      disabled={
                        approvePayrollMutation.isPending ||
                        payableEntries.length === 0
                      }
                      icon={CheckCircle2}
                      iconSize={14}
                      height={36}
                      borderRadius={10}
                      variant="green"
                      className="disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      Approve Payroll
                    </PurpleLiquidButton>
                  )}
                </div>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 py-2">
                  <div className="rounded-[12px] border border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.55)] p-4">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-[10px] bg-[rgba(47,140,255,0.15)] flex items-center justify-center">
                        <Users className="w-4 h-4 text-[#2f8cff]" />
                      </div>
                      <div>
                        <p className="text-[12px] text-[#c3c8d9]">Employees</p>
                        <p className="text-[18px] font-medium text-[#f9faff]">
                          {entries.length}
                        </p>
                        <p className="text-[11px] text-[#8a90a3]">
                          {payableEntries.length} payable
                          {heldCount > 0 ? ` · ${heldCount} held` : ""}
                        </p>
                      </div>
                    </div>
                  </div>
                  <div className="rounded-[12px] border border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.55)] p-4">
                    <p className="text-[12px] text-[#c3c8d9] mb-1">Gross</p>
                    <p className="text-[18px] font-medium text-[#f9faff] tabular-nums">
                      {formatPayrollAmount(totalGrossPay)}
                    </p>
                  </div>
                  <div className="rounded-[12px] border border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.55)] p-4">
                    <p className="text-[12px] text-[#c3c8d9] mb-1">Deductions</p>
                    <p className="text-[18px] font-medium text-[#ff7bd4] tabular-nums">
                      {formatPayrollAmount(totalDeductions)}
                    </p>
                  </div>
                  <div className="rounded-[12px] border border-[rgba(47,140,255,0.35)] bg-[rgba(47,140,255,0.1)] p-4">
                    <p className="text-[12px] text-[#7cb4ff] mb-1">Net payable</p>
                    <p className="text-[18px] font-medium text-[#2f8cff] tabular-nums">
                      {formatRs(totalNetPay)}
                    </p>
                  </div>
                </div>

                <div className="rounded-[12px] border border-[rgba(38,52,83,0.45)] overflow-hidden">
                  <div className="px-4 py-3 border-b border-[rgba(38,52,83,0.35)] bg-[rgba(8,13,31,0.4)]">
                    <p className="text-sm font-semibold text-[#f9faff]">
                      Payroll Entries
                    </p>
                    <p className="text-xs text-[#8a90a3]">
                      Open a row for breakdown, or hold to exclude from approve
                      {heldCount > 0 ? ` · ${heldCount} held` : ""}
                    </p>
                  </div>
                  {entriesLoading ? (
                    <div className="p-8 text-center text-[#c3c8d9] text-sm">
                      Loading entries...
                    </div>
                  ) : entries.length === 0 ? (
                    <div className="p-8 text-center text-[#c3c8d9] text-sm">
                      No payroll entries found.
                    </div>
                  ) : (
                    <div className="divide-y divide-[rgba(38,52,83,0.3)] max-h-[40vh] overflow-y-auto">
                      <div className="hidden md:grid grid-cols-[minmax(160px,1.5fr)_90px_100px_110px_110px_90px] gap-3 px-4 py-2.5 text-[11px] uppercase tracking-wide text-[#8a90a3] sticky top-0 bg-[rgba(8,13,31,0.95)] z-10">
                        <span>Employee</span>
                        <span className="text-right">Gross</span>
                        <span className="text-right">Tax / Ded.</span>
                        <span className="text-right">Net</span>
                        <span>Status</span>
                        <span className="text-right">Action</span>
                      </div>
                      {entries.map((entry) => (
                        <div
                          key={entry.id}
                          role="button"
                          tabIndex={0}
                          className={`grid grid-cols-1 md:grid-cols-[minmax(160px,1.5fr)_90px_100px_110px_110px_90px] gap-3 items-center px-4 py-3 hover:bg-[rgba(8,13,31,0.4)] cursor-pointer transition-colors ${
                            entry.onHold ? "opacity-60" : ""
                          }`}
                          onClick={() => {
                            setSelectedEntry(entry);
                            setBreakdownDrawerOpen(true);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setSelectedEntry(entry);
                              setBreakdownDrawerOpen(true);
                            }
                          }}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#2f8cff] to-[#b24cff] flex items-center justify-center text-white text-[10px] font-semibold shrink-0">
                              {getInitials(
                                entry.employee?.firstName,
                                entry.employee?.lastName,
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="text-[13px] text-[#f9faff] font-medium truncate">
                                {entry.employee
                                  ? `${entry.employee.firstName} ${entry.employee.lastName}`
                                  : `Employee ${entry.employeeId}`}
                              </p>
                              <p className="text-[11px] text-[#8a90a3]">
                                {entry.calculationType}
                              </p>
                            </div>
                          </div>
                          <p className="text-[13px] text-[#f9faff] font-semibold tabular-nums md:text-right">
                            {formatPayrollAmount(entry.grossPay)}
                          </p>
                          <p className="text-[13px] text-[#ff7bd4] tabular-nums md:text-right">
                            {formatPayrollAmount(
                              entry.taxDeduction +
                                entry.loanDeduction +
                                entry.advanceDeduction,
                            )}
                          </p>
                          <p className="text-[13px] text-[#2f8cff] font-semibold tabular-nums md:text-right">
                            {formatRs(entry.netPay)}
                          </p>
                          <div>
                            {entry.onHold ? (
                              <Badge
                                variant="outline"
                                className="border-[rgba(255,191,36,0.4)] text-[#fbbf24] bg-[rgba(255,191,36,0.12)] text-[10px] font-semibold uppercase"
                              >
                                Held
                              </Badge>
                            ) : (
                              getStatusBadge(entry.status)
                            )}
                          </div>
                          <div
                            className="md:text-right"
                            onClick={(e) => e.stopPropagation()}
                            onKeyDown={(e) => e.stopPropagation()}
                          >
                            {canToggleHold && entry.status !== "paid" && (
                              <PurpleLiquidButton
                                onClick={() =>
                                  holdEntryMutation.mutate({
                                    entryId: entry.id,
                                    onHold: !entry.onHold,
                                  })
                                }
                                disabled={holdEntryMutation.isPending}
                                icon={entry.onHold ? PlayCircle : PauseCircle}
                                iconSize={12}
                                height={30}
                                borderRadius={10}
                                className="disabled:opacity-50 disabled:cursor-not-allowed"
                              >
                                {entry.onHold ? "Release" : "Hold"}
                              </PurpleLiquidButton>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </DialogContent>
        </Dialog>

        {/* Create Period Dialog */}
        <Dialog open={createPeriodOpen} onOpenChange={setCreatePeriodOpen}>
          <DialogContent className="bg-[rgba(8,13,31,0.95)] border border-[rgba(38,52,83,0.6)] shadow-[0_20px_60px_rgba(0,0,0,0.45)]">
            <DialogHeader>
              <DialogTitle
                className="text-[#f9faff]"
                style={{ fontFamily: "'Aeonik', sans-serif" }}
              >
                Create Payroll Period
              </DialogTitle>
              <DialogDescription
                className="text-[#c3c8d9]"
                style={{ fontFamily: "'Aeonik', sans-serif" }}
              >
                Choose a department and payroll month. Each department runs its
                own draft → calculate → approve → lock cycle.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label
                  className="text-[#c3c8d9]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                >
                  Department
                </Label>
                <Select value={departmentId} onValueChange={setDepartmentId}>
                  <SelectTrigger className="w-full h-10 rounded-md border border-[rgba(38,52,83,0.6)] bg-[rgba(14,22,42,0.8)] text-[#f9faff]">
                    <SelectValue placeholder="Select department" />
                  </SelectTrigger>
                  <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                    {activeDepartments.length === 0 ? (
                      <SelectItem
                        value="__none"
                        disabled
                        className="text-[#c3c8d9]"
                      >
                        No active departments
                      </SelectItem>
                    ) : (
                      activeDepartments.map((dept) => (
                        <SelectItem
                          key={String(dept.id)}
                          value={String(dept.id)}
                          className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]"
                        >
                          {dept.name}
                        </SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label
                    className="text-[#c3c8d9]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                    Month
                  </Label>
                  <Select value={periodMonth} onValueChange={setPeriodMonth}>
                    <SelectTrigger className="w-full h-10 rounded-md border border-[rgba(38,52,83,0.6)] bg-[rgba(14,22,42,0.8)] text-[#f9faff]">
                      <SelectValue placeholder="Month" />
                    </SelectTrigger>
                    <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                      {MONTHS.map((month) => (
                        <SelectItem
                          key={month.val}
                          value={month.val}
                          className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]"
                        >
                          {month.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label
                    className="text-[#c3c8d9]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                    Year
                  </Label>
                  <Select value={periodYear} onValueChange={setPeriodYear}>
                    <SelectTrigger className="w-full h-10 rounded-md border border-[rgba(38,52,83,0.6)] bg-[rgba(14,22,42,0.8)] text-[#f9faff]">
                      <SelectValue placeholder="Year" />
                    </SelectTrigger>
                    <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                      {periodYears.map((year) => (
                        <SelectItem
                          key={year}
                          value={year}
                          className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]"
                        >
                          {year}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-2">
                <Label
                  htmlFor="notes"
                  className="text-[#c3c8d9]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                >
                  Notes (Optional)
                </Label>
                <Input
                  id="notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Add any notes about this period"
                  className="bg-[rgba(14,22,42,0.8)] border-[rgba(38,52,83,0.6)] text-[#f9faff]"
                />
              </div>
            </div>
            <DialogFooter>
              <PurpleLiquidButton
                onClick={() => setCreatePeriodOpen(false)}
                height={36}
                borderRadius={10}
                className="disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Cancel
              </PurpleLiquidButton>
              <PurpleLiquidButton
                onClick={handleCreatePeriod}
                disabled={createPeriodMutation.isPending}
                height={36}
                borderRadius={10}
                className="disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {createPeriodMutation.isPending
                  ? "Creating..."
                  : "Create Period"}
              </PurpleLiquidButton>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Approve confirmation — only after reviewing overview */}
        <Dialog open={approveConfirmOpen} onOpenChange={setApproveConfirmOpen}>
          <DialogContent className="bg-[rgba(8,13,31,0.95)] border border-[rgba(38,52,83,0.6)] shadow-[0_20px_60px_rgba(0,0,0,0.45)]">
            <DialogHeader>
              <DialogTitle
                className="text-[#f9faff]"
                style={{ fontFamily: "'Aeonik', sans-serif" }}
              >
                Approve payroll?
              </DialogTitle>
              <DialogDescription
                className="text-[#c3c8d9]"
                style={{ fontFamily: "'Aeonik', sans-serif" }}
              >
                This locks attendance for this department and marks payable
                entries as approved. Held employees will stay excluded.
              </DialogDescription>
            </DialogHeader>
            {selectedPeriod && (
              <div className="rounded-lg border border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.6)] p-4 space-y-2 text-sm">
                {selectedPeriod.department?.name && (
                  <div className="flex justify-between text-[#c3c8d9]">
                    <span>Department</span>
                    <span className="text-[#f9faff]">
                      {selectedPeriod.department.name}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-[#c3c8d9]">
                  <span>Period</span>
                  <span className="text-[#f9faff]">
                    {formatPeriodLabel(
                      selectedPeriod.periodStart,
                      selectedPeriod.periodEnd,
                    )}
                  </span>
                </div>
                <div className="flex justify-between text-[#c3c8d9]">
                  <span>Payable employees</span>
                  <span className="text-[#f9faff]">{payableEntries.length}</span>
                </div>
                {heldCount > 0 && (
                  <div className="flex justify-between text-[#c3c8d9]">
                    <span>Held / excluded</span>
                    <span className="text-[#fbbf24]">{heldCount}</span>
                  </div>
                )}
                <div className="flex justify-between text-[#c3c8d9] border-t border-[rgba(38,52,83,0.4)] pt-2">
                  <span>Net payable</span>
                  <span className="text-[#2f8cff] font-semibold tabular-nums">
                    {formatRs(totalNetPay)}
                  </span>
                </div>
              </div>
            )}
            <DialogFooter>
              <PurpleLiquidButton
                onClick={() => setApproveConfirmOpen(false)}
                height={36}
                borderRadius={10}
              >
                Keep reviewing
              </PurpleLiquidButton>
              <PurpleLiquidButton
                onClick={() => {
                  if (selectedPeriodId) {
                    approvePayrollMutation.mutate(selectedPeriodId);
                  }
                }}
                disabled={approvePayrollMutation.isPending}
                icon={CheckCircle2}
                iconSize={14}
                height={36}
                borderRadius={10}
                variant="green"
                className="disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {approvePayrollMutation.isPending
                  ? "Approving..."
                  : "Confirm approve"}
              </PurpleLiquidButton>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <DeleteConfirmDialog
          open={!!periodToDelete}
          onOpenChange={(open) => {
            if (!open) setPeriodToDelete(null);
          }}
          onConfirm={() => {
            if (periodToDelete) {
              deletePeriodMutation.mutate(periodToDelete.id);
            }
          }}
          title="Delete payroll period?"
          description={
            periodToDelete?.status === "approved" ||
            periodToDelete?.status === "locked"
              ? "This permanently removes the period and its entries, and unlocks attendance locked by this period."
              : "This permanently removes the period and its calculated entries."
          }
          itemName={
            periodToDelete
              ? [
                  periodToDelete.department?.name,
                  formatPeriodLabel(
                    periodToDelete.periodStart,
                    periodToDelete.periodEnd,
                  ),
                ]
                  .filter(Boolean)
                  .join(" · ")
              : undefined
          }
          confirmDisabled={deletePeriodMutation.isPending}
          confirmLabel={
            deletePeriodMutation.isPending ? "Deleting..." : "Delete"
          }
        />

        {/* Payroll Breakdown Drawer */}
        {selectedPeriodId && periods.find((p) => p.id === selectedPeriodId) && (
          <PayrollBreakdownDrawer
            open={breakdownDrawerOpen}
            onOpenChange={setBreakdownDrawerOpen}
            entry={selectedEntry}
            periodStart={
              periods.find((p) => p.id === selectedPeriodId)?.periodStart
            }
            periodEnd={
              periods.find((p) => p.id === selectedPeriodId)?.periodEnd
            }
          />
        )}
    </div>
  );
}
