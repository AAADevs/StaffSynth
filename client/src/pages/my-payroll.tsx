/**
 * My Payroll Page
 * 
 * Employee self-service page showing:
 * - Salary history with period details
 * - Earnings and deductions breakdown
 * - Download salary slip as PDF
 */

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Download, DollarSign, FileText, Loader2 } from "lucide-react";

interface PayrollEntry {
  id: string | number;
  periodStart?: string;
  periodEnd?: string;
  periodStatus?: string;
  baseSalary?: number;
  grossPay: number;
  netPay: number;
  regularPay?: number;
  overtimePay?: number;
  absentDeduction?: number;
  loanDeduction?: number;
  taxDeduction?: number;
  medicalAllowance?: number;
  transportationAllowance?: number;
  currency?: string;
  status?: string;
  calculatedAt?: string;
  paidAt?: string;
  month?: number;
  year?: number;
}

export default function MyPayroll() {
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [downloadingId, setDownloadingId] = useState<string | number | null>(null);

  const { data: payrollEntries = [], isLoading } = useQuery<PayrollEntry[]>({
    queryKey: ["/api/my/payroll", { year: selectedYear }],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/my/payroll?year=${selectedYear}`);
      return await res.json();
    },
  });

  const downloadSalarySlip = async (entryId: string | number) => {
    setDownloadingId(entryId);
    try {
      const res = await fetch(`/api/my/salary-slip/${entryId}/pdf`);
      if (!res.ok) throw new Error("Failed to generate PDF");

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `salary-slip-${entryId}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error("PDF download failed:", err);
    } finally {
      setDownloadingId(null);
    }
  };

  const formatCurrency = (amount: number | undefined, currency?: string) => {
    if (amount === undefined || amount === null) return '-';
    const cur = currency || 'USD';
    return `${cur} ${amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
  };

  const getStatusColor = (status?: string) => {
    switch (status) {
      case 'paid': return 'bg-green-500/20 text-green-400';
      case 'approved': return 'bg-blue-500/20 text-blue-400';
      case 'draft': return 'bg-yellow-500/20 text-yellow-400';
      default: return 'bg-gray-500/20 text-gray-400';
    }
  };

  // Calculate yearly summary
  const totalGross = payrollEntries.reduce((sum, e) => sum + (e.grossPay || 0), 0);
  const totalNet = payrollEntries.reduce((sum, e) => sum + (e.netPay || 0), 0);
  const totalDeductions = payrollEntries.reduce((sum, e) =>
    sum + (e.absentDeduction || 0) + (e.taxDeduction || 0) + (e.loanDeduction || 0), 0
  );
  const currency = payrollEntries[0]?.currency || 'USD';

  return (
    <div className="w-full max-w-none space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Select value={String(selectedYear)} onValueChange={(v) => setSelectedYear(parseInt(v))}>
            <SelectTrigger className="w-[120px] bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)] text-[#f9faff]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[0, -1, -2, -3].map(offset => {
                const y = new Date().getFullYear() + offset;
                return <SelectItem key={y} value={String(y)}>{y}</SelectItem>;
              })}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Yearly Summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)]">
          <CardContent className="p-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-green-500/20 flex items-center justify-center">
                <DollarSign className="w-5 h-5 text-green-400" />
              </div>
              <div>
                <p className="text-sm text-[#c3c8d9]">Total Gross ({selectedYear})</p>
                <p className="text-xl font-semibold text-[#f9faff]">{formatCurrency(totalGross, currency)}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)]">
          <CardContent className="p-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-red-500/20 flex items-center justify-center">
                <DollarSign className="w-5 h-5 text-red-400" />
              </div>
              <div>
                <p className="text-sm text-[#c3c8d9]">Total Deductions</p>
                <p className="text-xl font-semibold text-[#f9faff]">{formatCurrency(totalDeductions, currency)}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)]">
          <CardContent className="p-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-blue-500/20 flex items-center justify-center">
                <DollarSign className="w-5 h-5 text-blue-400" />
              </div>
              <div>
                <p className="text-sm text-[#c3c8d9]">Total Net Pay</p>
                <p className="text-xl font-semibold text-[#f9faff]">{formatCurrency(totalNet, currency)}</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Payroll Records */}
      <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)]">
        <CardHeader>
          <CardTitle className="text-[#f9faff] text-lg">Salary History</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="text-center py-8">
              <Loader2 className="w-8 h-8 text-[#c3c8d9] animate-spin mx-auto mb-2" />
              <p className="text-[#c3c8d9]">Loading payroll records...</p>
            </div>
          ) : payrollEntries.length > 0 ? (
            <div className="space-y-4">
              {payrollEntries.map(entry => (
                <div
                  key={entry.id}
                  className="border border-[rgba(38,52,83,0.3)] rounded-lg p-4 hover:border-[rgba(47,140,255,0.3)] transition-colors"
                >
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-3">
                      <FileText className="w-5 h-5 text-[#2f8cff]" />
                      <div>
                        <p className="text-sm font-medium text-[#f9faff]">
                          {entry.periodStart && entry.periodEnd
                            ? `${new Date(entry.periodStart).toLocaleDateString()} - ${new Date(entry.periodEnd).toLocaleDateString()}`
                            : entry.month
                              ? `${new Date(0, entry.month - 1).toLocaleString("en-US", { month: "long" })} ${entry.year ?? selectedYear}`
                              : `Payroll #${entry.id}`}
                        </p>
                        {entry.paidAt && (
                          <p className="text-xs text-[#c3c8d9]">
                            Paid: {new Date(entry.paidAt).toLocaleDateString()}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <Badge className={getStatusColor(entry.status)}>
                        {entry.status || 'draft'}
                      </Badge>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => downloadSalarySlip(entry.id)}
                        disabled={downloadingId === entry.id}
                        className="border-[rgba(38,52,83,0.3)] text-[#2f8cff] hover:bg-[#2f8cff]/10"
                      >
                        {downloadingId === entry.id ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Download className="w-4 h-4" />
                        )}
                        <span className="ml-2 hidden sm:inline">Download PDF</span>
                      </Button>
                    </div>
                  </div>

                  {/* Earnings/Deductions Grid */}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-3 text-sm">
                    {entry.baseSalary !== undefined && (
                      <div>
                        <p className="text-xs text-[#c3c8d9]">Base Salary</p>
                        <p className="text-[#f9faff]">{formatCurrency(entry.baseSalary, entry.currency)}</p>
                      </div>
                    )}
                    {entry.overtimePay !== undefined && entry.overtimePay > 0 && (
                      <div>
                        <p className="text-xs text-[#c3c8d9]">Overtime</p>
                        <p className="text-green-400">+{formatCurrency(entry.overtimePay, entry.currency)}</p>
                      </div>
                    )}
                    {entry.absentDeduction !== undefined && entry.absentDeduction > 0 && (
                      <div>
                        <p className="text-xs text-[#c3c8d9]">Absent Deduction</p>
                        <p className="text-red-400">-{formatCurrency(entry.absentDeduction, entry.currency)}</p>
                      </div>
                    )}
                    {entry.taxDeduction !== undefined && entry.taxDeduction > 0 && (
                      <div>
                        <p className="text-xs text-[#c3c8d9]">Tax</p>
                        <p className="text-red-400">-{formatCurrency(entry.taxDeduction, entry.currency)}</p>
                      </div>
                    )}
                  </div>

                  {/* Net Pay */}
                  <div className="flex items-center justify-between mt-3 pt-3 border-t border-[rgba(38,52,83,0.3)]">
                    <span className="text-sm font-medium text-[#c3c8d9]">Net Pay</span>
                    <span className="text-lg font-bold text-[#2f8cff]">
                      {formatCurrency(entry.netPay, entry.currency)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-center py-8">
              <DollarSign className="w-8 h-8 text-[#c3c8d9] mx-auto mb-2" />
              <p className="text-[#c3c8d9]">No payroll records for {selectedYear}</p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
