import { useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  Search,
  MoreHorizontal,
  User,
  History,
  CalendarDays,
  Wallet,
  Palmtree,
  Banknote,
  FileText,
  ScrollText,
  RotateCcw,
  Trash2,
  ClipboardList,
  X,
  Download,
  Loader2,
  UserX,
  ExternalLink,
  type LucideIcon,
} from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogClose,
  DialogContent,
} from "@/components/ui/dialog";
import { DeleteConfirmDialog } from "@/components/delete-confirm-dialog";
import { EmployeeOffboardExportDialog } from "@/components/employee-offboard-export-dialog";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { usePermissions } from "@/hooks/usePermissions";
import type { EmployeeWithDepartment } from "@/types";
import {
  getEmployeeStatusBadgeStyles,
  getEmployeeStatusLabel,
} from "@/lib/employee-status-styles";
import { cn } from "@/lib/utils";

type DisabledEmployee = EmployeeWithDepartment & {
  offboardedAt?: string | Date | null;
  dataRetentionUntil?: string | null;
  dataRetentionUntilLabel?: string | null;
  retentionDays?: number;
  offboarding?: {
    reasonForLeaving?: string;
    lastWorkingDay?: string | Date;
    noticePeriod?: string | null;
    effectiveTerminationDate?: string | Date | null;
    exitType?: string | null;
    rehireEligible?: boolean;
    hrRemarks?: string | null;
    lastSalary?: number | string | null;
    pendingSalary?: number | string | null;
    leaveEncashment?: number | string | null;
    bonus?: number | string | null;
    overtime?: number | string | null;
    deductions?: number | string | null;
    loanRecovery?: number | string | null;
    finalSettlementAmount?: number | string | null;
    paymentMethod?: string | null;
    settlementDate?: string | Date | null;
    reportingManagerClearance?: string;
    hrClearance?: string;
    itClearance?: string;
    financeClearance?: string;
    administrationClearance?: string;
  } | null;
};

function formatDate(value?: string | Date | null) {
  if (!value) return "—";
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString();
}

