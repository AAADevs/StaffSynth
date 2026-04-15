import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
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
  DollarSign,
  Users,
  FileText,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { format } from "date-fns";
import DatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import "@/datepicker-custom.css";
import { PayrollBreakdownDrawer } from "@/components/payroll-breakdown-drawer";

interface PayrollPeriod {
  id: number;
  companyId: string;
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

export default function Payroll() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [createPeriodOpen, setCreatePeriodOpen] = useState(false);
  const [selectedPeriodId, setSelectedPeriodId] = useState<number | null>(null);
  const [periodStart, setPeriodStart] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");
  const [notes, setNotes] = useState("");
  const [breakdownDrawerOpen, setBreakdownDrawerOpen] = useState(false);
  const [selectedEntry, setSelectedEntry] = useState<PayrollEntry | null>(null);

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
      setPeriodStart("");
      setPeriodEnd("");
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
      toast({
        title: "Success",
        description: `Payroll calculated: ${data.entriesCalculated} entries created`,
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
      toast({
        title: "Success",
        description: `Payroll approved: ${data.entriesApproved} entries approved, ${data.attendanceRecordsLocked} attendance records locked`,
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

  // Lock payroll mutation
  const lockPayrollMutation = useMutation({
    mutationFn: async (periodId: number) => {
      const res = await apiRequest(
        "PATCH",
        `/api/payroll/periods/${periodId}/lock`,
      );
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to lock payroll");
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

  const handleCreatePeriod = () => {
    if (!periodStart || !periodEnd) {
      toast({
        title: "Error",
        description: "Please select both start and end dates",
        variant: "destructive",
      });
      return;
    }
    createPeriodMutation.mutate({
      periodStart,
      periodEnd,
      notes: notes || undefined,
    });
  };

  const getPayroll = (year: string = "2026", month: string = "04") => {
    return useQuery({
      // 1. The key should include the year/month so it refetches when they change
      queryKey: ["payroll-view", year, month],

      queryFn: async () => {
        // 2. Call the specific VIEW endpoint we created
        const res = await apiRequest(
          "GET",
          `/api/payroll/view/${year}/${month}`,
        );

        if (!res.ok) {
          const error = await res.json();
          throw new Error(error.error || "Failed to fetch payroll");
        }
        return res.json();
      },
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
        style={{ fontFamily: "'Aeonik'" }}
      >
        {status.toUpperCase()}
      </Badge>
    );
  };

  const totalGrossPay = entries.reduce(
    (sum, entry) => sum + (entry.grossPay || 0),
    0,
  );
  const totalNetPay = entries.reduce(
    (sum, entry) => sum + (entry.netPay || 0),
    0,
  );
  const totalDeductions = entries.reduce(
    (sum, entry) =>
      sum + (entry.taxDeduction + entry.loanDeduction + entry.advanceDeduction),
    0,
  );

  const { data, isLoading } = getPayroll("2026", "04");

  if (isLoading) return <p>Calculating Payroll...</p>;

  return (
    <div className="h-full w-full bg-[#050814] flex flex-col overflow-hidden">
      {/* Background gradient blurs - TASK 5: Match Dashboard design */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none z-0">
        <div className="absolute bg-[rgba(47,140,255,0.2)] blur-[120px] rounded-full w-[384px] h-[384px] -left-48 top-60" />
        <div className="absolute bg-[rgba(178,76,255,0.2)] blur-[120px] rounded-full w-[384px] h-[384px] right-48 top-80" />
        <div className="absolute bg-[rgba(255,63,191,0.1)] blur-[150px] rounded-full w-[600px] h-[600px] left-1/4 top-44" />
      </div>

      {/* Content */}
      <div className="flex-1 flex flex-col overflow-hidden relative z-10 p-8 space-y-6">
        {/* Header */}
        <div className="relative border border-[rgba(38,52,83,0.3)] bg-[rgba(8,13,31,0.9)] backdrop-blur-sm rounded-2xl px-6 py-5">
          <div className="absolute inset-0 bg-gradient-to-r from-[rgba(47,140,255,0.05)] to-[rgba(178,76,255,0.05)]" />
          <div className="absolute bottom-0 left-6 right-6 h-[1px] bg-gradient-to-r from-transparent via-[#2f8cff] to-transparent opacity-60" />
          <div className="relative flex items-center justify-between">
            <div>
              <h2
                className="text-2xl font-medium text-[#f9faff] tracking-tight"
                style={{ fontFamily: "'Aeonik'" }}
              >
                Payroll Management
              </h2>
              <p
                className="text-sm text-[#c3c8d9] mt-1"
                style={{ fontFamily: "'Aeonik'" }}
              >
                Manage payroll periods and calculations
              </p>
            </div>
            <PurpleLiquidButton
              onClick={() => setCreatePeriodOpen(true)}
              icon={Plus}
              iconSize={16}
              height={40}
              borderRadius={14}
              className="disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Create Period
            </PurpleLiquidButton>
          </div>
        </div>

        {/* Periods List */}
        <Card className="relative rounded-2xl bg-transparent shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] border border-[rgba(38,52,83,0.3)]">
          <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] z-0 rounded-2xl" />
          <CardHeader className="relative z-10 border-b border-[rgba(38,52,83,0.3)] bg-[rgba(8,13,31,0.4)]">
            <CardTitle
              className="text-lg font-semibold text-[#f9faff]"
              style={{ fontFamily: "'Aeonik'" }}
            >
              Payroll Periods
            </CardTitle>
            <CardDescription
              className="text-[#c3c8d9]"
              style={{ fontFamily: "'Aeonik'" }}
            >
              Create and manage payroll calculation periods
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {periodsLoading ? (
              <div
                className="p-8 text-center text-[#c3c8d9]"
                style={{ fontFamily: "'Aeonik'" }}
              >
                Loading periods...
              </div>
            ) : periods.length === 0 ? (
              <div
                className="p-8 text-center text-[#c3c8d9]"
                style={{ fontFamily: "'Aeonik'" }}
              >
                No payroll periods found. Create your first period to get
                started.
              </div>
            ) : (
              <Table>
                <TableHeader className="bg-[rgba(8,13,31,0.4)]">
                  <TableRow className="border-b border-[rgba(38,52,83,0.3)]">
                    <TableHead
                      className="text-[#f9faff] font-semibold"
                      style={{ fontFamily: "'Aeonik'" }}
                    >
                      Period
                    </TableHead>
                    <TableHead
                      className="text-[#f9faff] font-semibold"
                      style={{ fontFamily: "'Aeonik'" }}
                    >
                      Status
                    </TableHead>
                    <TableHead
                      className="text-[#f9faff] font-semibold"
                      style={{ fontFamily: "'Aeonik'" }}
                    >
                      Created
                    </TableHead>
                    <TableHead
                      className="text-[#f9faff] font-semibold"
                      style={{ fontFamily: "'Aeonik'" }}
                    >
                      Actions
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {periods.map((period) => (
                    <TableRow
                      key={period.id}
                      className="border-b border-[rgba(38,52,83,0.2)] hover:bg-[rgba(8,13,31,0.4)] cursor-pointer"
                      onClick={() =>
                        setSelectedPeriodId(
                          period.id === selectedPeriodId ? null : period.id,
                        )
                      }
                    >
                      <TableCell
                        className="text-[#f9faff]"
                        style={{ fontFamily: "'Aeonik'" }}
                      >
                        {format(new Date(period.periodStart), "MMM d")} -{" "}
                        {format(new Date(period.periodEnd), "MMM d, yyyy")}
                      </TableCell>
                      <TableCell>{getStatusBadge(period.status)}</TableCell>
                      <TableCell
                        className="text-[#c3c8d9]"
                        style={{ fontFamily: "'Aeonik'" }}
                      >
                        {format(new Date(period.createdAt), "MMM d, yyyy")}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          {period.status === "draft" && (
                            <PurpleLiquidButton
                              onClick={(e) => {
                                e.stopPropagation();
                                calculatePayrollMutation.mutate(period.id);
                              }}
                              disabled={calculatePayrollMutation.isPending}
                              icon={Calculator}
                              iconSize={12}
                              height={32}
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
                                calculatePayrollMutation.mutate(period.id);
                              }}
                              disabled={calculatePayrollMutation.isPending}
                              icon={Calculator}
                              iconSize={12}
                              height={32}
                              borderRadius={10}
                              className="disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              Recalculate
                            </PurpleLiquidButton>
                          )}
                          {period.status === "processing" && (
                            <PurpleLiquidButton
                              onClick={(e) => {
                                e.stopPropagation();
                                approvePayrollMutation.mutate(period.id);
                              }}
                              disabled={approvePayrollMutation.isPending}
                              icon={CheckCircle2}
                              iconSize={12}
                              height={32}
                              borderRadius={10}
                              variant="green"
                              className="disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              Approve
                            </PurpleLiquidButton>
                          )}
                          {period.status === "approved" && (
                            <PurpleLiquidButton
                              onClick={(e) => {
                                e.stopPropagation();
                                lockPayrollMutation.mutate(period.id);
                              }}
                              disabled={lockPayrollMutation.isPending}
                              icon={Lock}
                              iconSize={12}
                              height={32}
                              borderRadius={10}
                              className="disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              Lock
                            </PurpleLiquidButton>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        {/* Payroll Entries */}
        {selectedPeriodId && (
          <Card className="relative rounded-2xl bg-transparent shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] border border-[rgba(38,52,83,0.3)]">
            <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] z-0 rounded-2xl" />
            <CardHeader className="relative z-10 border-b border-[rgba(38,52,83,0.3)] bg-[rgba(8,13,31,0.4)]">
              <CardTitle
                className="text-lg font-semibold text-[#f9faff]"
                style={{ fontFamily: "'Aeonik'" }}
              >
                Payroll Entries
              </CardTitle>
              <CardDescription
                className="text-[#c3c8d9]"
                style={{ fontFamily: "'Aeonik'" }}
              >
                Employee payroll calculations for selected period
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0 relative z-10">
              {entriesLoading ? (
                <div className="p-8 text-center text-[#c3c8d9]">
                  Loading entries...
                </div>
              ) : entries.length === 0 ? (
                <div className="p-8 text-center text-[#c3c8d9]">
                  No payroll entries found. Calculate payroll for this period
                  first.
                </div>
              ) : (
                <>
                  <div className="p-4 bg-[rgba(8,13,31,0.4)] border-b border-[rgba(38,52,83,0.3)]">
                    <div className="grid grid-cols-3 gap-4">
                      <div>
                        <p className="text-xs text-[#c3c8d9] mb-1">
                          Total Gross Pay
                        </p>
                        <p className="text-lg font-semibold text-[#f9faff]">
                          {entries[0]?.currency || "PKR"}{" "}
                          {totalGrossPay.toFixed(2)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-[#c3c8d9] mb-1">
                          Total Deductions
                        </p>
                        <p className="text-lg font-semibold text-[#f9faff]">
                          {entries[0]?.currency || "PKR"}{" "}
                          {totalDeductions.toFixed(2)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-[#c3c8d9] mb-1">
                          Total Net Pay
                        </p>
                        <p className="text-lg font-semibold text-[#f9faff]">
                          {entries[0]?.currency || "PKR"}{" "}
                          {totalNetPay.toFixed(2)}
                        </p>
                      </div>
                    </div>
                  </div>
                  <Table>
                    <TableHeader className="bg-[rgba(8,13,31,0.4)]">
                      <TableRow className="border-b border-[rgba(38,52,83,0.3)]">
                        <TableHead
                          className="text-[#f9faff] font-semibold"
                          style={{ fontFamily: "'Aeonik'" }}
                        >
                          Employee
                        </TableHead>
                        <TableHead
                          className="text-[#f9faff] font-semibold"
                          style={{ fontFamily: "'Aeonik'" }}
                        >
                          Type
                        </TableHead>
                        <TableHead
                          className="text-[#f9faff] font-semibold text-right"
                          style={{ fontFamily: "'Aeonik'" }}
                        >
                          Gross Pay
                        </TableHead>
                        <TableHead
                          className="text-[#f9faff] font-semibold text-right"
                          style={{ fontFamily: "'Aeonik'" }}
                        >
                          Deductions
                        </TableHead>
                        <TableHead
                          className="text-[#f9faff] font-semibold text-right"
                          style={{ fontFamily: "'Aeonik'" }}
                        >
                          Net Pay
                        </TableHead>
                        <TableHead
                          className="text-[#f9faff] font-semibold"
                          style={{ fontFamily: "'Aeonik'" }}
                        >
                          Status
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {entries.map((entry) => (
                        <TableRow
                          key={entry.id}
                          className="border-b border-[rgba(38,52,83,0.2)] hover:bg-[rgba(8,13,31,0.4)] cursor-pointer"
                          onClick={() => {
                            setSelectedEntry(entry);
                            setBreakdownDrawerOpen(true);
                          }}
                        >
                          <TableCell className="text-[#f9faff]">
                            {entry.employee
                              ? `${entry.employee.firstName} ${entry.employee.lastName}`
                              : `Employee ${entry.employeeId}`}
                          </TableCell>
                          <TableCell className="text-[#c3c8d9]">
                            {entry.calculationType}
                          </TableCell>
                          <TableCell className="text-right text-[#f9faff] font-medium">
                            {entry.currency} {entry.grossPay.toFixed(2)}
                          </TableCell>
                          <TableCell className="text-right text-[#c3c8d9]">
                            {entry.currency}{" "}
                            {(
                              entry.taxDeduction +
                              entry.loanDeduction +
                              entry.advanceDeduction
                            ).toFixed(2)}
                          </TableCell>
                          <TableCell className="text-right text-[#f9faff] font-semibold">
                            {entry.currency} {entry.netPay.toFixed(2)}
                          </TableCell>
                          <TableCell>{getStatusBadge(entry.status)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </>
              )}
            </CardContent>
          </Card>
        )}

        {/* Create Period Dialog */}
        <Dialog open={createPeriodOpen} onOpenChange={setCreatePeriodOpen}>
          <DialogContent className="bg-[rgba(8,13,31,0.95)] border border-[rgba(38,52,83,0.6)] shadow-[0_20px_60px_rgba(0,0,0,0.45)]">
            <DialogHeader>
              <DialogTitle
                className="text-[#f9faff]"
                style={{ fontFamily: "'Aeonik'" }}
              >
                Create Payroll Period
              </DialogTitle>
              <DialogDescription
                className="text-[#c3c8d9]"
                style={{ fontFamily: "'Aeonik'" }}
              >
                Define the start and end dates for the payroll calculation
                period
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label
                  htmlFor="periodStart"
                  className="text-[#c3c8d9]"
                  style={{ fontFamily: "'Aeonik'" }}
                >
                  Period Start
                </Label>
                <DatePicker
                  selected={periodStart ? new Date(periodStart) : null}
                  onChange={(date: Date | null) =>
                    setPeriodStart(date ? format(date, "yyyy-MM-dd") : "")
                  }
                  dateFormat="MM/dd/yyyy"
                  placeholderText="mm/dd/yyyy"
                  className="w-full h-10 rounded-md border border-[rgba(38,52,83,0.6)] bg-[rgba(14,22,42,0.8)] text-[#f9faff] px-3"
                  popperClassName="react-datepicker-popper"
                />
              </div>
              <div className="space-y-2">
                <Label
                  htmlFor="periodEnd"
                  className="text-[#c3c8d9]"
                  style={{ fontFamily: "'Aeonik'" }}
                >
                  Period End
                </Label>
                <DatePicker
                  selected={periodEnd ? new Date(periodEnd) : null}
                  onChange={(date: Date | null) =>
                    setPeriodEnd(date ? format(date, "yyyy-MM-dd") : "")
                  }
                  dateFormat="MM/dd/yyyy"
                  placeholderText="mm/dd/yyyy"
                  className="w-full h-10 rounded-md border border-[rgba(38,52,83,0.6)] bg-[rgba(14,22,42,0.8)] text-[#f9faff] px-3"
                  popperClassName="react-datepicker-popper"
                />
              </div>
              <div className="space-y-2">
                <Label
                  htmlFor="notes"
                  className="text-[#c3c8d9]"
                  style={{ fontFamily: "'Aeonik'" }}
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
    </div>
  );
}
