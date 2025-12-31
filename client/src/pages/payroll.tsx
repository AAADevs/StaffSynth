import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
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
  const { data: periods = [], isLoading: periodsLoading } = useQuery<PayrollPeriod[]>({
    queryKey: ["/api/payroll/periods"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/payroll/periods");
      if (!res.ok) throw new Error("Failed to fetch payroll periods");
      return res.json();
    },
  });

  // Fetch payroll entries for selected period
  const { data: entries = [], isLoading: entriesLoading } = useQuery<PayrollEntry[]>({
    queryKey: ["/api/payroll/periods", selectedPeriodId, "entries"],
    queryFn: async () => {
      if (!selectedPeriodId) return [];
      const res = await apiRequest("GET", `/api/payroll/periods/${selectedPeriodId}/entries`);
      if (!res.ok) throw new Error("Failed to fetch payroll entries");
      return res.json();
    },
    enabled: !!selectedPeriodId,
  });

  // Create period mutation
  const createPeriodMutation = useMutation({
    mutationFn: async (data: { periodStart: string; periodEnd: string; notes?: string }) => {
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
      const res = await apiRequest("POST", `/api/payroll/periods/${periodId}/calculate`);
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to calculate payroll");
      }
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/payroll/periods"] });
      queryClient.invalidateQueries({ queryKey: ["/api/payroll/periods", data.periodId, "entries"] });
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
      const res = await apiRequest("PATCH", `/api/payroll/periods/${periodId}/approve`);
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to approve payroll");
      }
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/payroll/periods"] });
      queryClient.invalidateQueries({ queryKey: ["/api/payroll/periods", data.periodId, "entries"] });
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
      const res = await apiRequest("PATCH", `/api/payroll/periods/${periodId}/lock`);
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
        description: "Payroll period locked successfully. This action is irreversible.",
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
    createPeriodMutation.mutate({ periodStart, periodEnd, notes: notes || undefined });
  };

  const getStatusBadge = (status: string) => {
    const variants: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
      draft: "outline",
      processing: "secondary",
      approved: "default",
      locked: "default",
    };
    // TASK 5: Match Dashboard design - glassmorphism badges
    return (
      <Badge 
        variant={variants[status] || "outline"} 
        className="relative bg-transparent text-[#c3c8d9] border border-[rgba(38,52,83,0.3)] shadow-[inset_0_0_10px_rgba(255,255,255,0.1)]"
      >
        {status.toUpperCase()}
      </Badge>
    );
  };

  const totalGrossPay = entries.reduce((sum, entry) => sum + (entry.grossPay || 0), 0);
  const totalNetPay = entries.reduce((sum, entry) => sum + (entry.netPay || 0), 0);
  const totalDeductions = entries.reduce((sum, entry) => sum + (entry.taxDeduction + entry.loanDeduction + entry.advanceDeduction), 0);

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
        <div className="relative border-b border-[rgba(38,52,83,0.3)] bg-[rgba(8,13,31,0.9)] backdrop-blur-sm pb-6">
          <div className="absolute inset-0 bg-gradient-to-r from-[rgba(47,140,255,0.05)] to-[rgba(178,76,255,0.05)]" />
          <div className="absolute bottom-0 left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-[#2f8cff] to-transparent opacity-60" />
          <div className="relative flex items-center justify-between">
            <div>
              <h2 className="text-2xl font-medium text-[#f9faff] tracking-tight" style={{ fontFamily: "'Aeonik'" }}>
                Payroll Management
              </h2>
              <p className="text-sm text-[#c3c8d9] mt-1" style={{ fontFamily: "'Aeonik'" }}>
                Manage payroll periods and calculations
              </p>
            </div>
            <Button
              onClick={() => setCreatePeriodOpen(true)}
              className="relative bg-transparent text-white hover:opacity-80 border-0 shadow-[inset_0_0_10px_rgba(255,255,255,0.1)]"
            >
              <Plus className="w-4 h-4 mr-2" />
              Create Period
            </Button>
          </div>
        </div>

        {/* Periods List */}
        <Card className="relative rounded-2xl bg-transparent shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] border border-[rgba(38,52,83,0.3)]">
          <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] z-0 rounded-2xl" />
          <CardHeader className="relative z-10 border-b border-[rgba(38,52,83,0.3)] bg-[rgba(8,13,31,0.4)]">
            <CardTitle className="text-lg font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>
              Payroll Periods
            </CardTitle>
            <CardDescription className="text-[#c3c8d9]">
              Create and manage payroll calculation periods
            </CardDescription>
          </CardHeader>
        <CardContent className="p-0">
          {periodsLoading ? (
            <div className="p-8 text-center text-gray-500">Loading periods...</div>
          ) : periods.length === 0 ? (
            <div className="p-8 text-center text-gray-500">
              No payroll periods found. Create your first period to get started.
            </div>
          ) : (
            <Table>
              <TableHeader className="bg-gray-50">
                <TableRow className="border-b border-gray-200">
                  <TableHead className="text-gray-700 font-semibold">Period</TableHead>
                  <TableHead className="text-gray-700 font-semibold">Status</TableHead>
                  <TableHead className="text-gray-700 font-semibold">Created</TableHead>
                  <TableHead className="text-gray-700 font-semibold">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {periods.map((period) => (
                  <TableRow
                    key={period.id}
                    className="border-b border-gray-100 hover:bg-gray-50 cursor-pointer"
                    onClick={() => setSelectedPeriodId(period.id === selectedPeriodId ? null : period.id)}
                  >
                    <TableCell className="text-gray-900">
                      {format(new Date(period.periodStart), "MMM d")} - {format(new Date(period.periodEnd), "MMM d, yyyy")}
                    </TableCell>
                    <TableCell>{getStatusBadge(period.status)}</TableCell>
                    <TableCell className="text-gray-600">
                      {format(new Date(period.createdAt), "MMM d, yyyy")}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        {period.status === "draft" && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={(e) => {
                              e.stopPropagation();
                              calculatePayrollMutation.mutate(period.id);
                            }}
                            disabled={calculatePayrollMutation.isPending}
                            className="border-gray-300 text-gray-700 hover:bg-gray-100"
                          >
                            <Calculator className="w-3 h-3 mr-1" />
                            Calculate
                          </Button>
                        )}
                        {period.status === "processing" && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={(e) => {
                              e.stopPropagation();
                              calculatePayrollMutation.mutate(period.id);
                            }}
                            disabled={calculatePayrollMutation.isPending}
                            className="border-gray-300 text-gray-700 hover:bg-gray-100"
                          >
                            <Calculator className="w-3 h-3 mr-1" />
                            Recalculate
                          </Button>
                        )}
                        {period.status === "processing" && (
                          <Button
                            size="sm"
                            className="bg-blue-600 text-white hover:bg-blue-700 border-0"
                            onClick={(e) => {
                              e.stopPropagation();
                              approvePayrollMutation.mutate(period.id);
                            }}
                            disabled={approvePayrollMutation.isPending}
                          >
                            <CheckCircle2 className="w-3 h-3 mr-1" />
                            Approve
                          </Button>
                        )}
                        {period.status === "approved" && (
                          <Button
                            size="sm"
                            className="bg-gray-900 text-white hover:bg-gray-800 border-0"
                            onClick={(e) => {
                              e.stopPropagation();
                              lockPayrollMutation.mutate(period.id);
                            }}
                            disabled={lockPayrollMutation.isPending}
                          >
                            <Lock className="w-3 h-3 mr-1" />
                            Lock
                          </Button>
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
            <CardTitle className="text-lg font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>
              Payroll Entries
            </CardTitle>
            <CardDescription className="text-[#c3c8d9]">
              Employee payroll calculations for selected period
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0 relative z-10">
            {entriesLoading ? (
              <div className="p-8 text-center text-[#c3c8d9]">Loading entries...</div>
            ) : entries.length === 0 ? (
              <div className="p-8 text-center text-[#c3c8d9]">
                No payroll entries found. Calculate payroll for this period first.
              </div>
            ) : (
              <>
                <div className="p-4 bg-[rgba(8,13,31,0.4)] border-b border-[rgba(38,52,83,0.3)]">
                  <div className="grid grid-cols-3 gap-4">
                    <div>
                      <p className="text-xs text-[#c3c8d9] mb-1">Total Gross Pay</p>
                      <p className="text-lg font-semibold text-[#f9faff]">
                        {entries[0]?.currency || "PKR"} {totalGrossPay.toFixed(2)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-[#c3c8d9] mb-1">Total Deductions</p>
                      <p className="text-lg font-semibold text-[#f9faff]">
                        {entries[0]?.currency || "PKR"} {totalDeductions.toFixed(2)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-[#c3c8d9] mb-1">Total Net Pay</p>
                      <p className="text-lg font-semibold text-[#f9faff]">
                        {entries[0]?.currency || "PKR"} {totalNetPay.toFixed(2)}
                      </p>
                    </div>
                  </div>
                </div>
                <Table>
                  <TableHeader className="bg-[rgba(8,13,31,0.4)]">
                    <TableRow className="border-b border-[rgba(38,52,83,0.3)]">
                      <TableHead className="text-[#f9faff] font-semibold" style={{ fontFamily: "'Aeonik'" }}>Employee</TableHead>
                      <TableHead className="text-[#f9faff] font-semibold" style={{ fontFamily: "'Aeonik'" }}>Type</TableHead>
                      <TableHead className="text-[#f9faff] font-semibold text-right" style={{ fontFamily: "'Aeonik'" }}>Gross Pay</TableHead>
                      <TableHead className="text-[#f9faff] font-semibold text-right" style={{ fontFamily: "'Aeonik'" }}>Deductions</TableHead>
                      <TableHead className="text-[#f9faff] font-semibold text-right" style={{ fontFamily: "'Aeonik'" }}>Net Pay</TableHead>
                      <TableHead className="text-[#f9faff] font-semibold" style={{ fontFamily: "'Aeonik'" }}>Status</TableHead>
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
                        <TableCell className="text-[#c3c8d9]">{entry.calculationType}</TableCell>
                        <TableCell className="text-right text-[#f9faff] font-medium">
                          {entry.currency} {entry.grossPay.toFixed(2)}
                        </TableCell>
                        <TableCell className="text-right text-[#c3c8d9]">
                          {entry.currency} {(entry.taxDeduction + entry.loanDeduction + entry.advanceDeduction).toFixed(2)}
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
        <DialogContent className="bg-white border border-gray-200 shadow-lg">
          <DialogHeader>
            <DialogTitle className="text-gray-900">Create Payroll Period</DialogTitle>
            <DialogDescription className="text-gray-600">
              Define the start and end dates for the payroll calculation period
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="periodStart" className="text-gray-700">Period Start</Label>
              <Input
                id="periodStart"
                type="date"
                value={periodStart}
                onChange={(e) => setPeriodStart(e.target.value)}
                className="bg-white border-gray-300 text-gray-900"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="periodEnd" className="text-gray-700">Period End</Label>
              <Input
                id="periodEnd"
                type="date"
                value={periodEnd}
                onChange={(e) => setPeriodEnd(e.target.value)}
                className="bg-white border-gray-300 text-gray-900"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="notes" className="text-gray-700">Notes (Optional)</Label>
              <Input
                id="notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Add any notes about this period"
                className="bg-white border-gray-300 text-gray-900"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setCreatePeriodOpen(false)}
              className="border-gray-300 text-gray-700 hover:bg-gray-100"
            >
              Cancel
            </Button>
            <Button
              onClick={handleCreatePeriod}
              disabled={createPeriodMutation.isPending}
              className="bg-gray-900 text-white hover:bg-gray-800 border-0"
            >
              {createPeriodMutation.isPending ? "Creating..." : "Create Period"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Payroll Breakdown Drawer */}
      {selectedPeriodId && periods.find((p) => p.id === selectedPeriodId) && (
        <PayrollBreakdownDrawer
          open={breakdownDrawerOpen}
          onOpenChange={setBreakdownDrawerOpen}
          entry={selectedEntry}
          periodStart={periods.find((p) => p.id === selectedPeriodId)?.periodStart}
          periodEnd={periods.find((p) => p.id === selectedPeriodId)?.periodEnd}
        />
      )}
      </div>
    </div>
  );
}

