import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Search } from "lucide-react";
import PayrollTable from "@/components/payroll/PayrollTable";
import PayrollTabs from "@/components/payroll/PayrollTabs";
import PayrollCards from "@/components/payroll/PayrollCards";
import SavePayrollDialog from "@/components/payroll/SavePayrollDialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { usePermissions } from "@/hooks/usePermissions";

export type PayrollDraftRow = {
  employeeId: string;
  employeeName: string;
  totalHours: string;
  basicSalary: string;
  medical: string;
  transport: string;
  hoursPay: string;
  grossSalary: string;
  tax: string;
  netSalary: string;
  presentDays?: number;
};

function getMonthPeriod(year: string, month: string) {
  const startDate = `${year}-${month}-01`;
  const endDate = new Date(parseInt(year, 10), parseInt(month, 10), 0)
    .toISOString()
    .split("T")[0];
  return { startDate, endDate };
}

function formatDisplayDate(isoDate: string) {
  const [y, m, d] = isoDate.split("-");
  return `${m}/${d}/${y}`;
}

export default function PayrollPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { hasPermission } = usePermissions();
  const canSavePayroll = hasPermission("payroll", "edit");

  const today = new Date();
  const lastMonthDate = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const [year, setYear] = useState(lastMonthDate.getFullYear().toString());
  const [month, setMonth] = useState((lastMonthDate.getMonth() + 1).toString().padStart(2, "0"));
  const [searchTerm, setSearchTerm] = useState("");
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [selectedRow, setSelectedRow] = useState<PayrollDraftRow | null>(null);

  const { startDate, endDate } = useMemo(() => getMonthPeriod(year, month), [year, month]);

  const draftQueryKey = ["/api/payroll/draft", year, month] as const;

  const { data: payrollDrafts = [], isLoading } = useQuery<PayrollDraftRow[]>({
    queryKey: draftQueryKey,
    queryFn: async () => {
      const res = await apiRequest(
        "GET",
        `/api/payroll/draft?startDate=${startDate}&endDate=${endDate}`,
      );
      return await res.json();
    },
  });

  const calculateMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest(
        "GET",
        `/api/payroll/draft?startDate=${startDate}&endDate=${endDate}`,
      );
      return await res.json();
    },
    onSuccess: (data: PayrollDraftRow[]) => {
      queryClient.setQueryData(draftQueryKey, data);
      toast({
        title: "Payroll calculated",
        description: `Draft generated for ${data.length} employee(s).`,
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Calculation failed",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const saveMutation = useMutation({
    mutationFn: async (row: PayrollDraftRow) => {
      const res = await apiRequest("POST", "/api/payroll/save", {
        employeeId: row.employeeId,
        month: parseInt(month, 10),
        year: parseInt(year, 10),
        totalHours: row.totalHours,
        grossSalary: row.grossSalary,
        netSalary: row.netSalary,
        presentDays: row.presentDays ?? 0,
      });
      return await res.json();
    },
    onSuccess: () => {
      toast({
        title: "Payroll saved",
        description: `Record saved for ${selectedRow?.employeeName}.`,
      });
      setIsDialogOpen(false);
      setSelectedRow(null);
      queryClient.invalidateQueries({ queryKey: draftQueryKey });
    },
    onError: (error: Error) => {
      toast({
        title: "Save failed",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const filteredReport = payrollDrafts.filter(
    (emp) =>
      emp.employeeName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      String(emp.employeeId).toLowerCase().includes(searchTerm.toLowerCase()),
  );

  const totalNet = payrollDrafts.reduce((sum, row) => sum + Number(row.netSalary || 0), 0);
  const totalGross = payrollDrafts.reduce((sum, row) => sum + Number(row.grossSalary || 0), 0);

  const handleOpenSaveDialog = (row: PayrollDraftRow) => {
    setSelectedRow(row);
    setIsDialogOpen(true);
  };

  return (
    <div className="relative w-full max-w-none" style={{ fontFamily: "'Aeonik', sans-serif" }}>
      <PayrollTabs activeTab="payroll" />

      <div className="relative bg-[rgba(8,13,31,0.6)] rounded-[16px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] overflow-hidden px-[25px] pb-6">
        <div className="absolute bg-[rgba(178,76,255,0.08)] blur-[100px] filter left-[-120px] rounded-full w-[400px] h-[400px] top-[80px] pointer-events-none" />
        <div className="absolute bg-[rgba(47,140,255,0.08)] blur-[100px] filter right-[-80px] rounded-full w-[320px] h-[320px] top-[200px] pointer-events-none" />

        <div className="relative pt-5">
          <PayrollCards
            year={year}
            month={month}
            onYearChange={setYear}
            onMonthChange={setMonth}
            periodStart={formatDisplayDate(startDate)}
            periodEnd={formatDisplayDate(endDate)}
            isCalculating={calculateMutation.isPending}
            onCalculate={() => calculateMutation.mutate()}
            employeeCount={payrollDrafts.length}
            totalNet={totalNet}
            totalGross={totalGross}
          />

          <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
            <h3 className="text-[16px] text-[#f9faff]">Calculated Results</h3>

            <div className="relative bg-[rgba(14,22,42,0.6)] h-[36px] rounded-[10px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1)] w-full sm:w-[320px]">
              <Search className="absolute left-[15px] top-1/2 -translate-y-1/2 w-4 h-4 text-[rgba(195,200,217,0.5)]" />
              <Input
                placeholder="Search employees..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="absolute inset-0 bg-transparent border-0 pl-[42px] pr-4 text-[14px] text-[rgba(195,200,217,0.7)] placeholder:text-[rgba(195,200,217,0.5)] focus-visible:ring-0 focus-visible:ring-offset-0 h-full"
              />
            </div>
          </div>

          {isLoading ? (
            <div className="space-y-2">
              {[...Array(5)].map((_, i) => (
                <Skeleton key={i} className="h-16 w-full rounded-[10px]" />
              ))}
            </div>
          ) : (
            <PayrollTable data={filteredReport} onSave={handleOpenSaveDialog} canSave={canSavePayroll} />
          )}

          {!isLoading && filteredReport.length > 0 && (
            <p className="text-[12px] text-[#c3c8d9] mt-4 text-right">
              Showing {filteredReport.length} of {payrollDrafts.length} employees
            </p>
          )}
        </div>
      </div>

      <SavePayrollDialog
        isOpen={isDialogOpen}
        onClose={() => {
          if (!saveMutation.isPending) {
            setIsDialogOpen(false);
            setSelectedRow(null);
          }
        }}
        onConfirm={() => {
          if (selectedRow) saveMutation.mutate(selectedRow);
        }}
        employeeName={selectedRow?.employeeName}
        netSalary={selectedRow?.netSalary}
        isSaving={saveMutation.isPending}
      />
    </div>
  );
}
