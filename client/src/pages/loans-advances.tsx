import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Search, Wallet, TrendingDown, Users, Archive, ArchiveRestore, Pencil, MoreHorizontal, CheckCircle2 } from "lucide-react";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
  isArchived?: boolean;
  archivedAt?: string | null;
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

function recordLabel(type: "loan" | "advance") {
  return type === "advance" ? "Advance" : "Loan";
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
  remainingBalance: "",
  startDate: new Date().toISOString().split("T")[0],
  notes: "",
  status: "active",
};

function toDateInputValue(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return new Date().toISOString().split("T")[0];
  return date.toISOString().split("T")[0];
}

function loanToForm(loan: EmployeeLoan) {
  return {
    employeeId: loan.employeeId,
    loanType: loan.loanType,
    totalAmount: String(loan.totalAmount),
    monthlyDeduction: String(loan.monthlyDeduction),
    remainingBalance: String(loan.remainingBalance),
    startDate: toDateInputValue(loan.startDate),
    notes: loan.notes ?? "",
    status: loan.status,
  };
}

export default function LoansAdvancesPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState(() => {
    if (typeof window === "undefined") return "";
    return new URLSearchParams(window.location.search).get("employee") || "";
  });
  const [typeFilter, setTypeFilter] = useState<"all" | "loan" | "advance">("all");
  const [archiveView, setArchiveView] = useState<"active" | "archived">("active");
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingLoan, setEditingLoan] = useState<EmployeeLoan | null>(null);
  const [form, setForm] = useState(emptyForm);

  const isEditMode = editingLoan != null;

  const loansQueryKey = ["/api/employee-loans", archiveView] as const;
  const statsQueryKey = ["/api/employee-loans", "stats"] as const;

  const { data: loans = [], isLoading } = useQuery<EmployeeLoan[]>({
    queryKey: loansQueryKey,
    queryFn: async () => {
      const archived = archiveView === "archived" ? "true" : "false";
      const res = await apiRequest("GET", `/api/employee-loans?archived=${archived}`);
      return await res.json();
    },
  });

  const { data: activeLoans = [] } = useQuery<EmployeeLoan[]>({
    queryKey: statsQueryKey,
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/employee-loans?archived=false");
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
      toast({
        title: "Success",
        description: `${recordLabel(form.loanType)} created successfully.`,
      });
      closeDialog();
      queryClient.invalidateQueries({ queryKey: loansQueryKey });
      queryClient.invalidateQueries({ queryKey: statsQueryKey });
    },
    onError: (error: Error) => {
      toast({ title: "Failed", description: error.message, variant: "destructive" });
    },
  });

  const editMutation = useMutation({
    mutationFn: async () => {
      if (!editingLoan) throw new Error("No record selected");
      const res = await apiRequest("PATCH", `/api/employee-loans/${editingLoan.id}`, {
        loanType: form.loanType,
        totalAmount: Number(form.totalAmount),
        monthlyDeduction: Number(form.monthlyDeduction),
        remainingBalance: Number(form.remainingBalance),
        startDate: form.startDate,
        notes: form.notes || undefined,
        status: form.status,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to update record");
      }
      return await res.json();
    },
    onSuccess: () => {
      toast({
        title: "Success",
        description: `${recordLabel(form.loanType)} updated successfully.`,
      });
      closeDialog();
      queryClient.invalidateQueries({ queryKey: ["/api/employee-loans"] });
    },
    onError: (error: Error) => {
      toast({ title: "Update failed", description: error.message, variant: "destructive" });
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
      queryClient.invalidateQueries({ queryKey: statsQueryKey });
    },
    onError: (error: Error) => {
      toast({ title: "Update failed", description: error.message, variant: "destructive" });
    },
  });

  const archiveMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("PATCH", `/api/employee-loans/${id}/archive`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to archive record");
      }
      return await res.json();
    },
    onSuccess: () => {
      toast({ title: "Archived", description: "Record moved to archive." });
      queryClient.invalidateQueries({ queryKey: ["/api/employee-loans"] });
    },
    onError: (error: Error) => {
      toast({ title: "Archive failed", description: error.message, variant: "destructive" });
    },
  });

  const restoreMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("PATCH", `/api/employee-loans/${id}/restore`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to restore record");
      }
      return await res.json();
    },
    onSuccess: () => {
      toast({ title: "Restored", description: "Record restored from archive." });
      queryClient.invalidateQueries({ queryKey: ["/api/employee-loans"] });
    },
    onError: (error: Error) => {
      toast({ title: "Restore failed", description: error.message, variant: "destructive" });
    },
  });

  const filteredLoans = useMemo(() => {
    const term = searchTerm.toLowerCase();
    return loans.filter((loan) => {
      const name = loan.employeeName ?? "";
      const matchesSearch =
        !term ||
        name.toLowerCase().includes(term) ||
        String(loan.employeeId || "").toLowerCase().includes(term) ||
        String(loan.employee?.id || "").toLowerCase().includes(term) ||
        String(loan.employee?.employeeId || "").toLowerCase().includes(term);
      const matchesType = typeFilter === "all" || loan.loanType === typeFilter;
      return matchesSearch && matchesType;
    });
  }, [loans, searchTerm, typeFilter]);

  const stats = useMemo(() => {
    const active = activeLoans.filter((l) => l.status === "active");
    const loansOnly = active.filter((l) => l.loanType === "loan");
    const advancesOnly = active.filter((l) => l.loanType === "advance");
    const outstanding = active.reduce((sum, l) => sum + Number(l.remainingBalance || 0), 0);
    return {
      activeCount: active.length,
      loanCount: loansOnly.length,
      advanceCount: advancesOnly.length,
      outstanding,
    };
  }, [activeLoans]);

  const closeDialog = () => {
    setIsDialogOpen(false);
    setEditingLoan(null);
    setForm(emptyForm);
  };

  const openCreateDialog = () => {
    setEditingLoan(null);
    setForm(emptyForm);
    setIsDialogOpen(true);
  };

  const openEditDialog = (loan: EmployeeLoan) => {
    setEditingLoan(loan);
    setForm(loanToForm(loan));
    setIsDialogOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.totalAmount || !form.monthlyDeduction) {
      toast({
        title: "Missing fields",
        description: "Please fill amount and monthly deduction.",
        variant: "destructive",
      });
      return;
    }
    if (!isEditMode && !form.employeeId) {
      toast({
        title: "Missing fields",
        description: "Please select an employee.",
        variant: "destructive",
      });
      return;
    }
    if (isEditMode) {
      editMutation.mutate();
    } else {
      createMutation.mutate();
    }
  };

  const isSaving = createMutation.isPending || editMutation.isPending;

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
                value={archiveView}
                onValueChange={(v) => setArchiveView(v as "active" | "archived")}
              >
                <SelectTrigger className="w-[140px] h-[36px] bg-[rgba(14,22,42,0.6)] border-[rgba(38,52,83,0.5)] text-[#c3c8d9]">
                  <SelectValue placeholder="View" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="archived">Archived</SelectItem>
                </SelectContent>
              </Select>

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

              <PurpleLiquidButton onClick={openCreateDialog} icon={Plus} iconSize={16} height={36}>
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
              <p className="text-[15px]">
                {archiveView === "archived"
                  ? "No archived loans or advances"
                  : "No loans or advances found"}
              </p>
              <p className="text-[13px] mt-1 opacity-70">
                {archiveView === "archived"
                  ? "Archived records will appear here"
                  : "Create one using the Add New button"}
              </p>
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
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 w-8 p-0 text-[#c3c8d9] hover:text-[#f9faff] hover:bg-[rgba(195,200,217,0.1)]"
                              >
                                <MoreHorizontal className="w-4 h-4" />
                                <span className="sr-only">Open actions menu</span>
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent
                              align="end"
                              className="min-w-[180px] bg-[rgba(8,13,31,0.98)] border-[rgba(38,52,83,0.5)] text-[#f9faff]"
                            >
                              {archiveView === "active" && (
                                <>
                                  <DropdownMenuItem
                                    className="cursor-pointer focus:bg-[rgba(47,140,255,0.15)] focus:text-[#f9faff]"
                                    onClick={() => openEditDialog(loan)}
                                  >
                                    <Pencil className="w-4 h-4 text-[#2f8cff]" />
                                    Edit
                                  </DropdownMenuItem>
                                  {loan.status === "active" && (
                                    <DropdownMenuItem
                                      className="cursor-pointer focus:bg-[rgba(47,140,255,0.15)] focus:text-[#f9faff]"
                                      disabled={updateMutation.isPending}
                                      onClick={() =>
                                        updateMutation.mutate({ id: loan.id, status: "completed" })
                                      }
                                    >
                                      <CheckCircle2 className="w-4 h-4 text-[#2f8cff]" />
                                      Mark Completed
                                    </DropdownMenuItem>
                                  )}
                                  <DropdownMenuSeparator className="bg-[rgba(38,52,83,0.5)]" />
                                  <DropdownMenuItem
                                    className="cursor-pointer focus:bg-[rgba(239,68,68,0.15)] focus:text-[#f9faff]"
                                    disabled={archiveMutation.isPending}
                                    onClick={() => archiveMutation.mutate(loan.id)}
                                  >
                                    <Archive className="w-4 h-4 text-[#ef4444]" />
                                    Archive
                                  </DropdownMenuItem>
                                </>
                              )}
                              {archiveView === "archived" && (
                                <DropdownMenuItem
                                  className="cursor-pointer focus:bg-[rgba(34,197,94,0.15)] focus:text-[#f9faff]"
                                  disabled={restoreMutation.isPending}
                                  onClick={() => restoreMutation.mutate(loan.id)}
                                >
                                  <ArchiveRestore className="w-4 h-4 text-[#22c55e]" />
                                  Restore
                                </DropdownMenuItem>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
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

      <Dialog
        open={isDialogOpen}
        onOpenChange={(open) => {
          if (!open) closeDialog();
          else setIsDialogOpen(true);
        }}
      >
        <DialogContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)] text-[#f9faff] sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle style={{ fontFamily: "'Aeonik', sans-serif" }}>
              {isEditMode
                ? `Edit ${recordLabel(form.loanType)}`
                : `Add ${recordLabel(form.loanType)}`}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label className="text-[#c3c8d9]">Employee</Label>
              {isEditMode ? (
                <Input
                  value={
                    editingLoan?.employeeName ??
                    (editingLoan?.employee
                      ? `${editingLoan.employee.firstName} ${editingLoan.employee.lastName}`.trim()
                      : "")
                  }
                  disabled
                  className="bg-[rgba(14,22,42,0.5)] border-[rgba(38,52,83,0.5)] text-[#c3c8d9]"
                />
              ) : (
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
              )}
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

            {isEditMode && (
              <div className="space-y-2">
                <Label className="text-[#c3c8d9]">Remaining Balance</Label>
                <Input
                  type="number"
                  min="0"
                  value={form.remainingBalance}
                  onChange={(e) => setForm((f) => ({ ...f, remainingBalance: e.target.value }))}
                  className="bg-[rgba(14,22,42,0.8)] border-[rgba(38,52,83,0.5)]"
                  placeholder="0"
                />
              </div>
            )}

            {isEditMode && (
              <div className="space-y-2">
                <Label className="text-[#c3c8d9]">Status</Label>
                <Select
                  value={form.status}
                  onValueChange={(v) => setForm((f) => ({ ...f, status: v }))}
                >
                  <SelectTrigger className="bg-[rgba(14,22,42,0.8)] border-[rgba(38,52,83,0.5)]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">Active</SelectItem>
                    <SelectItem value="completed">Completed</SelectItem>
                    <SelectItem value="pending">Pending</SelectItem>
                    <SelectItem value="cancelled">Cancelled</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}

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
                onClick={closeDialog}
                disabled={isSaving}
              >
                Cancel
              </Button>
              <PurpleLiquidButton type="submit" disabled={isSaving}>
                {isSaving ? "Saving..." : isEditMode ? "Save Changes" : "Save"}
              </PurpleLiquidButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
