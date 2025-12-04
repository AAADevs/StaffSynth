import { useQuery, useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import type { PayrollRecordWithEmployee } from "@shared/schema";
import { Calculator, DollarSign, Clock, TrendingUp } from "lucide-react";
import { format } from "date-fns";
import { ConfirmDialog } from "@/components/confirm-dialog";

export default function PayrollPage() {
  const { toast } = useToast();
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [calculatedPayroll, setCalculatedPayroll] = useState<any[]>([]);
  const [showSaveConfirm, setShowSaveConfirm] = useState(false);
  const [pendingCalculation, setPendingCalculation] = useState<any | null>(null);
  // Track loan and advance deductions per employee
  const [loanAdvanceMap, setLoanAdvanceMap] = useState<Record<number, { loanDeduction: number; advanceDeduction: number }>>({});

  const { data: payrollRecords, isLoading } = useQuery<PayrollRecordWithEmployee[]>({
    queryKey: ["/api/payroll"],
  });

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

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight" data-testid="text-page-title">
            Payroll Management
          </h1>
          <p className="text-muted-foreground mt-1">
            Calculate and manage employee salaries based on hours worked
          </p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Calculator className="h-5 w-5" />
            Calculate Payroll
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-3 gap-4">
            <div>
              <Label htmlFor="start-date">Pay Period Start</Label>
              <Input
                id="start-date"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                data-testid="input-start-date"
              />
            </div>
            <div>
              <Label htmlFor="end-date">Pay Period End</Label>
              <Input
                id="end-date"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                data-testid="input-end-date"
              />
            </div>
            <div className="flex items-end">
              <Button
                onClick={() => calculateMutation.mutate()}
                disabled={calculateMutation.isPending || !startDate || !endDate}
                className="w-full"
                data-testid="button-calculate"
              >
                {calculateMutation.isPending ? "Calculating..." : "Calculate Payroll"}
              </Button>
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
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Payroll Records</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="text-center py-8 text-muted-foreground">Loading payroll records...</div>
          ) : payrollRecords && payrollRecords.length > 0 ? (
            <div className="border border-border rounded-md overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Employee</TableHead>
                    <TableHead>Period</TableHead>
                    <TableHead className="text-right">Hours</TableHead>
                    <TableHead className="text-right">Basic</TableHead>
                    <TableHead className="text-right">Medical</TableHead>
                    <TableHead className="text-right">Transport</TableHead>
                    <TableHead className="text-right">Gross</TableHead>
                    <TableHead className="text-right">Tax</TableHead>
                    <TableHead className="text-right">Loan</TableHead>
                    <TableHead className="text-right">Advance</TableHead>
                    <TableHead className="text-right">Net Salary</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Created</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {payrollRecords.map((record) => {
                    const currency = record.currency || "USD";
                    return (
                      <TableRow key={record.id}>
                        <TableCell className="font-medium">
                          {record.employee ? (
                            <>
                              {`${record.employee.firstName} ${record.employee.lastName}`}
                              <div className="text-xs text-muted-foreground">{currency}</div>
                            </>
                          ) : (
                            <span className="text-muted-foreground">Unknown</span>
                          )}
                        </TableCell>
                        <TableCell>
                          {format(new Date(record.payPeriodStart), "MMM d")} -{" "}
                          {format(new Date(record.payPeriodEnd), "MMM d, yyyy")}
                        </TableCell>
                        <TableCell className="text-right">{formatHours(record.totalHours)}</TableCell>
                        <TableCell className="text-right">{formatCurrency(record.basicSalary || "0", currency)}</TableCell>
                        <TableCell className="text-right">{formatCurrency(record.medicalAllowance || "0", currency)}</TableCell>
                        <TableCell className="text-right">{formatCurrency(record.transportationAllowance || "0", currency)}</TableCell>
                        <TableCell className="text-right">{formatCurrency(record.grossSalary, currency)}</TableCell>
                        <TableCell className="text-right text-destructive">{formatCurrency(record.taxDeduction || "0", currency)}</TableCell>
                        <TableCell className="text-right text-destructive">{formatCurrency(record.loanDeduction || "0", currency)}</TableCell>
                        <TableCell className="text-right text-destructive">{formatCurrency(record.advanceDeduction || "0", currency)}</TableCell>
                        <TableCell className="text-right font-semibold">
                          {formatCurrency(record.netSalary, currency)}
                        </TableCell>
                        <TableCell>
                          <Badge className={getStatusColor(record.status)}>{record.status}</Badge>
                        </TableCell>
                        <TableCell className="text-right">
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
              <DollarSign className="h-12 w-12 mx-auto text-muted-foreground mb-3" />
              <p className="text-muted-foreground">No payroll records found</p>
              <p className="text-sm text-muted-foreground mt-1">
                Calculate payroll for a period to create new records
              </p>
            </div>
          )}
        </CardContent>
      </Card>
      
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
    </div>
  );
}
