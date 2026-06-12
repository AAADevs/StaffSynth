import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Search, Wallet, TrendingDown, Users } from "lucide-react";
import PayrollTabs from "@/components/payroll/PayrollTabs";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";

type EmployeeLoan = {
  id: string;
  employeeId: string;
  loanType: "loan" | "advance";
  totalAmount: number;
  monthlyDeduction: number;
  remainingBalance: number;
  startDate: string;
  status: string;
  notes?: string;
  employeeName?: string;
  employee?: {
    id: string;
    firstName: string;
    lastName: string;
    employeeId?: string;
  };
};

type Employee = {
  id: string;
  firstName: string;
  lastName: string;
  employeeId?: string;
};

function formatAmount(value: number) {
  return Number(value || 0).toLocaleString("en-PK", { maximumFractionDigits: 0 });
}

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-PK", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/);
  return `${parts[0]?.[0] ?? ""}${parts[1]?.[0] ?? ""}`.toUpperCase() || "EE";
}

function statusBadgeClass(status: string) {
  switch (status) {
    case "active":
      return "bg-[rgba(47,140,255,0.15)] text-[#2f8cff] border-[rgba(47,140,255,0.3)]";
    case "completed":
      return "bg-[rgba(34,197,94,0.15)] text-[#22c55e] border-[rgba(34,197,94,0.3)]";
    case "cancelled":
      return "bg-[rgba(239,68,68,0.15)] text-[#ef4444] border-[rgba(239,68,68,0.3)]";
    default:
      return "bg-[rgba(234,179,8,0.15)] text-[#eab308] border-[rgba(234,179,8,0.3)]";
  }
}

const emptyForm = {
  employeeId: "",
  loanType: "loan" as "loan" | "advance",
  totalAmount: "",
  monthlyDeduction: "",
  startDate: new Date().toISOString().split("T")[0],
  notes: "",
};

