import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useRoute } from "wouter";
import { format, endOfMonth } from "date-fns";
import {
  ArrowLeft,
  Download,
  PauseCircle,
  PlayCircle,
  Users,
} from "lucide-react";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { PayrollBreakdownDrawer } from "@/components/payroll-breakdown-drawer";
import PayrollTabs from "@/components/payroll/PayrollTabs";

function formatPayrollAmount(value: number) {
  return Number(value || 0).toLocaleString("en-PK", {
    maximumFractionDigits: 0,
  });
}

function formatRs(value: number) {
  return `Rs ${formatPayrollAmount(value)}`;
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
  id: string;
  departmentId: string | null;
  department?: { id: string; name: string | null } | null;
  periodStart: string;
  periodEnd: string;
  status: "draft" | "processing" | "approved" | "locked";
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
  snapshotData?: Record<string, unknown>;
}

export default function PayrollPeriodEntries() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [, setLocation] = useLocation();
  const [, params] = useRoute("/payroll/periods/:periodId");
  const periodId = params?.periodId ? String(params.periodId) : null;

  const [breakdownDrawerOpen, setBreakdownDrawerOpen] = useState(false);
  const [selectedEntry, setSelectedEntry] = useState<PayrollEntry | null>(null);

  const { data: periods = [] } = useQuery<PayrollPeriod[]>({
    queryKey: ["/api/payroll/periods"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/payroll/periods");
      if (!res.ok) throw new Error("Failed to fetch payroll periods");
      return res.json();
    },
  });

  const period = useMemo(
    () => periods.find((p) => String(p.id) === periodId) || null,
    [periods, periodId],
  );

  const { data: entries = [], isLoading: entriesLoading } = useQuery<
    PayrollEntry[]
  >({
    queryKey: ["/api/payroll/periods", periodId, "entries"],
    queryFn: async () => {
      if (!periodId) return [];
      const res = await apiRequest(
        "GET",
        `/api/payroll/periods/${periodId}/entries`,
      );
      if (!res.ok) throw new Error("Failed to fetch payroll entries");
      return res.json();
    },
    enabled: !!periodId,
  });

  const canToggleHold =
    period?.status === "draft" ||
    period?.status === "processing" ||
    period?.status === "approved";
  const canExportPayment =
    period?.status === "approved" || period?.status === "locked";
  const heldCount = entries.filter((entry) => entry.onHold).length;
  const totalNet = entries
    .filter((e) => !e.onHold)
    .reduce((sum, e) => sum + (e.netPay || 0), 0);

  const holdEntryMutation = useMutation({
    mutationFn: async (data: { entryId: number; onHold: boolean }) => {
      const res = await apiRequest(
        "PATCH",
        `/api/payroll/entries/${data.entryId}/hold`,
        { onHold: data.onHold },
      );
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.message || error.error || "Failed to update hold");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["/api/payroll/periods", periodId, "entries"],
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

  const exportPaymentFile = async () => {
    if (!periodId) return;
    try {
      const res = await apiRequest(
        "GET",
        `/api/payroll/periods/${periodId}/payment-export`,
      );
      if (!res.ok) {
        const error = await res.json().catch(() => ({}));
        throw new Error(
          error.message || error.error || "Failed to export payment file",
        );
      }
      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition") || "";
      const match = disposition.match(/filename="?([^"]+)"?/);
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
      pending_approval:
        "border-[rgba(255,191,36,0.4)] text-[#fbbf24] bg-[rgba(255,191,36,0.12)]",
    };
    return (
      <Badge
        variant="outline"
        className={`border text-[10px] font-semibold uppercase tracking-wide ${styleMap[status] || "border-[rgba(38,52,83,0.3)] text-[#c3c8d9] bg-[rgba(8,13,31,0.4)]"}`}
      >
        {status.replace(/_/g, " ")}
      </Badge>
    );
  };

  if (!periodId) return null;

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
          <div className="relative flex flex-wrap items-start justify-between gap-4 mb-6">
            <div className="flex items-start gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setLocation("/payroll")}
                className="mt-0.5 relative w-9 h-9 rounded-full bg-[rgba(14,22,42,0.7)] border border-[rgba(38,52,83,0.45)] flex items-center justify-center hover:opacity-80 transition-opacity"
                title="Back to payroll"
              >
                <ArrowLeft className="w-4 h-4 text-[#c3c8d9]" />
              </button>
              <div className="min-w-0">
                <h2 className="text-[16px] leading-6 text-[#f9faff]">
                  Payroll Entries
                </h2>
                <p className="text-[13px] text-[#c3c8d9] mt-1">
                  {period
                    ? `${period.department?.name ? `${period.department.name} · ` : ""}${formatPeriodLabel(period.periodStart, period.periodEnd)}`
                    : "Loading period..."}
                </p>
              </div>
            </div>
            {canExportPayment && (
              <PurpleLiquidButton
                onClick={exportPaymentFile}
                icon={Download}
                iconSize={16}
                height={36}
                borderRadius={14}
              >
                Export Payment File
              </PurpleLiquidButton>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-5">
            <div className="rounded-[12px] border border-[rgba(38,52,83,0.4)] bg-[rgba(14,22,42,0.5)] p-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-[10px] bg-[rgba(47,140,255,0.15)] flex items-center justify-center">
                  <Users className="w-5 h-5 text-[#2f8cff]" />
                </div>
                <div>
                  <p className="text-[12px] text-[#c3c8d9]">Employees</p>
                  <p className="text-[20px] text-[#f9faff] font-medium">
                    {entries.length}
                  </p>
                </div>
              </div>
            </div>
            <div className="rounded-[12px] border border-[rgba(38,52,83,0.4)] bg-[rgba(14,22,42,0.5)] p-4">
              <p className="text-[12px] text-[#c3c8d9] mb-1">Payable net</p>
              <p className="text-[20px] text-[#2f8cff] font-medium tabular-nums">
                {formatRs(totalNet)}
              </p>
            </div>
            <div className="rounded-[12px] border border-[rgba(38,52,83,0.4)] bg-[rgba(14,22,42,0.5)] p-4 col-span-2 sm:col-span-1">
              <p className="text-[12px] text-[#c3c8d9] mb-1">Status</p>
              <div className="flex items-center gap-2 flex-wrap">
                {period ? getStatusBadge(period.status) : null}
                {heldCount > 0 && (
                  <span className="text-[12px] text-[#fbbf24]">
                    {heldCount} held
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="relative overflow-hidden rounded-[14px] border border-[rgba(38,52,83,0.4)] bg-[rgba(14,22,42,0.45)] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1)]">
            <div className="absolute bg-[rgba(178,76,255,0.12)] blur-[90px] w-40 h-40 -left-10 -top-10 rounded-full pointer-events-none" />
            <div className="relative px-5 py-4 border-b border-[rgba(38,52,83,0.35)]">
              <p className="text-[14px] text-[#f9faff] font-medium">Employees</p>
              <p className="text-[12px] text-[#8a90a3] mt-0.5">
                Click a row for salary breakdown
              </p>
            </div>

            {!period ? (
              <div className="relative p-10 text-center text-[#c3c8d9] text-sm">
                Period not found.
              </div>
            ) : entriesLoading ? (
              <div className="relative p-10 text-center text-[#c3c8d9] text-sm">
                Loading entries...
              </div>
            ) : entries.length === 0 ? (
              <div className="relative p-10 text-center text-[#c3c8d9] text-sm">
                No payroll entries for this period.
              </div>
            ) : (
              <div className="relative divide-y divide-[rgba(38,52,83,0.3)]">
                <div className="hidden md:grid grid-cols-[minmax(180px,1.4fr)_90px_90px_90px_110px_120px_100px] gap-3 px-5 py-2.5 text-[11px] uppercase tracking-wide text-[#8a90a3]">
                  <span>Employee</span>
                  <span className="text-right">Gross</span>
                  <span className="text-right">Tax</span>
                  <span className="text-right">Ded.</span>
                  <span className="text-right">Net</span>
                  <span>Status</span>
                  <span className="text-right">Action</span>
                </div>
                {entries.map((entry) => {
                  const deductions = entry.loanDeduction + entry.advanceDeduction;
                  return (
                    <div
                      key={entry.id}
                      role="button"
                      tabIndex={0}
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
                      className={`grid grid-cols-1 md:grid-cols-[minmax(180px,1.4fr)_90px_90px_90px_110px_120px_100px] gap-3 items-center px-5 py-3.5 hover:bg-[rgba(8,13,31,0.35)] transition-colors cursor-pointer ${
                        entry.onHold ? "opacity-60" : ""
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#2f8cff] to-[#b24cff] flex items-center justify-center text-white text-[11px] font-semibold shrink-0">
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
                        <span className="md:hidden text-[#8a90a3] text-[11px] mr-2">
                          Gross
                        </span>
                        {formatPayrollAmount(entry.grossPay)}
                      </p>
                      <p className="text-[13px] text-[#ff7bd4] tabular-nums md:text-right">
                        <span className="md:hidden text-[#8a90a3] text-[11px] mr-2">
                          Tax
                        </span>
                        {formatPayrollAmount(entry.taxDeduction)}
                      </p>
                      <p className="text-[13px] text-[#ff7bd4] tabular-nums md:text-right">
                        <span className="md:hidden text-[#8a90a3] text-[11px] mr-2">
                          Ded.
                        </span>
                        {formatPayrollAmount(deductions)}
                      </p>
                      <p className="text-[13px] text-[#2f8cff] font-semibold tabular-nums md:text-right">
                        <span className="md:hidden text-[#8a90a3] text-[11px] mr-2">
                          Net
                        </span>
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
                            className="disabled:opacity-50"
                          >
                            {entry.onHold ? "Release" : "Hold"}
                          </PurpleLiquidButton>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {period && (
        <PayrollBreakdownDrawer
          open={breakdownDrawerOpen}
          onOpenChange={setBreakdownDrawerOpen}
          entry={selectedEntry}
          periodStart={period.periodStart}
          periodEnd={period.periodEnd}
        />
      )}
    </div>
  );
}
