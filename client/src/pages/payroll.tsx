import { useQuery, useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import type { PayrollRecordWithEmployee, Employee } from "@shared/schema";
import { Calculator, DollarSign, Clock, TrendingUp, CreditCard, Plus, Edit, Trash2 } from "lucide-react";
import { format } from "date-fns";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";

export default function PayrollPage() {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState("payroll");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [calculatedPayroll, setCalculatedPayroll] = useState<any[]>([]);
  const [showSaveConfirm, setShowSaveConfirm] = useState(false);
  const [pendingCalculation, setPendingCalculation] = useState<any | null>(null);
  // Track loan and advance deductions per employee
  const [loanAdvanceMap, setLoanAdvanceMap] = useState<Record<number, { loanDeduction: number; advanceDeduction: number }>>({});
  
  // Loans & Advances management state
  const [showLoanDialog, setShowLoanDialog] = useState(false);
  const [editingLoan, setEditingLoan] = useState<any | null>(null);
  const [loanForm, setLoanForm] = useState({
    employeeId: "",
    loanType: "loan" as "loan" | "advance",
    totalAmount: "",
    monthlyDeduction: "",
    startDate: "",
    notes: "",
  });

  const { data: payrollRecords, isLoading } = useQuery<PayrollRecordWithEmployee[]>({
    queryKey: ["/api/payroll"],
  });

  // Fetch employees for loan/advance management
  const { data: employees = [] } = useQuery<Employee[]>({
    queryKey: ["/api/employees"],
  });

  // Fetch company settings to get default currency
  const { data: companySettings } = useQuery<{ defaultCurrency?: string }>({
    queryKey: ["/api/settings/company"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/settings/company");
      if (!res.ok) return { defaultCurrency: "PKR" };
      return await res.json();
    },
  });

  // Fetch loans and advances
  const { data: loans = [], isLoading: loansLoading, refetch: refetchLoans } = useQuery<any[]>({
    queryKey: ["/api/employee-loans"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/employee-loans");
      if (!res.ok) throw new Error("Failed to fetch loans");
      return await res.json();
    },
  });

  // Get default currency from settings
  const defaultCurrency = companySettings?.defaultCurrency || "PKR";

  const calculateMutation = useMutation({
    mutationFn: async () => {
      if (!startDate || !endDate) {
        throw new Error("Please select start and end dates");
      }
      const res = await apiRequest("POST", "/api/payroll/calculate", {
        startDate,
        endDate,
        loanAdvanceMap: Object.keys(loanAdvanceMap).length > 0 ? loanAdvanceMap : undefined,
      });
      return await res.json();
    },
    onSuccess: (data: any) => {
      const payrollData = Array.isArray(data) ? data : [data];
      setCalculatedPayroll(payrollData);
      // Initialize loan/advance map with existing values or zeros
      const newMap: Record<number, { loanDeduction: number; advanceDeduction: number }> = {};
      payrollData.forEach((calc: any) => {
        const empId = calc.employee?.id;
        if (empId) {
          newMap[empId] = {
            loanDeduction: loanAdvanceMap[empId]?.loanDeduction || calc.loanDeduction || 0,
            advanceDeduction: loanAdvanceMap[empId]?.advanceDeduction || calc.advanceDeduction || 0,
          };
        }
      });
      setLoanAdvanceMap(newMap);
      toast({
        title: "Success",
        description: "Payroll calculated successfully",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to calculate payroll",
        variant: "destructive",
      });
    },
  });

  const generateRecordMutation = useMutation({
    mutationFn: async (calculation: any) => {
      const empId = calculation.employee.id;
      const deductions = loanAdvanceMap[empId] || { loanDeduction: 0, advanceDeduction: 0 };
      // Recalculate net salary with current loan/advance deductions
      const netSalary = calculation.grossSalary - calculation.taxDeduction - deductions.loanDeduction - deductions.advanceDeduction;
      return await apiRequest("POST", "/api/payroll", {
        employeeId: empId,
        payPeriodStart: startDate,
        payPeriodEnd: endDate,
        regularHours: calculation.regularHours.toString(),
        overtimeHours: calculation.overtimeHours.toString(),
        totalHours: calculation.totalHours.toString(),
        // Salary components
        basicSalary: calculation.basicSalary.toString(),
        medicalAllowance: calculation.medicalAllowance.toString(),
        transportationAllowance: calculation.transportationAllowance.toString(),
        // Hours-based pay
        regularPay: calculation.regularPay.toString(),
        overtimePay: calculation.overtimePay.toString(),
        // Calculated totals
        grossSalary: calculation.grossSalary.toString(),
        taxDeduction: calculation.taxDeduction.toString(),
        loanDeduction: deductions.loanDeduction.toString(),
        advanceDeduction: deductions.advanceDeduction.toString(),
        netSalary: netSalary.toString(),
        totalPay: netSalary.toString(),
        currency: calculation.currency || "USD",
        status: "pending",
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/payroll"] });
      toast({
        title: "Success",
        description: "Payroll record created successfully",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to create payroll record",
        variant: "destructive",
      });
    },
  });

  const getStatusColor = (status: string) => {
    switch (status) {
      case "paid":
        return "bg-green-500/10 text-green-700 dark:text-green-400";
      case "approved":
        return "bg-blue-500/10 text-blue-700 dark:text-blue-400";
      default:
        return "bg-yellow-500/10 text-yellow-700 dark:text-yellow-400";
    }
  };

  const formatCurrency = (value: string | number, currency: string = "USD") => {
    const num = typeof value === "string" ? parseFloat(value) : value;
    
    // Map currency codes to locales for better formatting
    const localeMap: Record<string, string> = {
      USD: "en-US",
      PKR: "en-PK",
      AED: "ar-AE",
      EUR: "de-DE",
    };
    
    const locale = localeMap[currency] || "en-US";
    
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: currency,
    }).format(num);
  };

  const formatHours = (value: string | number) => {
    const num = typeof value === "string" ? parseFloat(value) : value;
    return `${num.toFixed(2)} hrs`;
  };

  // Loan/Advance mutations
  const createLoanMutation = useMutation({
    mutationFn: async (data: any) => {
      const res = await apiRequest("POST", "/api/employee-loans", data);
      if (!res.ok) throw new Error("Failed to create loan/advance");
      return await res.json();
    },
    onSuccess: () => {
      toast({ title: "Success", description: "Loan/Advance created successfully" });
      refetchLoans();
      setShowLoanDialog(false);
      resetLoanForm();
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  const updateLoanMutation = useMutation({
    mutationFn: async ({ id, data }: { id: number; data: any }) => {
      const res = await apiRequest("PATCH", `/api/employee-loans/${id}`, data);
      if (!res.ok) throw new Error("Failed to update loan/advance");
      return await res.json();
    },
    onSuccess: () => {
      toast({ title: "Success", description: "Loan/Advance updated successfully" });
      refetchLoans();
      setShowLoanDialog(false);
      setEditingLoan(null);
      resetLoanForm();
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  const deleteLoanMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await apiRequest("DELETE", `/api/employee-loans/${id}`);
      if (!res.ok) throw new Error("Failed to delete loan/advance");
    },
    onSuccess: () => {
      toast({ title: "Success", description: "Loan/Advance deleted successfully" });
      refetchLoans();
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  const resetLoanForm = () => {
    setLoanForm({
      employeeId: "",
      loanType: "loan",
      totalAmount: "",
      monthlyDeduction: "",
      startDate: "",
      notes: "",
    });
    setEditingLoan(null);
  };

  const openLoanDialog = (loan?: any) => {
    if (loan) {
      setEditingLoan(loan);
      setLoanForm({
        employeeId: loan.employeeId.toString(),
        loanType: loan.loanType,
        totalAmount: loan.totalAmount.toString(),
        monthlyDeduction: loan.monthlyDeduction.toString(),
        startDate: format(new Date(loan.startDate), "yyyy-MM-dd"),
        notes: loan.notes || "",
      });
    } else {
      resetLoanForm();
    }
    setShowLoanDialog(true);
  };

  const handleLoanSubmit = () => {
    const data = {
      employeeId: parseInt(loanForm.employeeId),
      loanType: loanForm.loanType,
      totalAmount: parseFloat(loanForm.totalAmount),
      monthlyDeduction: parseFloat(loanForm.monthlyDeduction),
      startDate: loanForm.startDate,
      notes: loanForm.notes || undefined,
    };

    if (editingLoan) {
      updateLoanMutation.mutate({ id: editingLoan.id, data });
    } else {
      createLoanMutation.mutate(data);
    }
  };

  return (
    <div className="relative w-[calc(100%+2rem)] -mx-2 max-w-none" style={{ fontFamily: "'Aeonik', sans-serif" }}>
      {/* Main Container */}
      <div className="relative bg-[rgba(8,13,31,0.6)] rounded-[16px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] overflow-hidden px-[25px] py-[25px]">
        {/* Background blur effects */}
        <div className="absolute bg-[rgba(178,76,255,0.1)] blur-[100px] filter left-[-179px] rounded-full w-[461px] h-[461px] top-[116px]" />
        
        {/* Header Section */}
        <div className="relative mb-6">
          <h2 className="text-[16px] leading-[24px] text-[#f9faff] mb-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            Payroll Management
          </h2>
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="relative">
          <TabsList className="grid w-full grid-cols-2 bg-[rgba(14,22,42,0.6)] mb-6">
            <TabsTrigger 
              value="payroll"
              className="text-[#c3c8d9] data-[state=active]:text-[#f9faff] data-[state=active]:bg-[rgba(178,76,255,0.1)]"
              style={{ fontFamily: "'Aeonik', sans-serif" }}
            >
              Payroll
            </TabsTrigger>
            <TabsTrigger 
              value="loans"
              className="text-[#c3c8d9] data-[state=active]:text-[#f9faff] data-[state=active]:bg-[rgba(178,76,255,0.1)]"
              style={{ fontFamily: "'Aeonik', sans-serif" }}
            >
              Loans & Advances
            </TabsTrigger>
          </TabsList>

        <TabsContent value="payroll" className="space-y-6">
      <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
        <div className="relative">
          <h3 className="text-[14px] leading-[20px] text-[#f9faff] mb-4 flex items-center gap-2" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
            <Calculator className="h-5 w-5" />
            Calculate Payroll
          </h3>
          <div className="grid grid-cols-3 gap-4">
            <div>
              <Label htmlFor="start-date" className="text-[14px] text-[#c3c8d9] mb-2 block" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Pay Period Start
              </Label>
              <Input
                id="start-date"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                data-testid="input-start-date"
                className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                style={{ fontFamily: "'Aeonik', sans-serif" }}
              />
            </div>
            <div>
              <Label htmlFor="end-date" className="text-[14px] text-[#c3c8d9] mb-2 block" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Pay Period End
              </Label>
              <Input
                id="end-date"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                data-testid="input-end-date"
                className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                style={{ fontFamily: "'Aeonik', sans-serif" }}
              />
            </div>
            <div className="flex items-end">
              <PurpleLiquidButton
                onClick={() => calculateMutation.mutate()}
                disabled={calculateMutation.isPending || !startDate || !endDate}
                className="w-full"
                data-testid="button-calculate"
              >
                {calculateMutation.isPending ? "Calculating..." : "Calculate Payroll"}
              </PurpleLiquidButton>
            </div>
          </div>

          {calculatedPayroll.length > 0 && (
            <div className="mt-6">
              <h3 className="text-lg font-semibold mb-4">Calculated Results</h3>
              <div className="border border-border rounded-md">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Employee</TableHead>
                      <TableHead className="text-right">Total Hours</TableHead>
                      <TableHead className="text-right">Basic Salary</TableHead>
                      <TableHead className="text-right">Medical</TableHead>
                      <TableHead className="text-right">Transport</TableHead>
                      <TableHead className="text-right">Hours Pay</TableHead>
                      <TableHead className="text-right">Gross Salary</TableHead>
                      <TableHead className="text-right">Tax</TableHead>
                      <TableHead className="text-right">Loan</TableHead>
                      <TableHead className="text-right">Advance</TableHead>
                      <TableHead className="text-right">Net Salary</TableHead>
                      <TableHead>Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {calculatedPayroll.map((calc) => {
                      const empId = calc.employee.id;
                      const deductions = loanAdvanceMap[empId] || { loanDeduction: 0, advanceDeduction: 0 };
                      // Recalculate net salary with current loan/advance values
                      const netSalary = calc.grossSalary - calc.taxDeduction - deductions.loanDeduction - deductions.advanceDeduction;
                      const updatedCalc = { ...calc, netSalary, loanDeduction: deductions.loanDeduction, advanceDeduction: deductions.advanceDeduction };
                      
                      return (
                        <TableRow key={empId}>
                        <TableCell className="font-medium">
                          {calc.employee.firstName} {calc.employee.lastName}
                          <div className="text-xs text-muted-foreground">{calc.currency}</div>
                        </TableCell>
                        <TableCell className="text-right">{formatHours(calc.totalHours)}</TableCell>
                        <TableCell className="text-right">{formatCurrency(calc.basicSalary, calc.currency)}</TableCell>
                        <TableCell className="text-right">{formatCurrency(calc.medicalAllowance, calc.currency)}</TableCell>
                        <TableCell className="text-right">{formatCurrency(calc.transportationAllowance, calc.currency)}</TableCell>
                        <TableCell className="text-right">{formatCurrency(calc.regularPay + calc.overtimePay, calc.currency)}</TableCell>
                        <TableCell className="text-right">{formatCurrency(calc.grossSalary, calc.currency)}</TableCell>
                        <TableCell className="text-right text-destructive">{formatCurrency(calc.taxDeduction, calc.currency)}</TableCell>
                          <TableCell>
                            <Input
                              type="number"
                              step="0.01"
                              min="0"
                              className="w-24 text-right"
                              placeholder="0.00"
                              value={deductions.loanDeduction || ""}
                              onChange={(e) => {
                                const value = parseFloat(e.target.value) || 0;
                                setLoanAdvanceMap(prev => ({
                                  ...prev,
                                  [empId]: {
                                    loanDeduction: value,
                                    advanceDeduction: prev[empId]?.advanceDeduction || 0,
                                  }
                                }));
                              }}
                            />
                          </TableCell>
                          <TableCell>
                            <Input
                              type="number"
                              step="0.01"
                              min="0"
                              className="w-24 text-right"
                              placeholder="0.00"
                              value={deductions.advanceDeduction || ""}
                              onChange={(e) => {
                                const value = parseFloat(e.target.value) || 0;
                                setLoanAdvanceMap(prev => ({
                                  ...prev,
                                  [empId]: {
                                    loanDeduction: prev[empId]?.loanDeduction || 0,
                                    advanceDeduction: value,
                                  }
                                }));
                              }}
                            />
                          </TableCell>
                        <TableCell className="text-right font-semibold">
                            {formatCurrency(netSalary, calc.currency)}
                        </TableCell>
                        <TableCell>
                          <Button
                            size="sm"
                            onClick={() => {
                                setPendingCalculation(updatedCalc);
                              setShowSaveConfirm(true);
                            }}
                            disabled={generateRecordMutation.isPending}
                              data-testid={`button-save-${empId}`}
                          >
                            Save Record
                          </Button>
                        </TableCell>
                      </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6 mt-6">
        <h3 className="text-[14px] leading-[20px] text-[#f9faff] mb-4" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
          Payroll Records
        </h3>
        {isLoading ? (
          <div className="text-center py-8 text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Loading payroll records...</div>
        ) : payrollRecords && payrollRecords.length > 0 ? (
          <div className="border border-[rgba(38,52,83,0.5)] rounded-[10px] overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-[rgba(38,52,83,0.5)]">
                  <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Employee</TableHead>
                  <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Period</TableHead>
                  <TableHead className="text-right text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Hours</TableHead>
                  <TableHead className="text-right text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Basic</TableHead>
                  <TableHead className="text-right text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Medical</TableHead>
                  <TableHead className="text-right text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Transport</TableHead>
                  <TableHead className="text-right text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Gross</TableHead>
                  <TableHead className="text-right text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Tax</TableHead>
                  <TableHead className="text-right text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Loan</TableHead>
                  <TableHead className="text-right text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Advance</TableHead>
                  <TableHead className="text-right text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Net Salary</TableHead>
                  <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Status</TableHead>
                  <TableHead className="text-right text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Created</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {payrollRecords.map((record, index) => {
                  const currency = record.currency || "USD";
                  return (
                    <TableRow key={record.id} className={`border-[rgba(38,52,83,0.5)] ${index % 2 === 0 ? 'bg-[rgba(38,52,83,0.3)]' : 'bg-[rgba(20,27,43,0.3)]'}`}>
                      <TableCell className="font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        {record.employee ? (
                          <>
                            {`${record.employee.firstName} ${record.employee.lastName}`}
                            <div className="text-xs text-[#c3c8d9]">{currency}</div>
                          </>
                        ) : (
                          <span className="text-[#c3c8d9]">Unknown</span>
                        )}
                      </TableCell>
                      <TableCell className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        {format(new Date(record.payPeriodStart), "MMM d")} -{" "}
                        {format(new Date(record.payPeriodEnd), "MMM d, yyyy")}
                      </TableCell>
                      <TableCell className="text-right text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>{formatHours(record.totalHours)}</TableCell>
                      <TableCell className="text-right text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>{formatCurrency(record.basicSalary || "0", currency)}</TableCell>
                      <TableCell className="text-right text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>{formatCurrency(record.medicalAllowance || "0", currency)}</TableCell>
                      <TableCell className="text-right text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>{formatCurrency(record.transportationAllowance || "0", currency)}</TableCell>
                      <TableCell className="text-right text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>{formatCurrency(record.grossSalary, currency)}</TableCell>
                      <TableCell className="text-right text-[#ff3e7a]" style={{ fontFamily: "'Aeonik', sans-serif" }}>{formatCurrency(record.taxDeduction || "0", currency)}</TableCell>
                      <TableCell className="text-right text-[#ff3e7a]" style={{ fontFamily: "'Aeonik', sans-serif" }}>{formatCurrency(record.loanDeduction || "0", currency)}</TableCell>
                      <TableCell className="text-right text-[#ff3e7a]" style={{ fontFamily: "'Aeonik', sans-serif" }}>{formatCurrency(record.advanceDeduction || "0", currency)}</TableCell>
                      <TableCell className="text-right font-semibold text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        {formatCurrency(record.netSalary, currency)}
                      </TableCell>
                      <TableCell>
                        <Badge className={`${getStatusColor(record.status)} text-[12px]`} style={{ fontFamily: "'Aeonik', sans-serif" }}>{record.status}</Badge>
                      </TableCell>
                      <TableCell className="text-right text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        {format(new Date(record.createdAt), "MMM d, yyyy")}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        ) : (
          <div className="text-center py-8">
            <DollarSign className="h-12 w-12 mx-auto text-[#c3c8d9] mb-3" />
            <p className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>No payroll records found</p>
            <p className="text-sm text-[#c3c8d9] mt-1" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Calculate payroll for a period to create new records
            </p>
          </div>
        )}
      </div>
      
      <ConfirmDialog
        open={showSaveConfirm}
        onOpenChange={setShowSaveConfirm}
        onConfirm={() => {
          if (pendingCalculation) {
            generateRecordMutation.mutate(pendingCalculation);
          }
        }}
        title="Save Payroll Record"
        description={`Are you sure you want to save the payroll record for ${pendingCalculation?.employee.firstName} ${pendingCalculation?.employee.lastName} with a net salary of ${formatCurrency(pendingCalculation?.netSalary || 0, pendingCalculation?.currency || "USD")}? This will create a permanent record in the database.`}
        confirmText="Save Record"
      />
        </TabsContent>

        <TabsContent value="loans" className="space-y-6">
          <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
            <div className="flex items-center justify-between mb-6">
              <div>
                <h3 className="text-[14px] leading-[20px] text-[#f9faff] mb-2 flex items-center gap-2" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
                  <CreditCard className="h-5 w-5" />
                  Loans & Advances Management
                </h3>
                <p className="text-[12px] text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Manage employee loans and salary advances. These will be automatically deducted from payroll.
                </p>
              </div>
              <PurpleLiquidButton onClick={() => openLoanDialog()} icon={Plus}>
                Add Loan/Advance
              </PurpleLiquidButton>
            </div>
            <div>
              {loansLoading ? (
                <div className="text-center py-8 text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Loading loans and advances...</div>
              ) : loans.length > 0 ? (
                <div className="border border-[rgba(38,52,83,0.5)] rounded-[10px] overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="border-[rgba(38,52,83,0.5)]">
                        <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Employee</TableHead>
                        <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Type</TableHead>
                        <TableHead className="text-right text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Total Amount</TableHead>
                        <TableHead className="text-right text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Monthly Deduction</TableHead>
                        <TableHead className="text-right text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Remaining Balance</TableHead>
                        <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Start Date</TableHead>
                        <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Expected End</TableHead>
                        <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Status</TableHead>
                        <TableHead className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {loans.map((loan, index) => {
                        const employee = employees.find(emp => emp.id === loan.employeeId);
                        return (
                          <TableRow key={loan.id} className={`border-[rgba(38,52,83,0.5)] ${index % 2 === 0 ? 'bg-[rgba(38,52,83,0.3)]' : 'bg-[rgba(20,27,43,0.3)]'}`}>
                            <TableCell className="font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                              {employee ? `${employee.firstName} ${employee.lastName}` : `Employee #${loan.employeeId}`}
                            </TableCell>
                            <TableCell>
                              <Badge variant={loan.loanType === "loan" ? "default" : "secondary"} className="text-[12px]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                                {loan.loanType === "loan" ? "Loan" : "Advance"}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-right font-mono text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                              {formatCurrency(loan.totalAmount, employee?.currency || defaultCurrency)}
                            </TableCell>
                            <TableCell className="text-right font-mono text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                              {formatCurrency(loan.monthlyDeduction, employee?.currency || defaultCurrency)}
                            </TableCell>
                            <TableCell className="text-right font-mono text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                              {formatCurrency(loan.remainingBalance, employee?.currency || defaultCurrency)}
                            </TableCell>
                            <TableCell className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                              {format(new Date(loan.startDate), "MMM dd, yyyy")}
                            </TableCell>
                            <TableCell className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                              {loan.expectedEndDate ? format(new Date(loan.expectedEndDate), "MMM dd, yyyy") : "N/A"}
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant={
                                  loan.status === "active" ? "default" :
                                  loan.status === "completed" ? "secondary" : "destructive"
                                }
                                className="text-[12px]"
                                style={{ fontFamily: "'Aeonik', sans-serif" }}
                              >
                                {loan.status}
                              </Badge>
                            </TableCell>
                            <TableCell>
                              <div className="flex items-center gap-2">
                                <button
                                  className="w-8 h-8 rounded-full bg-[rgba(14,22,42,0.8)] border border-[rgba(38,52,83,0.5)] flex items-center justify-center hover:bg-[rgba(178,76,255,0.1)] transition-colors"
                                  onClick={() => openLoanDialog(loan)}
                                >
                                  <Edit className="h-4 w-4 text-[#f9faff]" />
                                </button>
                                <button
                                  className="w-8 h-8 rounded-full bg-[rgba(14,22,42,0.8)] border border-[rgba(38,52,83,0.5)] flex items-center justify-center hover:bg-[rgba(255,62,122,0.1)] transition-colors"
                                  onClick={() => {
                                    if (confirm("Are you sure you want to delete this loan/advance?")) {
                                      deleteLoanMutation.mutate(loan.id);
                                    }
                                  }}
                                >
                                  <Trash2 className="h-4 w-4 text-[#ff3e7a]" />
                                </button>
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <div className="text-center py-8">
                  <CreditCard className="h-12 w-12 mx-auto text-[#c3c8d9] mb-3" />
                  <p className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>No loans or advances found</p>
                  <p className="text-sm text-[#c3c8d9] mt-1" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    Add a loan or advance to get started
                  </p>
                </div>
              )}
            </div>
          </div>
        </TabsContent>
      </Tabs>

      {/* Loan/Advance Dialog */}
      <Dialog open={showLoanDialog} onOpenChange={setShowLoanDialog}>
        <DialogContent className="max-w-2xl bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
          <DialogHeader>
            <DialogTitle className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              {editingLoan ? "Edit" : "Add"} {loanForm.loanType === "loan" ? "Loan" : "Advance"}
            </DialogTitle>
            <DialogDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              {editingLoan 
                ? "Update the loan/advance details below."
                : "Enter the loan/advance details. The system will automatically calculate monthly deductions and remaining balance."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="employee" className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Employee *</Label>
                <Select
                  value={loanForm.employeeId}
                  onValueChange={(value) => setLoanForm({ ...loanForm, employeeId: value })}
                  disabled={!!editingLoan}
                >
                  <SelectTrigger className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    <SelectValue placeholder="Select employee" />
                  </SelectTrigger>
                  <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                    {employees.map((emp) => (
                      <SelectItem key={emp.id} value={emp.id.toString()} className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        {emp.firstName} {emp.lastName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="loanType" className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Type *</Label>
                <Select
                  value={loanForm.loanType}
                  onValueChange={(value: "loan" | "advance") => setLoanForm({ ...loanForm, loanType: value })}
                >
                  <SelectTrigger className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                    <SelectItem value="loan" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Loan</SelectItem>
                    <SelectItem value="advance" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Advance</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="totalAmount" className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Total Amount *</Label>
                <Input
                  id="totalAmount"
                  type="number"
                  step="0.01"
                  min="0"
                  value={loanForm.totalAmount}
                  onChange={(e) => setLoanForm({ ...loanForm, totalAmount: e.target.value })}
                  placeholder="0.00"
                  className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="monthlyDeduction" className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Monthly Deduction *</Label>
                <Input
                  id="monthlyDeduction"
                  type="number"
                  step="0.01"
                  min="0"
                  value={loanForm.monthlyDeduction}
                  onChange={(e) => setLoanForm({ ...loanForm, monthlyDeduction: e.target.value })}
                  placeholder="0.00"
                  className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="startDate" className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Start Date *</Label>
              <Input
                id="startDate"
                type="date"
                value={loanForm.startDate}
                onChange={(e) => setLoanForm({ ...loanForm, startDate: e.target.value })}
                className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                style={{ fontFamily: "'Aeonik', sans-serif" }}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="notes" className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Notes</Label>
              <Textarea
                id="notes"
                value={loanForm.notes}
                onChange={(e) => setLoanForm({ ...loanForm, notes: e.target.value })}
                placeholder="Optional notes about this loan/advance..."
                rows={3}
                className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)]"
                style={{ fontFamily: "'Aeonik', sans-serif" }}
              />
            </div>
            {loanForm.totalAmount && loanForm.monthlyDeduction && parseFloat(loanForm.monthlyDeduction) > 0 && (
              <div className="p-3 bg-[rgba(14,22,42,0.6)] border border-[rgba(38,52,83,0.5)] rounded-md">
                <p className="font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Estimated Completion:</p>
                <p className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {Math.ceil(parseFloat(loanForm.totalAmount) / parseFloat(loanForm.monthlyDeduction))} months
                </p>
              </div>
            )}
          </div>
          <DialogFooter className="flex items-center gap-2">
            <Button 
              variant="outline" 
              onClick={() => {
                setShowLoanDialog(false);
                resetLoanForm();
              }}
              className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)] h-[36px]"
              style={{ fontFamily: "'Aeonik', sans-serif" }}
            >
              Cancel
            </Button>
            <PurpleLiquidButton
              onClick={handleLoanSubmit}
              height={36}
              disabled={
                !loanForm.employeeId ||
                !loanForm.totalAmount ||
                !loanForm.monthlyDeduction ||
                !loanForm.startDate ||
                createLoanMutation.isPending ||
                updateLoanMutation.isPending
              }
            >
              {editingLoan ? "Update" : "Create"} {loanForm.loanType === "loan" ? "Loan" : "Advance"}
            </PurpleLiquidButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      </div>
    </div>
  );
}
