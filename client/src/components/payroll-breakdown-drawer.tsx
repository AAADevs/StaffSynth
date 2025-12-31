import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { format } from "date-fns";
import {
  Clock,
  Calendar,
  DollarSign,
  AlertCircle,
  CheckCircle2,
  XCircle,
  Hourglass,
  User,
  FileText,
  Plus,
  Shield,
} from "lucide-react";
import { Separator } from "@/components/ui/separator";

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

interface PayrollOverrideRequest {
  id: number;
  payrollEntryId: number;
  employeeId: number;
  fromAbsentDays: number;
  toLeaveDays: number;
  requestedBy: string;
  requestedByRole: string;
  requestReason: string;
  status: "pending" | "approved" | "rejected";
  approvedBy: string | null;
  approvedByRole: string | null;
  approvalReason: string | null;
  approvedAt: string | null;
  createdAt: string;
}

interface PayrollBreakdownDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entry: PayrollEntry | null;
  periodStart?: string;
  periodEnd?: string;
}

export function PayrollBreakdownDrawer({
  open,
  onOpenChange,
  entry,
  periodStart,
  periodEnd,
}: PayrollBreakdownDrawerProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [requestDialogOpen, setRequestDialogOpen] = useState(false);
  const [approveDialogOpen, setApproveDialogOpen] = useState(false);
  const [rejectDialogOpen, setRejectDialogOpen] = useState(false);
  const [selectedRequest, setSelectedRequest] = useState<PayrollOverrideRequest | null>(null);
  const [fromAbsentDays, setFromAbsentDays] = useState("");
  const [toLeaveDays, setToLeaveDays] = useState("");
  const [requestReason, setRequestReason] = useState("");
  const [approvalReason, setApprovalReason] = useState("");

  // Check user role
  const normalizedRole = user?.role?.toLowerCase().replace(/[\s-]/g, "_");
  const isAdmin = normalizedRole === "admin" || normalizedRole === "super_admin";
  const isSuperAdmin = normalizedRole === "super_admin";

  // Fetch payroll override requests for this entry
  const { data: overrideRequests = [], refetch: refetchRequests } = useQuery<PayrollOverrideRequest[]>({
    queryKey: ["/api/payroll/override-requests/entry", entry?.id],
    queryFn: async () => {
      if (!entry?.id) return [];
      const res = await apiRequest("GET", `/api/payroll/override-requests/entry/${entry.id}`);
      if (!res.ok) return [];
      return res.json();
    },
    enabled: !!entry?.id,
  });

  // Create override request mutation
  const createRequestMutation = useMutation({
    mutationFn: async (data: { fromAbsentDays: number; toLeaveDays: number; requestReason: string }) => {
      const res = await apiRequest("POST", "/api/payroll/override-requests", {
        payrollEntryId: entry!.id,
        fromAbsentDays: data.fromAbsentDays,
        toLeaveDays: data.toLeaveDays,
        requestReason: data.requestReason,
      });
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to create override request");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/payroll/override-requests/entry", entry?.id] });
      queryClient.invalidateQueries({ queryKey: ["/api/payroll/periods", entry?.payrollPeriodId, "entries"] });
      setRequestDialogOpen(false);
      setFromAbsentDays("");
      setToLeaveDays("");
      setRequestReason("");
      toast({
        title: "Success",
        description: "Compensation request created successfully",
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

  // Approve override request mutation
  const approveRequestMutation = useMutation({
    mutationFn: async (data: { requestId: number; approvalReason: string }) => {
      const res = await apiRequest("POST", `/api/payroll/override-requests/${data.requestId}/approve`, {
        approvalReason: data.approvalReason,
      });
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to approve override request");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/payroll/override-requests/entry", entry?.id] });
      queryClient.invalidateQueries({ queryKey: ["/api/payroll/periods", entry?.payrollPeriodId, "entries"] });
      setApproveDialogOpen(false);
      setApprovalReason("");
      setSelectedRequest(null);
      toast({
        title: "Success",
        description: "Override request approved. Payroll entry recalculated.",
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

  // Reject override request mutation
  const rejectRequestMutation = useMutation({
    mutationFn: async (data: { requestId: number; approvalReason: string }) => {
      const res = await apiRequest("POST", `/api/payroll/override-requests/${data.requestId}/reject`, {
        approvalReason: data.approvalReason,
      });
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to reject override request");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/payroll/override-requests/entry", entry?.id] });
      setRejectDialogOpen(false);
      setApprovalReason("");
      setSelectedRequest(null);
      toast({
        title: "Success",
        description: "Override request rejected",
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

  if (!entry) return null;

  const isReadOnly = entry.status === "approved" || entry.status === "paid";
  const snapshot = entry.snapshotData;
  const canRequestCompensation = isAdmin && !isReadOnly && (snapshot?.absentDays || 0) > 0;
  const pendingRequest = overrideRequests.find((r) => r.status === "pending");

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "pending":
        return (
          <Badge variant="outline" className="bg-yellow-50 text-yellow-700 border-yellow-300">
            <Hourglass className="w-3 h-3 mr-1" />
            Pending
          </Badge>
        );
      case "approved":
        return (
          <Badge variant="outline" className="bg-green-50 text-green-700 border-green-300">
            <CheckCircle2 className="w-3 h-3 mr-1" />
            Approved
          </Badge>
        );
      case "rejected":
        return (
          <Badge variant="outline" className="bg-red-50 text-red-700 border-red-300">
            <XCircle className="w-3 h-3 mr-1" />
            Rejected
          </Badge>
        );
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-2xl bg-white border-l border-gray-200 overflow-y-auto">
        <SheetHeader className="border-b border-gray-200 pb-4">
          <SheetTitle className="text-xl font-semibold text-gray-900">
            Payroll Breakdown
          </SheetTitle>
          <SheetDescription className="text-gray-600">
            {entry.employee
              ? `${entry.employee.firstName} ${entry.employee.lastName}`
              : `Employee ${entry.employeeId}`}
          </SheetDescription>
        </SheetHeader>

        <div className="mt-6 space-y-6">
          {/* Employee Info */}
          <div className="bg-gray-50 rounded-lg p-4 border border-gray-200">
            <div className="flex items-center gap-2 mb-3">
              <User className="w-4 h-4 text-gray-600" />
              <h3 className="font-semibold text-gray-900">Employee Information</h3>
            </div>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <p className="text-gray-600">Employee ID</p>
                <p className="font-medium text-gray-900">
                  {entry.employee?.employeeId || entry.employeeId}
                </p>
              </div>
              <div>
                <p className="text-gray-600">Calculation Type</p>
                <p className="font-medium text-gray-900">{entry.calculationType}</p>
              </div>
            </div>
          </div>

          {/* Attendance Summary */}
          {snapshot && (
            <div className="bg-gray-50 rounded-lg p-4 border border-gray-200">
              <div className="flex items-center gap-2 mb-3">
                <Calendar className="w-4 h-4 text-gray-600" />
                <h3 className="font-semibold text-gray-900">Attendance Summary</h3>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-sm text-gray-600 mb-1">Work Hours</p>
                  <p className="text-lg font-semibold text-gray-900">
                    {snapshot.workHours.toFixed(2)} hrs
                  </p>
                </div>
                <div>
                  <p className="text-sm text-gray-600 mb-1">Overtime Hours</p>
                  <p className="text-lg font-semibold text-gray-900">
                    {snapshot.overtimeHours.toFixed(2)} hrs
                  </p>
                </div>
                <div>
                  <p className="text-sm text-gray-600 mb-1">Absent Days</p>
                  <p className="text-lg font-semibold text-gray-900">
                    {snapshot.absentDays} days
                  </p>
                </div>
                <div>
                  <p className="text-sm text-gray-600 mb-1">Present Days</p>
                  <p className="text-lg font-semibold text-gray-900">
                    {snapshot.presentDays} days
                  </p>
                </div>
                <div>
                  <p className="text-sm text-gray-600 mb-1">Leave Days</p>
                  <p className="text-lg font-semibold text-gray-900">
                    {snapshot.leaveDays} days
                  </p>
                </div>
                <div>
                  <p className="text-sm text-gray-600 mb-1">Holiday Days</p>
                  <p className="text-lg font-semibold text-gray-900">
                    {snapshot.holidayDays} days
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Salary Breakdown */}
          <div className="bg-gray-50 rounded-lg p-4 border border-gray-200">
            <div className="flex items-center gap-2 mb-3">
              <DollarSign className="w-4 h-4 text-gray-600" />
              <h3 className="font-semibold text-gray-900">Salary Breakdown</h3>
            </div>
            <div className="space-y-3">
              {entry.calculationType === "MONTHLY" && (
                <div className="flex justify-between items-center py-2 border-b border-gray-200">
                  <span className="text-gray-600">Base Salary</span>
                  <span className="font-medium text-gray-900">
                    {entry.currency} {entry.baseSalary.toFixed(2)}
                  </span>
                </div>
              )}
              {entry.calculationType === "HOURLY" || entry.calculationType === "EXEMPT" ? (
                <div className="flex justify-between items-center py-2 border-b border-gray-200">
                  <span className="text-gray-600">Regular Pay</span>
                  <span className="font-medium text-gray-900">
                    {entry.currency} {entry.regularPay.toFixed(2)}
                  </span>
                </div>
              ) : null}
              {entry.overtimePay > 0 && (
                <div className="flex justify-between items-center py-2 border-b border-gray-200">
                  <span className="text-gray-600">Overtime Pay</span>
                  <span className="font-medium text-gray-900">
                    {entry.currency} {entry.overtimePay.toFixed(2)}
                  </span>
                </div>
              )}
              {entry.medicalAllowance > 0 && (
                <div className="flex justify-between items-center py-2 border-b border-gray-200">
                  <span className="text-gray-600">Medical Allowance</span>
                  <span className="font-medium text-gray-900">
                    {entry.currency} {entry.medicalAllowance.toFixed(2)}
                  </span>
                </div>
              )}
              {entry.transportationAllowance > 0 && (
                <div className="flex justify-between items-center py-2 border-b border-gray-200">
                  <span className="text-gray-600">Transportation Allowance</span>
                  <span className="font-medium text-gray-900">
                    {entry.currency} {entry.transportationAllowance.toFixed(2)}
                  </span>
                </div>
              )}
              {entry.absentDeduction > 0 && (
                <div className="flex justify-between items-center py-2 border-b border-gray-200">
                  <span className="text-red-600">Absent Deduction</span>
                  <span className="font-medium text-red-600">
                    -{entry.currency} {entry.absentDeduction.toFixed(2)}
                  </span>
                </div>
              )}
              <Separator className="my-2" />
              <div className="flex justify-between items-center py-2">
                <span className="font-semibold text-gray-900">Gross Pay</span>
                <span className="font-semibold text-gray-900">
                  {entry.currency} {entry.grossPay.toFixed(2)}
                </span>
              </div>
            </div>
          </div>

          {/* Deductions */}
          {(entry.taxDeduction > 0 || entry.loanDeduction > 0 || entry.advanceDeduction > 0) && (
            <div className="bg-gray-50 rounded-lg p-4 border border-gray-200">
              <div className="flex items-center gap-2 mb-3">
                <AlertCircle className="w-4 h-4 text-gray-600" />
                <h3 className="font-semibold text-gray-900">Deductions</h3>
              </div>
              <div className="space-y-3">
                {entry.taxDeduction > 0 && (
                  <div className="flex justify-between items-center py-2 border-b border-gray-200">
                    <span className="text-gray-600">Tax Deduction</span>
                    <span className="font-medium text-red-600">
                      -{entry.currency} {entry.taxDeduction.toFixed(2)}
                    </span>
                  </div>
                )}
                {entry.loanDeduction > 0 && (
                  <div className="flex justify-between items-center py-2 border-b border-gray-200">
                    <span className="text-gray-600">Loan Deduction</span>
                    <span className="font-medium text-red-600">
                      -{entry.currency} {entry.loanDeduction.toFixed(2)}
                    </span>
                  </div>
                )}
                {entry.advanceDeduction > 0 && (
                  <div className="flex justify-between items-center py-2 border-b border-gray-200">
                    <span className="text-gray-600">Advance Deduction</span>
                    <span className="font-medium text-red-600">
                      -{entry.currency} {entry.advanceDeduction.toFixed(2)}
                    </span>
                  </div>
                )}
                <Separator className="my-2" />
                <div className="flex justify-between items-center py-2">
                  <span className="font-semibold text-gray-900">Total Deductions</span>
                  <span className="font-semibold text-red-600">
                    -{entry.currency}{" "}
                    {(entry.taxDeduction + entry.loanDeduction + entry.advanceDeduction).toFixed(2)}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Net Pay */}
          <div className="bg-blue-50 rounded-lg p-4 border border-blue-200">
            <div className="flex justify-between items-center">
              <span className="text-lg font-semibold text-gray-900">Net Pay</span>
              <span className="text-2xl font-bold text-blue-900">
                {entry.currency} {entry.netPay.toFixed(2)}
              </span>
            </div>
          </div>

          {/* Compensation Requests Section */}
          <div className="bg-gray-50 rounded-lg p-4 border border-gray-200">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-gray-600" />
                <h3 className="font-semibold text-gray-900">Compensation Requests</h3>
              </div>
              {canRequestCompensation && !pendingRequest && (
                <Button
                  size="sm"
                  onClick={() => {
                    setFromAbsentDays(snapshot?.absentDays?.toString() || "1");
                    setToLeaveDays("1");
                    setRequestReason("");
                    setRequestDialogOpen(true);
                  }}
                  className="bg-gray-900 text-white hover:bg-gray-800 border-0"
                >
                  <Plus className="w-3 h-3 mr-1" />
                  Request Compensation
                </Button>
              )}
            </div>
            {overrideRequests.length === 0 ? (
              <p className="text-sm text-gray-600">No compensation requests for this payroll entry.</p>
            ) : (
              <div className="space-y-3">
                {overrideRequests.map((request) => (
                  <div
                    key={request.id}
                    className="bg-white rounded-lg p-3 border border-gray-200"
                  >
                    <div className="flex items-start justify-between mb-2">
                      <div className="flex-1">
                        <p className="text-sm font-medium text-gray-900">
                          Convert {request.fromAbsentDays} absent {request.fromAbsentDays === 1 ? "day" : "days"} to {request.toLeaveDays} paid leave {request.toLeaveDays === 1 ? "day" : "days"}
                        </p>
                        <p className="text-xs text-gray-600 mt-1">{request.requestReason}</p>
                      </div>
                      {getStatusBadge(request.status)}
                    </div>
                    {isSuperAdmin && request.status === "pending" && (
                      <div className="mt-3 pt-3 border-t border-gray-100 flex gap-2">
                        <Button
                          size="sm"
                          onClick={() => {
                            setSelectedRequest(request);
                            setApprovalReason("");
                            setApproveDialogOpen(true);
                          }}
                          className="bg-green-600 text-white hover:bg-green-700 border-0 flex-1"
                        >
                          <CheckCircle2 className="w-3 h-3 mr-1" />
                          Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setSelectedRequest(request);
                            setApprovalReason("");
                            setRejectDialogOpen(true);
                          }}
                          className="border-red-300 text-red-700 hover:bg-red-50 flex-1"
                        >
                          <XCircle className="w-3 h-3 mr-1" />
                          Reject
                        </Button>
                      </div>
                    )}
                    <div className="mt-2 pt-2 border-t border-gray-100">
                      <p className="text-xs text-gray-600">
                        Requested: {format(new Date(request.createdAt), "MMM d, yyyy 'at' h:mm a")}
                      </p>
                      {request.approvedAt && (
                        <p className="text-xs text-gray-600">
                          {request.status === "approved" ? "Approved" : "Rejected"}:{" "}
                          {format(new Date(request.approvedAt), "MMM d, yyyy 'at' h:mm a")}
                        </p>
                      )}
                      {request.approvalReason && (
                        <p className="text-xs text-gray-600 mt-1">
                          Reason: {request.approvalReason}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Read-only Notice */}
          {isReadOnly && (
            <div className="bg-yellow-50 rounded-lg p-3 border border-yellow-200">
              <p className="text-sm text-yellow-800">
                <AlertCircle className="w-4 h-4 inline mr-1" />
                This payroll entry is {entry.status} and cannot be modified.
              </p>
            </div>
          )}

          {/* Calculation Info */}
          <div className="text-xs text-gray-500 border-t border-gray-200 pt-4">
            <p>Calculated: {format(new Date(entry.calculatedAt), "MMM d, yyyy 'at' h:mm a")}</p>
            {snapshot && (
              <p>Snapshot Date: {format(new Date(snapshot.snapshotDate), "MMM d, yyyy 'at' h:mm a")}</p>
            )}
          </div>
        </div>

        {/* Request Compensation Dialog */}
        <Dialog open={requestDialogOpen} onOpenChange={setRequestDialogOpen}>
          <DialogContent className="bg-white border border-gray-200 shadow-lg">
            <DialogHeader>
              <DialogTitle className="text-gray-900">Request Compensation</DialogTitle>
              <DialogDescription className="text-gray-600">
                Convert absent days to paid leave days for this payroll entry
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="fromAbsentDays" className="text-gray-700">Absent Days to Convert</Label>
                <Input
                  id="fromAbsentDays"
                  type="number"
                  min="1"
                  max={snapshot?.absentDays || 1}
                  value={fromAbsentDays}
                  onChange={(e) => setFromAbsentDays(e.target.value)}
                  className="bg-white border-gray-300 text-gray-900"
                />
                <p className="text-xs text-gray-500">
                  Available: {snapshot?.absentDays || 0} absent days
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="toLeaveDays" className="text-gray-700">Paid Leave Days to Add</Label>
                <Input
                  id="toLeaveDays"
                  type="number"
                  min="1"
                  value={toLeaveDays}
                  onChange={(e) => setToLeaveDays(e.target.value)}
                  className="bg-white border-gray-300 text-gray-900"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="requestReason" className="text-gray-700">Reason *</Label>
                <Textarea
                  id="requestReason"
                  value={requestReason}
                  onChange={(e) => setRequestReason(e.target.value)}
                  placeholder="Explain why this compensation is needed..."
                  className="bg-white border-gray-300 text-gray-900 min-h-[100px]"
                  required
                />
              </div>
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setRequestDialogOpen(false)}
                className="border-gray-300 text-gray-700 hover:bg-gray-100"
              >
                Cancel
              </Button>
              <Button
                onClick={() => {
                  if (!requestReason.trim()) {
                    toast({
                      title: "Error",
                      description: "Please provide a reason for the compensation request",
                      variant: "destructive",
                    });
                    return;
                  }
                  createRequestMutation.mutate({
                    fromAbsentDays: parseInt(fromAbsentDays) || 1,
                    toLeaveDays: parseInt(toLeaveDays) || 1,
                    requestReason: requestReason.trim(),
                  });
                }}
                disabled={createRequestMutation.isPending}
                className="bg-gray-900 text-white hover:bg-gray-800 border-0"
              >
                {createRequestMutation.isPending ? "Submitting..." : "Submit Request"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Approve Request Dialog */}
        <Dialog open={approveDialogOpen} onOpenChange={setApproveDialogOpen}>
          <DialogContent className="bg-white border border-gray-200 shadow-lg">
            <DialogHeader>
              <DialogTitle className="text-gray-900">Approve Compensation Request</DialogTitle>
              <DialogDescription className="text-gray-600">
                This will recalculate the payroll entry with updated absent/leave days. Attendance records will remain unchanged.
              </DialogDescription>
            </DialogHeader>
            {selectedRequest && (
              <div className="space-y-4 py-4">
                <div className="bg-gray-50 rounded-lg p-3 border border-gray-200">
                  <p className="text-sm text-gray-600 mb-1">Request Details</p>
                  <p className="text-sm font-medium text-gray-900">
                    Convert {selectedRequest.fromAbsentDays} absent {selectedRequest.fromAbsentDays === 1 ? "day" : "days"} to {selectedRequest.toLeaveDays} paid leave {selectedRequest.toLeaveDays === 1 ? "day" : "days"}
                  </p>
                  <p className="text-xs text-gray-600 mt-2">{selectedRequest.requestReason}</p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="approvalReason" className="text-gray-700">Approval Reason *</Label>
                  <Textarea
                    id="approvalReason"
                    value={approvalReason}
                    onChange={(e) => setApprovalReason(e.target.value)}
                    placeholder="Provide a reason for approval..."
                    className="bg-white border-gray-300 text-gray-900 min-h-[100px]"
                    required
                  />
                </div>
              </div>
            )}
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setApproveDialogOpen(false)}
                className="border-gray-300 text-gray-700 hover:bg-gray-100"
              >
                Cancel
              </Button>
              <Button
                onClick={() => {
                  if (!approvalReason.trim()) {
                    toast({
                      title: "Error",
                      description: "Please provide an approval reason",
                      variant: "destructive",
                    });
                    return;
                  }
                  if (selectedRequest) {
                    approveRequestMutation.mutate({
                      requestId: selectedRequest.id,
                      approvalReason: approvalReason.trim(),
                    });
                  }
                }}
                disabled={approveRequestMutation.isPending || !selectedRequest}
                className="bg-green-600 text-white hover:bg-green-700 border-0"
              >
                {approveRequestMutation.isPending ? "Approving..." : "Approve Request"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Reject Request Dialog */}
        <Dialog open={rejectDialogOpen} onOpenChange={setRejectDialogOpen}>
          <DialogContent className="bg-white border border-gray-200 shadow-lg">
            <DialogHeader>
              <DialogTitle className="text-gray-900">Reject Compensation Request</DialogTitle>
              <DialogDescription className="text-gray-600">
                This will reject the compensation request. The payroll entry will remain unchanged.
              </DialogDescription>
            </DialogHeader>
            {selectedRequest && (
              <div className="space-y-4 py-4">
                <div className="bg-gray-50 rounded-lg p-3 border border-gray-200">
                  <p className="text-sm text-gray-600 mb-1">Request Details</p>
                  <p className="text-sm font-medium text-gray-900">
                    Convert {selectedRequest.fromAbsentDays} absent {selectedRequest.fromAbsentDays === 1 ? "day" : "days"} to {selectedRequest.toLeaveDays} paid leave {selectedRequest.toLeaveDays === 1 ? "day" : "days"}
                  </p>
                  <p className="text-xs text-gray-600 mt-2">{selectedRequest.requestReason}</p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="rejectionReason" className="text-gray-700">Rejection Reason *</Label>
                  <Textarea
                    id="rejectionReason"
                    value={approvalReason}
                    onChange={(e) => setApprovalReason(e.target.value)}
                    placeholder="Provide a reason for rejection..."
                    className="bg-white border-gray-300 text-gray-900 min-h-[100px]"
                    required
                  />
                </div>
              </div>
            )}
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setRejectDialogOpen(false)}
                className="border-gray-300 text-gray-700 hover:bg-gray-100"
              >
                Cancel
              </Button>
              <Button
                onClick={() => {
                  if (!approvalReason.trim()) {
                    toast({
                      title: "Error",
                      description: "Please provide a rejection reason",
                      variant: "destructive",
                    });
                    return;
                  }
                  if (selectedRequest) {
                    rejectRequestMutation.mutate({
                      requestId: selectedRequest.id,
                      approvalReason: approvalReason.trim(),
                    });
                  }
                }}
                disabled={rejectRequestMutation.isPending || !selectedRequest}
                className="bg-red-600 text-white hover:bg-red-700 border-0"
              >
                {rejectRequestMutation.isPending ? "Rejecting..." : "Reject Request"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </SheetContent>
    </Sheet>
  );
}