export default function LoansAdvancesPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | "loan" | "advance">("all");
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);

  const loansQueryKey = ["/api/employee-loans"] as const;

  const { data: loans = [], isLoading } = useQuery<EmployeeLoan[]>({
    queryKey: loansQueryKey,
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/employee-loans");
      return await res.json();
    },
  });

  const { data: employees = [] } = useQuery<Employee[]>({
    queryKey: ["/api/employees"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/employees");
      return await res.json();
    },
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/employee-loans", {
        employeeId: form.employeeId,
        loanType: form.loanType,
        totalAmount: Number(form.totalAmount),
        monthlyDeduction: Number(form.monthlyDeduction),
        startDate: form.startDate,
        notes: form.notes || undefined,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to create record");
      }
      return await res.json();
    },
    onSuccess: () => {
      toast({ title: "Created", description: "Loan/advance record saved successfully." });
      setIsDialogOpen(false);
      setForm(emptyForm);
      queryClient.invalidateQueries({ queryKey: loansQueryKey });
    },
    onError: (error: Error) => {
      toast({ title: "Failed", description: error.message, variant: "destructive" });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const res = await apiRequest("PATCH", `/api/employee-loans/${id}`, { status });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to update record");
      }
      return await res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: loansQueryKey });
    },
    onError: (error: Error) => {
      toast({ title: "Update failed", description: error.message, variant: "destructive" });
    },
  });

  const filteredLoans = useMemo(() => {
    return loans.filter((loan) => {
      const name = loan.employeeName ?? "";
      const matchesSearch =
        name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        loan.employeeId.toLowerCase().includes(searchTerm.toLowerCase());
      const matchesType = typeFilter === "all" || loan.loanType === typeFilter;
      return matchesSearch && matchesType;
    });
  }, [loans, searchTerm, typeFilter]);

  const stats = useMemo(() => {
    const active = loans.filter((l) => l.status === "active");
    const loansOnly = active.filter((l) => l.loanType === "loan");
    const advancesOnly = active.filter((l) => l.loanType === "advance");
    const outstanding = active.reduce((sum, l) => sum + Number(l.remainingBalance || 0), 0);
    return {
      activeCount: active.length,
      loanCount: loansOnly.length,
      advanceCount: advancesOnly.length,
      outstanding,
    };
  }, [loans]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.employeeId || !form.totalAmount || !form.monthlyDeduction) {
      toast({
        title: "Missing fields",
        description: "Please fill employee, amount, and monthly deduction.",
        variant: "destructive",
      });
      return;
    }
    createMutation.mutate();
  };

  return (
    <div className="relative w-full max-w-none" style={{ fontFamily: "'Aeonik', sans-serif" }}>
      <PayrollTabs activeTab="loans" />

      <div className="relative bg-[rgba(8,13,31,0.6)] rounded-[16px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] overflow-hidden px-[25px] pb-6">
        <div className="absolute bg-[rgba(178,76,255,0.08)] blur-[100px] filter left-[-120px] rounded-full w-[400px] h-[400px] top-[80px] pointer-events-none" />
        <div className="absolute bg-[rgba(47,140,255,0.08)] blur-[100px] filter right-[-80px] rounded-full w-[320px] h-[320px] top-[200px] pointer-events-none" />

        <div className="relative pt-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
            <div className="rounded-[12px] border border-[rgba(38,52,83,0.4)] bg-[rgba(14,22,42,0.5)] p-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-[10px] bg-[rgba(178,76,255,0.15)] flex items-center justify-center">
                  <Users className="w-5 h-5 text-[#b24cff]" />
                </div>
                <div>
                  <p className="text-[12px] text-[#c3c8d9]">Active Records</p>
                  <p className="text-[20px] text-[#f9faff] font-medium">{stats.activeCount}</p>
                </div>
              </div>
            </div>
            <div className="rounded-[12px] border border-[rgba(38,52,83,0.4)] bg-[rgba(14,22,42,0.5)] p-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-[10px] bg-[rgba(47,140,255,0.15)] flex items-center justify-center">
                  <Wallet className="w-5 h-5 text-[#2f8cff]" />
                </div>
                <div>
                  <p className="text-[12px] text-[#c3c8d9]">Loans / Advances</p>
                  <p className="text-[20px] text-[#f9faff] font-medium">
                    {stats.loanCount} / {stats.advanceCount}
                  </p>
                </div>
              </div>
            </div>
            <div className="rounded-[12px] border border-[rgba(38,52,83,0.4)] bg-[rgba(14,22,42,0.5)] p-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-[10px] bg-[rgba(34,197,94,0.15)] flex items-center justify-center">
                  <TrendingDown className="w-5 h-5 text-[#22c55e]" />
                </div>
                <div>
                  <p className="text-[12px] text-[#c3c8d9]">Outstanding Balance</p>
                  <p className="text-[20px] text-[#f9faff] font-medium">
                    Rs {formatAmount(stats.outstanding)}
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
            <h3 className="text-[16px] text-[#f9faff]">Loans & Advances</h3>

            <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
              <Select
                value={typeFilter}
                onValueChange={(v) => setTypeFilter(v as "all" | "loan" | "advance")}
              >
                <SelectTrigger className="w-[140px] h-[36px] bg-[rgba(14,22,42,0.6)] border-[rgba(38,52,83,0.5)] text-[#c3c8d9]">
                  <SelectValue placeholder="Type" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Types</SelectItem>
                  <SelectItem value="loan">Loans</SelectItem>
                  <SelectItem value="advance">Advances</SelectItem>
                </SelectContent>
              </Select>

              <div className="relative bg-[rgba(14,22,42,0.6)] h-[36px] rounded-[10px] w-full sm:w-[260px]">
                <Search className="absolute left-[15px] top-1/2 -translate-y-1/2 w-4 h-4 text-[rgba(195,200,217,0.5)]" />
                <Input
                  placeholder="Search employees..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="absolute inset-0 bg-transparent border-0 pl-[42px] pr-4 text-[14px] text-[rgba(195,200,217,0.7)] placeholder:text-[rgba(195,200,217,0.5)] focus-visible:ring-0 focus-visible:ring-offset-0 h-full"
                />
              </div>

              <PurpleLiquidButton onClick={() => setIsDialogOpen(true)} className="h-[36px] px-4">
                <Plus className="w-4 h-4 mr-2" />
                Add New
              </PurpleLiquidButton>
            </div>
          </div>

          {isLoading ? (
            <div className="space-y-2">
              {[...Array(5)].map((_, i) => (
                <Skeleton key={i} className="h-16 w-full rounded-[10px]" />
              ))}
            </div>
          ) : filteredLoans.length === 0 ? (
            <div className="text-center py-16 text-[#c3c8d9]">
              <Wallet className="w-12 h-12 mx-auto mb-3 opacity-40" />
              <p className="text-[15px]">No loans or advances found</p>
              <p className="text-[13px] mt-1 opacity-70">Create one using the Add New button</p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-[12px] border border-[rgba(38,52,83,0.4)]">
              <table className="w-full min-w-[900px]">
                <thead>
                  <tr className="bg-[rgba(14,22,42,0.8)] text-[12px] text-[#c3c8d9] uppercase tracking-wide">
                    <th className="text-left px-4 py-3 font-medium">Employee</th>
                    <th className="text-left px-4 py-3 font-medium">Type</th>
                    <th className="text-right px-4 py-3 font-medium">Total Amount</th>
                    <th className="text-right px-4 py-3 font-medium">Monthly Deduction</th>
                    <th className="text-right px-4 py-3 font-medium">Remaining</th>
                    <th className="text-left px-4 py-3 font-medium">Start Date</th>
                    <th className="text-left px-4 py-3 font-medium">Status</th>
                    <th className="text-right px-4 py-3 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLoans.map((loan) => {
                    const name =
                      loan.employeeName ??
                      (loan.employee
                        ? `${loan.employee.firstName} ${loan.employee.lastName}`.trim()
                        : "Unknown");
                    return (
                      <tr
                        key={loan.id}
                        className="border-t border-[rgba(38,52,83,0.3)] hover:bg-[rgba(14,22,42,0.4)] transition-colors"
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-full bg-[rgba(178,76,255,0.2)] text-[#b24cff] text-[12px] font-medium flex items-center justify-center">
                              {getInitials(name)}
                            </div>
                            <div>
                              <p className="text-[14px] text-[#f9faff]">{name}</p>
                              {loan.employee?.employeeId && (
                                <p className="text-[11px] text-[#c3c8d9]">{loan.employee.employeeId}</p>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span className="text-[13px] text-[#c3c8d9] capitalize">{loan.loanType}</span>
                        </td>
                        <td className="px-4 py-3 text-right text-[14px] text-[#f9faff]">
                          {formatAmount(loan.totalAmount)}
                        </td>
                        <td className="px-4 py-3 text-right text-[14px] text-[#f9faff]">
                          {formatAmount(loan.monthlyDeduction)}
                        </td>
                        <td className="px-4 py-3 text-right text-[14px] text-[#f9faff]">
                          {formatAmount(loan.remainingBalance)}
                        </td>
                        <td className="px-4 py-3 text-[13px] text-[#c3c8d9]">
                          {formatDate(loan.startDate)}
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant="outline" className={statusBadgeClass(loan.status)}>
                            {loan.status}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-right">
                          {loan.status === "active" && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-[12px] text-[#2f8cff] hover:text-[#2f8cff] hover:bg-[rgba(47,140,255,0.1)]"
                              disabled={updateMutation.isPending}
                              onClick={() =>
                                updateMutation.mutate({ id: loan.id, status: "completed" })
                              }
                            >
                              Mark Completed
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {!isLoading && filteredLoans.length > 0 && (
            <p className="text-[12px] text-[#c3c8d9] mt-4 text-right">
              Showing {filteredLoans.length} of {loans.length} records
            </p>
          )}
        </div>
      </div>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)] text-[#f9faff] sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Add Loan or Advance
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label className="text-[#c3c8d9]">Employee</Label>
              <Select
                value={form.employeeId}
                onValueChange={(v) => setForm((f) => ({ ...f, employeeId: v }))}
              >
                <SelectTrigger className="bg-[rgba(14,22,42,0.8)] border-[rgba(38,52,83,0.5)]">
                  <SelectValue placeholder="Select employee" />
                </SelectTrigger>
                <SelectContent>
                  {employees.map((emp) => (
                    <SelectItem key={emp.id} value={emp.id}>
                      {emp.firstName} {emp.lastName}
                      {emp.employeeId ? ` (${emp.employeeId})` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label className="text-[#c3c8d9]">Type</Label>
              <Select
                value={form.loanType}
                onValueChange={(v) =>
                  setForm((f) => ({ ...f, loanType: v as "loan" | "advance" }))
                }
              >
                <SelectTrigger className="bg-[rgba(14,22,42,0.8)] border-[rgba(38,52,83,0.5)]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="loan">Loan</SelectItem>
                  <SelectItem value="advance">Advance</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className="text-[#c3c8d9]">Total Amount</Label>
                <Input
                  type="number"
                  min="1"
                  value={form.totalAmount}
                  onChange={(e) => setForm((f) => ({ ...f, totalAmount: e.target.value }))}
                  className="bg-[rgba(14,22,42,0.8)] border-[rgba(38,52,83,0.5)]"
                  placeholder="50000"
                />
              </div>
              <div className="space-y-2">
                <Label className="text-[#c3c8d9]">Monthly Deduction</Label>
                <Input
                  type="number"
                  min="1"
                  value={form.monthlyDeduction}
                  onChange={(e) => setForm((f) => ({ ...f, monthlyDeduction: e.target.value }))}
                  className="bg-[rgba(14,22,42,0.8)] border-[rgba(38,52,83,0.5)]"
                  placeholder="5000"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-[#c3c8d9]">Start Date</Label>
              <Input
                type="date"
                value={form.startDate}
                onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value }))}
                className="bg-[rgba(14,22,42,0.8)] border-[rgba(38,52,83,0.5)]"
              />
            </div>

            <div className="space-y-2">
              <Label className="text-[#c3c8d9]">Notes (optional)</Label>
              <Textarea
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                className="bg-[rgba(14,22,42,0.8)] border-[rgba(38,52,83,0.5)] min-h-[80px]"
                placeholder="Reason or additional details..."
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setIsDialogOpen(false)}
                disabled={createMutation.isPending}
              >
                Cancel
              </Button>
              <PurpleLiquidButton type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending ? "Saving..." : "Save"}
              </PurpleLiquidButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