function formatMoney(value?: number | string | null) {
  if (value === null || value === undefined || value === "") return "—";
  const num = typeof value === "number" ? value : Number(value);
  if (Number.isNaN(num)) return "—";
  return num.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

function photoSrc(photoUrl?: string | null) {
  if (!photoUrl) return null;
  if (photoUrl.startsWith("data:") || photoUrl.startsWith("http") || photoUrl.startsWith("/")) {
    return photoUrl;
  }
  return `/uploads/${photoUrl}`;
}

function NeonStatusBadge({ status }: { status?: string | null }) {
  const styles = getEmployeeStatusBadgeStyles(status);
  return (
    <div className="relative h-[30px] overflow-hidden rounded-full bg-transparent shadow-[inset_0_0_10px_rgba(255,255,255,0.1)]">
      <div
        className="absolute inset-0 rounded-full"
        style={{
          padding: "1px",
          background:
            "linear-gradient(-45deg, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0.15) 25%, rgba(255,255,255,0.05) 50%, rgba(255,255,255,0.15) 75%, rgba(255,255,255,0.4) 100%)",
          WebkitMask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
          WebkitMaskComposite: "xor",
          mask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
          maskComposite: "exclude",
          pointerEvents: "none",
        }}
      />
      <div className={`absolute inset-0 ${styles.blur} blur-lg opacity-[0.857] rounded-full`} />
      <div
        className={`relative ${styles.bg} flex items-center justify-center px-[15px] h-full rounded-full whitespace-nowrap z-10`}
      >
        <p className={`text-[12px] leading-[16px] ${styles.text}`}>{getEmployeeStatusLabel(status)}</p>
      </div>
    </div>
  );
}

function NeonDialogShell({
  children,
  widthClass = "max-w-[580px]",
  className,
}: {
  children: ReactNode;
  widthClass?: string;
  className?: string;
}) {
  return (
    <DialogContent
      className={cn(
        widthClass,
        "p-0 bg-transparent border-0 shadow-none [&>button]:hidden overflow-hidden",
      )}
    >
      <div
        className={cn(
          "relative bg-gradient-to-b from-[rgba(5,8,20,0)] to-[#050814] to-[59.679%] w-full rounded-[14px] overflow-hidden",
          className,
        )}
      >
        <div className="absolute inset-0 bg-[rgba(8,13,31,0.72)] rounded-[14px]" />
        <div className="absolute bg-[rgba(47,140,255,0.14)] blur-[100px] filter right-[-50px] bottom-[-90px] rounded-full size-[240px] pointer-events-none" />
        <div className="absolute bg-[rgba(178,76,255,0.12)] blur-[100px] filter left-[-70px] top-[-50px] rounded-full size-[200px] pointer-events-none" />
        <DialogClose className="absolute right-4 top-4 w-8 h-8 rounded-full bg-[rgba(14,22,42,0.85)] border border-[rgba(38,52,83,0.45)] flex items-center justify-center text-[#c3c8d9] hover:text-[#f9faff] hover:border-[rgba(47,140,255,0.4)] transition-colors z-20">
          <X className="w-4 h-4" />
        </DialogClose>
        <div className="relative px-7 sm:px-8 pt-7 sm:pt-8 pb-7 sm:pb-8 pr-14 sm:pr-[4.5rem]">
          {children}
        </div>
      </div>
    </DialogContent>
  );
}

function DialogHeaderBlock({
  icon: Icon,
  iconClass,
  iconWrapClass,
  title,
  subtitle,
}: {
  icon: LucideIcon;
  iconClass: string;
  iconWrapClass: string;
  title: string;
  subtitle?: string;
}) {
  return (
    <div className="flex items-start gap-3.5 mb-6">
      <div
        className={cn(
          "w-11 h-11 rounded-[12px] flex items-center justify-center shrink-0 border",
          iconWrapClass,
        )}
      >
        <Icon className={cn("w-5 h-5", iconClass)} />
      </div>
      <div className="min-w-0 pt-0.5">
        <h2 className="text-[22px] leading-7 text-[#f9faff] font-medium">{title}</h2>
        {subtitle ? (
          <p className="text-[13px] leading-5 text-[#8a90a3] mt-0.5 truncate">{subtitle}</p>
        ) : null}
      </div>
    </div>
  );
}

function GlassField({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-[12px] bg-[rgba(14,22,42,0.55)] border border-[rgba(38,52,83,0.35)] px-3.5 py-3 min-w-0">
      <p className="text-[10px] leading-4 text-[#8a90a3] uppercase tracking-[0.08em] mb-1.5">
        {label}
      </p>
      <p className="text-[14px] leading-5 text-[#f9faff] break-words">{value}</p>
    </div>
  );
}

function ArchiveMenuItem({
  icon: Icon,
  label,
  iconClass,
  wrapClass,
  onClick,
  destructive,
}: {
  icon: LucideIcon;
  label: string;
  iconClass: string;
  wrapClass: string;
  onClick: () => void;
  destructive?: boolean;
}) {
  return (
    <DropdownMenuItem
      className={cn(
        "cursor-pointer rounded-[10px] px-2 py-2 gap-2.5 focus:text-[#f9faff]",
        destructive
          ? "focus:bg-[rgba(255,62,122,0.12)]"
          : "focus:bg-[rgba(47,140,255,0.12)]",
      )}
      onClick={onClick}
    >
      <span
        className={cn(
          "w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0 border",
          wrapClass,
        )}
      >
        <Icon className={cn("h-3.5 w-3.5", iconClass)} />
      </span>
      <span className="text-[13px] leading-4">{label}</span>
    </DropdownMenuItem>
  );
}

function EmployeeAvatar({
  employee,
  size = 30,
}: {
  employee: Pick<DisabledEmployee, "firstName" | "lastName" | "photoUrl">;
  size?: number;
}) {
  const src = photoSrc(employee.photoUrl);
  const initials = `${employee.firstName?.[0] ?? ""}${employee.lastName?.[0] ?? ""}` || "EE";
  return (
    <div
      className="rounded-full bg-white overflow-hidden flex-shrink-0"
      style={{ width: size, height: size }}
    >
      {src ? (
        <img
          src={src}
          alt={`${employee.firstName} ${employee.lastName}`}
          className="w-full h-full object-cover"
          onError={(e) => {
            (e.target as HTMLImageElement).style.display = "none";
          }}
        />
      ) : (
        <div className="w-full h-full bg-gradient-to-br from-[#2f8cff] to-[#b24cff] flex items-center justify-center text-white text-xs font-semibold">
          {initials}
        </div>
      )}
    </div>
  );
}

function ClearancePill({ label, value }: { label: string; value?: string | null }) {
  const normalized = String(value || "").toLowerCase();
  const cleared = normalized === "cleared" || normalized === "yes" || normalized === "approved";
  const pending = !value || normalized === "pending" || normalized === "no";
  return (
    <div className="flex items-center justify-between gap-3 rounded-[10px] bg-[rgba(14,22,42,0.45)] border border-[rgba(38,52,83,0.3)] px-3 py-2.5">
      <span className="text-[12px] text-[#c3c8d9]">{label}</span>
      <span
        className={cn(
          "text-[11px] font-medium px-2 py-0.5 rounded-full",
          cleared && "bg-[rgba(92,255,113,0.15)] text-[#c4ffd0]",
          pending && "bg-[rgba(255,201,74,0.12)] text-[#ffd966]",
          !cleared && !pending && "bg-[rgba(47,140,255,0.12)] text-[#8fc4ff]",
        )}
      >
        {value || "Pending"}
      </span>
    </div>
  );
}

export default function DisabledEmployees() {
  const [searchTerm, setSearchTerm] = useState("");
  const [profileEmployee, setProfileEmployee] = useState<DisabledEmployee | null>(null);
  const [profileTab, setProfileTab] = useState<"profile" | "history">("profile");
  const [settlementEmployee, setSettlementEmployee] = useState<DisabledEmployee | null>(null);
  const [documentsEmployee, setDocumentsEmployee] = useState<DisabledEmployee | null>(null);
  const [restoreEmployee, setRestoreEmployee] = useState<DisabledEmployee | null>(null);
  const [deleteEmployee, setDeleteEmployee] = useState<DisabledEmployee | null>(null);
  const [exportEmployee, setExportEmployee] = useState<DisabledEmployee | null>(null);
  const [payrollEmployee, setPayrollEmployee] = useState<DisabledEmployee | null>(null);
  const [payrollYear, setPayrollYear] = useState(String(new Date().getFullYear()));
  const [downloadingPayslipId, setDownloadingPayslipId] = useState<string | null>(null);
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { user } = useAuth();
  const { hasPermission } = usePermissions();

  const canEdit = hasPermission("employees", "edit");
  const canDelete = hasPermission("employees", "delete");
  const isSuperAdmin = String(user?.role ?? "").toLowerCase().replace(/[\s-]/g, "_") === "super_admin";

  const { data: employees = [], isLoading } = useQuery<DisabledEmployee[]>({
    queryKey: ["/api/employees/disabled"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/employees/disabled");
      if (!res.ok) return [];
      return res.json();
    },
  });

  const restoreMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/employees/${id}/restore`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || body.error || "Failed to restore employee");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/employees/disabled"] });
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      queryClient.invalidateQueries({ queryKey: ["/api/stats"] });
      setRestoreEmployee(null);
      toast({ title: "Employee restored", description: "They are operational again." });
    },
    onError: (error: Error) => {
      toast({ title: "Restore failed", description: error.message, variant: "destructive" });
    },
  });

  const permanentDeleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("DELETE", `/api/employees/${id}/permanent`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || body.error || "Failed to permanently delete employee");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/employees/disabled"] });
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      setDeleteEmployee(null);
      toast({
        title: "Employee permanently deleted",
        description: "All related records for this employee were hard-deleted from the server.",
      });
    },
    onError: (error: Error) => {
      toast({ title: "Delete failed", description: error.message, variant: "destructive" });
    },
  });

  const filtered = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    if (!term) return employees;
    return employees.filter((employee) => {
      const name = `${employee.firstName || ""} ${employee.lastName || ""}`.toLowerCase();
      return (
        name.includes(term) ||
        String(employee.employeeId || "").toLowerCase().includes(term) ||
        String(employee.email || "").toLowerCase().includes(term)
      );
    });
  }, [employees, searchTerm]);

  const openAttendanceHistory = (employeeId: string) => {
    setLocation(`/attendance?employeeId=${employeeId}`);
  };

  const openLeaveHistory = (employeeId: string) => {
    setLocation(`/leave-management?employeeId=${employeeId}`);
  };

  const openAuditLog = (employeeId: string) => {
    setLocation(`/reports?employee=${employeeId}&mode=attendance`);
  };

  const { data: payrollHistory, isLoading: payrollHistoryLoading } = useQuery<{
    summary: { totalGross: number; totalDeductions: number; totalNetPay: number };
    history: Array<{
      id: string;
      month: number;
      year: number;
      grossSalary?: number | string | null;
      netSalary?: number | string | null;
      status?: string | null;
      period?: { periodStart?: string; periodEnd?: string } | null;
    }>;
  }>({
    queryKey: ["/api/payroll/employee", payrollEmployee?.id, payrollYear],
    enabled: !!payrollEmployee,
    queryFn: async () => {
      const res = await apiRequest(
        "GET",
        `/api/payroll/employee?employeeId=${payrollEmployee!.id}&year=${payrollYear}`,
      );
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || body.error || "Failed to load payroll history");
      }
      return res.json();
    },
  });

  const downloadPayslip = async (payrollId: string) => {
    setDownloadingPayslipId(payrollId);
    try {
      const res = await fetch(`/api/payroll/payslips/${payrollId}/pdf`);
      if (!res.ok) throw new Error("Failed to generate PDF");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `salary-slip-${payrollId}.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
    } catch (error) {
      toast({
        title: "Download failed",
        description: error instanceof Error ? error.message : "Could not download payslip",
        variant: "destructive",
      });
    } finally {
      setDownloadingPayslipId(null);
    }
  };

  return (
    <div className="relative w-full" style={{ fontFamily: "'Aeonik', sans-serif" }}>
      <div className="relative bg-[rgba(8,13,31,0.6)] rounded-[16px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] overflow-hidden px-[25px]">
        <div className="absolute bg-[rgba(178,76,255,0.1)] blur-[100px] filter left-[-179px] rounded-full w-[461px] h-[461px] top-[116px] pointer-events-none" />
        <div className="absolute bg-[rgba(47,140,255,0.08)] blur-[100px] filter right-[-120px] rounded-full w-[360px] h-[360px] top-[-40px] pointer-events-none" />

        <div className="relative px-2 pt-4 pb-4">
          <h2 className="text-[16px] leading-[24px] text-[#f9faff] mb-1">Disabled Employees</h2>
          <p className="text-[12px] text-[#8a90a3] mb-4">
            Offboarded records are kept for 30 days, then permanently deleted. Use Export / Email
            Records to save CSV and PDF copies before that date.
          </p>

          <div className="flex items-center justify-between gap-4">
            <div className="relative bg-[rgba(14,22,42,0.6)] h-[36px] rounded-[10px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] flex-1 max-w-[827px]">
              <div className="absolute left-[15px] top-1/2 -translate-y-1/2 w-5 h-5">
                <Search className="w-5 h-5 text-[rgba(195,200,217,0.5)]" />
              </div>
              <Input
                placeholder="Search disabled employees..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="absolute inset-0 bg-transparent border-0 pl-[45px] pr-4 text-[14px] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)] focus-visible:ring-0 focus-visible:ring-offset-0"
                data-testid="input-search-disabled-employees"
              />
            </div>
            <p className="text-[13px] text-[#8a90a3] shrink-0 hidden sm:block">
              {filtered.length} archived
            </p>
          </div>
        </div>

        <div className="relative px-2 pb-6">
          <div className="relative rounded-[14px] overflow-hidden min-h-[420px]">
            {isLoading ? (
              <div className="space-y-3 p-6">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Skeleton key={i} className="h-11 w-full bg-[rgba(14,22,42,0.8)]" />
                ))}
              </div>
            ) : filtered.length > 0 ? (
              <>
                <div className="relative bg-[#080d1f] h-[64px] overflow-hidden rounded-t-[14px]">
                  <div className="absolute inset-0 bg-[rgba(14,22,42,0.6)]" />
                  <div className="absolute bg-[rgba(178,76,255,0.4)] blur-[100px] filter left-[-19px] rounded-[10px] w-[137px] h-[137px] top-[55.5px]" />
                  <div className="absolute bg-[rgba(47,140,255,0.4)] blur-[100px] filter h-[92px] left-[806px] rounded-[10px] top-[-74px] w-[376px]" />
                  <div className="relative flex items-center h-full px-[20px] gap-4">
                    <p className="text-[16px] leading-[24px] text-[#c3c8d9] font-medium flex-[1] min-w-0">
                      ID
                    </p>
                    <p className="text-[16px] leading-[24px] text-[#c3c8d9] font-medium flex-[2] min-w-0">
                      Employee
                    </p>
                    <p className="text-[16px] leading-[24px] text-[#c3c8d9] font-medium flex-[1.4] min-w-0 hidden md:block">
                      Department
                    </p>
                    <p className="text-[16px] leading-[24px] text-[#c3c8d9] font-medium flex-[1.4] min-w-0 hidden lg:block">
                      Reason
                    </p>
                    <p className="text-[16px] leading-[24px] text-[#c3c8d9] font-medium flex-[1] min-w-0 hidden xl:block">
                      Last Day
                    </p>
                    <p className="text-[16px] leading-[24px] text-[#c3c8d9] font-medium flex-[1] min-w-0 hidden xl:block">
                      Offboarded
                    </p>
                    <p className="text-[16px] leading-[24px] text-[#c3c8d9] font-medium flex-[1] min-w-0">
                      Status
                    </p>
                    <p className="text-[16px] leading-[24px] text-[#c3c8d9] font-medium flex-[0.7] min-w-0 text-right">
                      Actions
                    </p>
                  </div>
                </div>

                <div className="relative max-h-[600px] overflow-y-auto">
                  {filtered.map((employee, index) => {
                    const isAlternate = index % 2 === 1;
                    const canRestore = canEdit;

                    return (
                      <div
                        key={String(employee.id)}
                        className={`relative min-h-[52px] overflow-hidden flex items-center px-[20px] gap-4 py-2 ${
                          isAlternate ? "bg-[rgba(20,27,43,0.7)]" : "bg-[rgba(38,52,83,0.7)]"
                        }`}
                        data-testid={`row-disabled-employee-${employee.id}`}
                      >
                        <p className="text-[14px] leading-[24px] text-[#f9faff] truncate flex-[1] min-w-0">
                          {employee.employeeId}
                        </p>

                        <div className="flex items-center gap-3 flex-[2] min-w-0">
                          <EmployeeAvatar employee={employee} size={30} />
                          <button
                            type="button"
                            onClick={() => {
                              setProfileTab("profile");
                              setProfileEmployee(employee);
                            }}
                            className="text-[14px] leading-[24px] text-[#f9faff] hover:text-[#c3c8d9] transition-colors text-left truncate flex-1 min-w-0"
                          >
                            {employee.firstName} {employee.lastName}
                          </button>
                        </div>

                        <p className="text-[14px] leading-[24px] text-[#f9faff] truncate flex-[1.4] min-w-0 hidden md:block">
                          {employee.department?.name || "—"}
                        </p>
                        <p className="text-[14px] leading-[24px] text-[#c3c8d9] truncate flex-[1.4] min-w-0 hidden lg:block">
                          {employee.offboarding?.reasonForLeaving || "—"}
                        </p>
                        <p className="text-[14px] leading-[24px] text-[#c3c8d9] truncate flex-[1] min-w-0 hidden xl:block">
                          {formatDate(employee.offboarding?.lastWorkingDay)}
                        </p>
                        <p className="text-[14px] leading-[24px] text-[#c3c8d9] truncate flex-[1] min-w-0 hidden xl:block">
                          {formatDate(employee.offboardedAt)}
                        </p>

                        <div className="flex-[1] min-w-0 flex items-center">
                          <NeonStatusBadge status={employee.status} />
                        </div>

                        <div className="flex-[0.7] min-w-0 flex items-center justify-end">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 w-8 p-0 rounded-full text-[#c3c8d9] hover:text-[#f9faff] hover:bg-[rgba(47,140,255,0.12)] border border-transparent hover:border-[rgba(38,52,83,0.5)]"
                                data-testid={`button-archive-actions-${employee.id}`}
                              >
                                <MoreHorizontal className="h-4 w-4" />
                                <span className="sr-only">Open archive actions</span>
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent
                              align="end"
                              sideOffset={8}
                              className="w-[248px] p-1.5 rounded-[14px] bg-[rgba(8,13,31,0.96)] border border-[rgba(38,52,83,0.55)] text-[#f9faff] shadow-[0_20px_50px_-12px_rgba(0,0,0,0.55),0_0_0_1px_rgba(47,140,255,0.06)] backdrop-blur-xl"
                            >
                              <DropdownMenuLabel className="px-2.5 py-1.5 text-[10px] uppercase tracking-[0.1em] text-[#8a90a3] font-medium">
                                Records
                              </DropdownMenuLabel>
                              <ArchiveMenuItem
                                icon={User}
                                label="View Profile"
                                iconClass="text-[#8fc4ff]"
                                wrapClass="bg-[rgba(47,140,255,0.12)] border-[rgba(47,140,255,0.2)]"
                                onClick={() => {
                                  setProfileTab("profile");
                                  setProfileEmployee(employee);
                                }}
                              />
                              <ArchiveMenuItem
                                icon={History}
                                label="Employment History"
                                iconClass="text-[#d08cff]"
                                wrapClass="bg-[rgba(178,76,255,0.12)] border-[rgba(178,76,255,0.2)]"
                                onClick={() => {
                                  setProfileTab("history");
                                  setProfileEmployee(employee);
                                }}
                              />
                              <ArchiveMenuItem
                                icon={CalendarDays}
                                label="Attendance History"
                                iconClass="text-[#60a5fa]"
                                wrapClass="bg-[rgba(47,140,255,0.1)] border-[rgba(47,140,255,0.18)]"
                                onClick={() => openAttendanceHistory(String(employee.id))}
                              />
                              <ArchiveMenuItem
                                icon={Wallet}
                                label="Payroll History"
                                iconClass="text-[#c4ffd0]"
                                wrapClass="bg-[rgba(92,255,113,0.1)] border-[rgba(92,255,113,0.18)]"
                                onClick={() => setPayrollEmployee(employee)}
                              />
                              <ArchiveMenuItem
                                icon={Palmtree}
                                label="Leave History"
                                iconClass="text-[#ffd966]"
                                wrapClass="bg-[rgba(255,201,74,0.1)] border-[rgba(255,201,74,0.18)]"
                                onClick={() => openLeaveHistory(String(employee.id))}
                              />
                              <ArchiveMenuItem
                                icon={Banknote}
                                label="Loan History"
                                iconClass="text-[#ff9fbc]"
                                wrapClass="bg-[rgba(255,62,122,0.1)] border-[rgba(255,62,122,0.18)]"
                                onClick={() => setLocation(`/payroll/loans?employee=${employee.id}`)}
                              />
                              <ArchiveMenuItem
                                icon={FileText}
                                label="Documents"
                                iconClass="text-[#c3c8d9]"
                                wrapClass="bg-[rgba(195,200,217,0.08)] border-[rgba(195,200,217,0.14)]"
                                onClick={() => setDocumentsEmployee(employee)}
                              />
                              <ArchiveMenuItem
                                icon={ClipboardList}
                                label="Settlement Details"
                                iconClass="text-[#76b4ff]"
                                wrapClass="bg-[rgba(47,140,255,0.1)] border-[rgba(47,140,255,0.18)]"
                                onClick={() => setSettlementEmployee(employee)}
                              />
                              <ArchiveMenuItem
                                icon={ScrollText}
                                label="Audit Log"
                                iconClass="text-[#c3c8d9]"
                                wrapClass="bg-[rgba(195,200,217,0.08)] border-[rgba(195,200,217,0.14)]"
                                onClick={() => openAuditLog(String(employee.id))}
                              />
                              {canEdit && (
                                <ArchiveMenuItem
                                  icon={Download}
                                  label="Export / Email Records"
                                  iconClass="text-[#fbbf24]"
                                  wrapClass="bg-[rgba(251,191,36,0.12)] border-[rgba(251,191,36,0.22)]"
                                  onClick={() => setExportEmployee(employee)}
                                />
                              )}
                              {(canRestore || (canDelete && isSuperAdmin)) && (
                                <>
                                  <DropdownMenuSeparator className="my-1.5 bg-[rgba(38,52,83,0.55)]" />
                                  <DropdownMenuLabel className="px-2.5 py-1.5 text-[10px] uppercase tracking-[0.1em] text-[#8a90a3] font-medium">
                                    Archive
                                  </DropdownMenuLabel>
                                </>
                              )}
                              {canRestore && (
                                <ArchiveMenuItem
                                  icon={RotateCcw}
                                  label="Restore Employee"
                                  iconClass="text-[#5cff71]"
                                  wrapClass="bg-[rgba(92,255,113,0.12)] border-[rgba(92,255,113,0.22)]"
                                  onClick={() => setRestoreEmployee(employee)}
                                />
                              )}
                              {canDelete && isSuperAdmin && (
                                <ArchiveMenuItem
                                  icon={Trash2}
                                  label="Permanent Delete"
                                  iconClass="text-[#ff3e7a]"
                                  wrapClass="bg-[rgba(255,62,122,0.12)] border-[rgba(255,62,122,0.22)]"
                                  onClick={() => setDeleteEmployee(employee)}
                                  destructive
                                />
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="text-center py-16">
                <div className="w-14 h-14 rounded-full bg-[rgba(14,22,42,0.8)] border border-[rgba(38,52,83,0.45)] mx-auto mb-4 flex items-center justify-center">
                  <UserX className="h-6 w-6 text-[#8a90a3]" />
                </div>
                <p className="text-[14px] text-[#c3c8d9] mb-1">
                  {searchTerm ? "No matching disabled employees" : "No offboarded employees yet"}
                </p>
                <p className="text-[12px] text-[#8a90a3]">
                  {searchTerm
                    ? "Try a different name, ID, or email"
                    : "Archived staff will appear here after offboarding"}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Profile / employment history */}
      <Dialog
        open={!!profileEmployee}
        onOpenChange={(open) => {
          if (!open) {
            setProfileEmployee(null);
            setProfileTab("profile");
          }
        }}
      >
        <NeonDialogShell widthClass="max-w-[620px]">
          {profileEmployee && (
            <div className="space-y-5">
              <div className="flex items-start gap-4">
                <EmployeeAvatar employee={profileEmployee} size={52} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2.5 mb-1">
                    <h2 className="text-[22px] leading-7 text-[#f9faff] font-medium">
                      {profileEmployee.firstName} {profileEmployee.lastName}
                    </h2>
                    <NeonStatusBadge status={profileEmployee.status} />
                  </div>
                  <p className="text-[13px] text-[#8a90a3]">
                    {profileEmployee.employeeId}
                    {profileEmployee.department?.name
                      ? ` · ${profileEmployee.department.name}`
                      : ""}
                  </p>
                </div>
              </div>

              <div className="flex gap-1 p-1 rounded-[12px] bg-[rgba(14,22,42,0.65)] border border-[rgba(38,52,83,0.4)]">
                {(
                  [
                    ["profile", "Profile"],
                    ["history", "Employment History"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setProfileTab(id)}
                    className={cn(
                      "flex-1 h-9 rounded-[10px] text-[13px] transition-colors",
                      profileTab === id
                        ? "bg-[rgba(47,140,255,0.18)] text-[#f9faff] shadow-[inset_0_0_0_1px_rgba(47,140,255,0.25)]"
                        : "text-[#8a90a3] hover:text-[#c3c8d9]",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {profileTab === "profile" ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <GlassField label="Email" value={profileEmployee.email || "—"} />
                    <GlassField label="Phone" value={profileEmployee.phone || "—"} />
                    <GlassField
                      label="Department"
                      value={profileEmployee.department?.name || "—"}
                    />
                    <GlassField
                      label="Position"
                      value={profileEmployee.position || profileEmployee.designation || "—"}
                    />
                    <GlassField label="Hire Date" value={formatDate(profileEmployee.hireDate)} />
                    <GlassField
                      label="Last Working Day"
                      value={formatDate(profileEmployee.offboarding?.lastWorkingDay)}
                    />
                  </div>
                  {profileEmployee.offboarding?.hrRemarks && (
                    <div className="rounded-[12px] bg-[rgba(14,22,42,0.55)] border border-[rgba(38,52,83,0.35)] px-4 py-3">
                      <p className="text-[10px] uppercase tracking-[0.08em] text-[#8a90a3] mb-1.5">
                        HR Remarks
                      </p>
                      <p className="text-[14px] leading-5 text-[#c3c8d9]">
                        {profileEmployee.offboarding.hrRemarks}
                      </p>
                    </div>
                  )}
                  <p className="text-[12px] text-[#8a90a3]">
                    Read-only archive view. Restore to re-enable operational actions.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="relative pl-4 space-y-0">
                    <div className="absolute left-[7px] top-2 bottom-2 w-px bg-[rgba(38,52,83,0.6)]" />
                    {[
                      {
                        label: "Joined",
                        value: formatDate(profileEmployee.hireDate),
                        tone: "bg-[#2f8cff]",
                      },
                      {
                        label: "Last working day",
                        value: formatDate(profileEmployee.offboarding?.lastWorkingDay),
                        tone: "bg-[#b24cff]",
                      },
                      {
                        label: "Offboarded",
                        value: formatDate(profileEmployee.offboardedAt),
                        tone: "bg-[#ff3e7a]",
                      },
                      {
                        label: "Data removed on",
                        value:
                          profileEmployee.dataRetentionUntilLabel ||
                          formatDate(profileEmployee.dataRetentionUntil) ||
                          "30 days after offboarding",
                        tone: "bg-[#f59e0b]",
                      },
                    ].map((step) => (
                      <div key={step.label} className="relative flex gap-3 pb-4 last:pb-0">
                        <div
                          className={cn(
                            "relative z-10 mt-1.5 w-2 h-2 rounded-full shrink-0 shadow-[0_0_8px_currentColor]",
                            step.tone,
                          )}
                        />
                        <div className="flex-1 rounded-[12px] bg-[rgba(14,22,42,0.55)] border border-[rgba(38,52,83,0.35)] px-3.5 py-3">
                          <p className="text-[10px] uppercase tracking-[0.08em] text-[#8a90a3] mb-1">
                            {step.label}
                          </p>
                          <p className="text-[14px] text-[#f9faff]">{step.value}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <GlassField
                      label="Exit Type"
                      value={profileEmployee.offboarding?.exitType || "—"}
                    />
                    <GlassField
                      label="Reason"
                      value={profileEmployee.offboarding?.reasonForLeaving || "—"}
                    />
                    <GlassField
                      label="Notice Period"
                      value={profileEmployee.offboarding?.noticePeriod || "—"}
                    />
                    <GlassField
                      label="Rehire Eligible"
                      value={profileEmployee.offboarding?.rehireEligible === false ? "No" : "Yes"}
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </NeonDialogShell>
      </Dialog>

      {/* Settlement */}
      <Dialog open={!!settlementEmployee} onOpenChange={(open) => !open && setSettlementEmployee(null)}>
        <NeonDialogShell widthClass="max-w-[620px]">
          {settlementEmployee?.offboarding ? (
            <div className="space-y-5">
              <DialogHeaderBlock
                icon={ClipboardList}
                iconClass="text-[#76b4ff]"
                iconWrapClass="bg-[rgba(47,140,255,0.12)] border-[rgba(47,140,255,0.22)]"
                title="Settlement Details"
                subtitle={`${settlementEmployee.firstName} ${settlementEmployee.lastName} · ${settlementEmployee.employeeId}`}
              />

              <div className="relative overflow-hidden rounded-[14px] border border-[rgba(92,255,113,0.2)] bg-[rgba(14,22,42,0.65)] px-5 py-4">
                <div className="absolute bg-[rgba(92,255,113,0.12)] blur-[50px] w-32 h-32 -right-6 -top-8 rounded-full pointer-events-none" />
                <p className="relative text-[10px] uppercase tracking-[0.1em] text-[#8a90a3] mb-1">
                  Final Settlement
                </p>
                <p className="relative text-[26px] leading-8 font-medium text-[#c4ffd0]">
                  {formatMoney(settlementEmployee.offboarding.finalSettlementAmount)}
                </p>
                <p className="relative text-[12px] text-[#8a90a3] mt-1">
                  {settlementEmployee.offboarding.paymentMethod || "Payment method not set"}
                  {" · "}
                  {formatDate(settlementEmployee.offboarding.settlementDate)}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {[
                  ["Last Salary", settlementEmployee.offboarding.lastSalary],
                  ["Pending Salary", settlementEmployee.offboarding.pendingSalary],
                  ["Leave Encashment", settlementEmployee.offboarding.leaveEncashment],
                  ["Bonus", settlementEmployee.offboarding.bonus],
                  ["Overtime", settlementEmployee.offboarding.overtime],
                  ["Deductions", settlementEmployee.offboarding.deductions],
                  ["Loan Recovery", settlementEmployee.offboarding.loanRecovery],
                ].map(([label, value]) => (
                  <GlassField
                    key={String(label)}
                    label={String(label)}
                    value={formatMoney(value as string | number | null)}
                  />
                ))}
              </div>

              {(settlementEmployee.offboarding.hrClearance ||
                settlementEmployee.offboarding.itClearance ||
                settlementEmployee.offboarding.financeClearance ||
                settlementEmployee.offboarding.reportingManagerClearance ||
                settlementEmployee.offboarding.administrationClearance) && (
                <div className="space-y-2">
                  <p className="text-[11px] uppercase tracking-[0.08em] text-[#8a90a3]">Clearance</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <ClearancePill
                      label="Manager"
                      value={settlementEmployee.offboarding.reportingManagerClearance}
                    />
                    <ClearancePill label="HR" value={settlementEmployee.offboarding.hrClearance} />
                    <ClearancePill label="IT" value={settlementEmployee.offboarding.itClearance} />
                    <ClearancePill
                      label="Finance"
                      value={settlementEmployee.offboarding.financeClearance}
                    />
                    <ClearancePill
                      label="Admin"
                      value={settlementEmployee.offboarding.administrationClearance}
                    />
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="py-6 text-center">
              <DialogHeaderBlock
                icon={ClipboardList}
                iconClass="text-[#76b4ff]"
                iconWrapClass="bg-[rgba(47,140,255,0.12)] border-[rgba(47,140,255,0.22)]"
                title="Settlement Details"
              />
              <p className="text-[14px] text-[#8a90a3]">No settlement record found.</p>
            </div>
          )}
        </NeonDialogShell>
      </Dialog>

      {/* Documents */}
      <Dialog open={!!documentsEmployee} onOpenChange={(open) => !open && setDocumentsEmployee(null)}>
        <NeonDialogShell widthClass="max-w-[520px]">
          <div className="space-y-5">
            <DialogHeaderBlock
              icon={FileText}
              iconClass="text-[#c3c8d9]"
              iconWrapClass="bg-[rgba(195,200,217,0.08)] border-[rgba(195,200,217,0.16)]"
              title="Documents"
              subtitle={
                documentsEmployee
                  ? `${documentsEmployee.firstName} ${documentsEmployee.lastName}`
                  : undefined
              }
            />
            {!documentsEmployee?.documents?.length ? (
              <div className="rounded-[12px] border border-dashed border-[rgba(38,52,83,0.55)] bg-[rgba(14,22,42,0.35)] py-10 text-center">
                <FileText className="w-7 h-7 text-[#8a90a3] mx-auto mb-2" />
                <p className="text-[14px] text-[#8a90a3]">No documents on file.</p>
              </div>
            ) : (
              <ul className="space-y-2 max-h-[360px] overflow-y-auto pr-1">
                {documentsEmployee.documents.map((doc) => (
                  <li
                    key={doc.id}
                    className="flex items-center gap-3 rounded-[12px] bg-[rgba(14,22,42,0.55)] border border-[rgba(38,52,83,0.35)] px-3.5 py-3"
                  >
                    <span className="w-9 h-9 rounded-[10px] bg-[rgba(47,140,255,0.1)] border border-[rgba(47,140,255,0.18)] flex items-center justify-center shrink-0">
                      <FileText className="w-4 h-4 text-[#8fc4ff]" />
                    </span>
                    <span className="text-[14px] text-[#f9faff] truncate flex-1 min-w-0">
                      {doc.documentType}
                    </span>
                    {doc.fileUrl ? (
                      <a
                        href={doc.fileUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-[12px] text-[#76b4ff] bg-[rgba(47,140,255,0.1)] border border-[rgba(47,140,255,0.2)] hover:bg-[rgba(47,140,255,0.18)] transition-colors shrink-0"
                      >
                        View
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    ) : (
                      <span className="text-[12px] text-[#8a90a3]">—</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </NeonDialogShell>
      </Dialog>

      {/* Payroll history */}
      <Dialog
        open={!!payrollEmployee}
        onOpenChange={(open) => {
          if (!open) {
            setPayrollEmployee(null);
            setPayrollYear(String(new Date().getFullYear()));
          }
        }}
      >
        <NeonDialogShell widthClass="max-w-[660px]">
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-1">
              <div className="flex items-start gap-3.5 min-w-0 flex-1">
                <div className="w-11 h-11 rounded-[12px] flex items-center justify-center shrink-0 border bg-[rgba(92,255,113,0.1)] border-[rgba(92,255,113,0.2)]">
                  <Wallet className="w-5 h-5 text-[#c4ffd0]" />
                </div>
                <div className="min-w-0 pt-0.5">
                  <h2 className="text-[22px] leading-7 text-[#f9faff] font-medium">Payroll History</h2>
                  {payrollEmployee && (
                    <p className="text-[13px] leading-5 text-[#8a90a3] mt-0.5 truncate">
                      {payrollEmployee.firstName} {payrollEmployee.lastName} ·{" "}
                      {payrollEmployee.employeeId}
                    </p>
                  )}
                </div>
              </div>
              <Select value={payrollYear} onValueChange={setPayrollYear}>
                <SelectTrigger className="w-[110px] h-[36px] shrink-0 bg-[rgba(14,22,42,0.7)] border border-[rgba(38,52,83,0.45)] rounded-[10px] text-[#f9faff]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                  {Array.from({ length: 5 }, (_, i) => String(new Date().getFullYear() - i)).map(
                    (year) => (
                      <SelectItem key={year} value={year} className="text-[#f9faff]">
                        {year}
                      </SelectItem>
                    ),
                  )}
                </SelectContent>
              </Select>
            </div>

            {payrollHistory?.summary && (
              <div className="grid grid-cols-3 gap-3">
                {[
                  {
                    label: "Gross",
                    value: formatMoney(payrollHistory.summary.totalGross),
                    color: "text-[#f9faff]",
                    glow: "bg-[rgba(47,140,255,0.12)]",
                  },
                  {
                    label: "Deductions",
                    value: formatMoney(payrollHistory.summary.totalDeductions),
                    color: "text-[#ff9fbc]",
                    glow: "bg-[rgba(255,62,122,0.1)]",
                  },
                  {
                    label: "Net Pay",
                    value: formatMoney(payrollHistory.summary.totalNetPay),
                    color: "text-[#c4ffd0]",
                    glow: "bg-[rgba(92,255,113,0.12)]",
                  },
                ].map((card) => (
                  <div
                    key={card.label}
                    className="relative overflow-hidden rounded-[12px] bg-[rgba(14,22,42,0.6)] border border-[rgba(38,52,83,0.35)] p-3.5"
                  >
                    <div
                      className={cn(
                        "absolute blur-[40px] w-16 h-16 -right-4 -top-4 rounded-full pointer-events-none",
                        card.glow,
                      )}
                    />
                    <p className="relative text-[10px] uppercase tracking-[0.08em] text-[#8a90a3] mb-1">
                      {card.label}
                    </p>
                    <p className={cn("relative text-[15px] font-medium", card.color)}>{card.value}</p>
                  </div>
                ))}
              </div>
            )}

            {payrollHistoryLoading ? (
              <div className="flex items-center justify-center gap-2 py-12 text-[14px] text-[#8a90a3]">
                <Loader2 className="h-4 w-4 animate-spin text-[#2f8cff]" />
                Loading payroll records...
              </div>
            ) : !payrollHistory?.history?.length ? (
              <div className="rounded-[12px] border border-dashed border-[rgba(38,52,83,0.55)] bg-[rgba(14,22,42,0.35)] py-10 text-center">
                <Wallet className="w-7 h-7 text-[#8a90a3] mx-auto mb-2" />
                <p className="text-[14px] text-[#8a90a3]">No payroll records for {payrollYear}.</p>
              </div>
            ) : (
              <div className="max-h-[320px] overflow-y-auto space-y-2 pr-1">
                {payrollHistory.history.map((record) => {
                  const periodLabel =
                    record.period?.periodStart && record.period?.periodEnd
                      ? `${formatDate(record.period.periodStart)} – ${formatDate(record.period.periodEnd)}`
                      : record.month
                        ? `${new Date(0, record.month - 1).toLocaleString("en-US", { month: "long" })} ${record.year}`
                        : `Payroll #${record.id}`;
                  return (
                    <div
                      key={record.id}
                      className="flex items-center justify-between gap-3 rounded-[12px] bg-[rgba(14,22,42,0.55)] border border-[rgba(38,52,83,0.35)] px-4 py-3 hover:border-[rgba(47,140,255,0.25)] transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-[14px] text-[#f9faff] truncate">{periodLabel}</p>
                        <p className="text-[12px] text-[#8a90a3] mt-0.5">
                          Net {formatMoney(record.netSalary)} · Gross{" "}
                          {formatMoney(record.grossSalary)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[10px] uppercase tracking-wide px-2 py-1 rounded-full bg-[rgba(47,140,255,0.12)] text-[#8fc4ff]">
                          {String(record.status || "draft").replace(/_/g, " ")}
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 w-8 p-0 rounded-full text-[#c3c8d9] hover:text-[#f9faff] hover:bg-[rgba(47,140,255,0.12)]"
                          onClick={() => downloadPayslip(String(record.id))}
                          disabled={downloadingPayslipId === String(record.id)}
                        >
                          {downloadingPayslipId === String(record.id) ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Download className="h-4 w-4" />
                          )}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </NeonDialogShell>
      </Dialog>

      <DeleteConfirmDialog
        open={!!restoreEmployee}
        onOpenChange={(open) => !open && setRestoreEmployee(null)}
        onConfirm={() => {
          if (restoreEmployee) restoreMutation.mutate(String(restoreEmployee.id));
        }}
        title="Restore Employee"
        description={
          restoreEmployee
            ? `Restore "${restoreEmployee.firstName} ${restoreEmployee.lastName}" to the active directory? They will become operational again (attendance, leave, payroll, loans).`
            : ""
        }
        itemName={
          restoreEmployee
            ? `${restoreEmployee.firstName} ${restoreEmployee.lastName}`
            : undefined
        }
        confirmLabel={restoreMutation.isPending ? "Restoring..." : "Restore"}
        confirmDisabled={restoreMutation.isPending}
      />

      <DeleteConfirmDialog
        open={!!deleteEmployee}
        onOpenChange={(open) => !open && setDeleteEmployee(null)}
        onConfirm={() => {
          if (deleteEmployee) permanentDeleteMutation.mutate(String(deleteEmployee.id));
        }}
        title="Permanent Delete"
        description={
          deleteEmployee
            ? `Hard-delete "${deleteEmployee.firstName} ${deleteEmployee.lastName}" and ALL related attendance, payroll, loan, document, and audit data from the server? This cannot be undone. Super Admin only. Prefer exporting records first.`
            : ""
        }
        itemName={
          deleteEmployee
            ? `${deleteEmployee.firstName} ${deleteEmployee.lastName}`
            : undefined
        }
        confirmLabel={permanentDeleteMutation.isPending ? "Deleting..." : "Delete Permanently"}
        confirmDisabled={permanentDeleteMutation.isPending}
      />

      <EmployeeOffboardExportDialog
        employee={
          exportEmployee
            ? {
                id: String(exportEmployee.id),
                firstName: exportEmployee.firstName,
                lastName: exportEmployee.lastName,
                employeeId: exportEmployee.employeeId,
                dataRetentionUntil: exportEmployee.dataRetentionUntil,
                dataRetentionUntilLabel: exportEmployee.dataRetentionUntilLabel,
              }
            : null
        }
        open={!!exportEmployee}
        onOpenChange={(open) => {
          if (!open) setExportEmployee(null);
        }}
      />
    </div>
  );
}
