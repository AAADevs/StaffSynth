/**
 * Leave Management Admin Page
 * 
 * Admin page for managing:
 * - Leave policies (create, edit, delete)
 * - Employee leave balances (view, adjust)
 * - Leave requests (approve/reject)
 * - Leave settings audit trail
 */

import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter, DialogClose } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { Plus, Pencil, Trash2, Check, X, Clock, FileText, AlertCircle, History } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import { usePermissions } from "@/hooks/usePermissions";
import MyLeaves from "./my-leaves";

// ============================================================================
// TYPES
// ============================================================================

interface LeavePolicy {
  id: number;
  name: string;
  leaveTypeId: number;
  methodType: string;
  accrualFrequency?: string;
  accrualRate?: number;
  maxDaysPerYear?: number;
  accrualCap?: number;
  carryOverType?: string;
  carryOverValue?: number;
  carryOverCap?: number;
  proRataEnabled?: boolean;
  allowNegativeBalance?: boolean;
  negativeBalanceLimit?: number;
  isActive?: boolean;
  createdAt?: string;
}

interface LeaveType {
  id: number;
  name: string;
}

interface LeaveRequest {
  id: number;
  employeeId: number;
  employeeName?: string;
  startDate: string;
  endDate: string;
  status: string;
  leaveTypeId?: number;
  totalDays?: number;
  notes?: string;
  rejectedReason?: string;
  createdAt: string;
}

interface LeaveBalance {
  id: number;
  employeeId: number;
  employeeName?: string;
  leaveTypeId: number;
  year: number;
  totalAccrued: number;
  frontLoadedAmount: number;
  used: number;
  carriedOver: number;
  forfeited: number;
  adjustment: number;
}

interface AuditLog {
  id: number;
  action: string;
  entityType: string;
  entityId?: number;
  changedBy: string;
  notes?: string;
  createdAt: string;
}

// ============================================================================
// COMPONENT
// ============================================================================

export default function LeaveManagement() {
  const { hasAnyPermission, isLoading } = usePermissions();
  const [, setLocation] = useLocation();
  const initialEmployeeId =
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("employeeId") || ""
      : "";
  const [activeTab, setActiveTab] = useState("requests");
  const [employeeFilter, setEmployeeFilter] = useState(initialEmployeeId);

  const canManageLeaves = hasAnyPermission(["leaves:view", "leaves:edit", "leaves:manage"]);

  if (isLoading) {
    return <p className="text-[#c3c8d9] text-center py-8">Loading...</p>;
  }

  if (!canManageLeaves) {
    return <MyLeaves />;
  }

  return (
    <div className="relative w-full max-w-none space-y-6" style={{ fontFamily: "'Aeonik', sans-serif" }}>
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="bg-[rgba(8,13,31,0.6)] border border-[rgba(38,52,83,0.3)]">
          <TabsTrigger value="requests" className="data-[state=active]:bg-[#2f8cff]/20 data-[state=active]:text-[#2f8cff]">
            <Clock className="w-4 h-4 mr-2" /> Leave Requests
          </TabsTrigger>
          <TabsTrigger value="policies" className="data-[state=active]:bg-[#2f8cff]/20 data-[state=active]:text-[#2f8cff]">
            <FileText className="w-4 h-4 mr-2" /> Leave Policies
          </TabsTrigger>
          <TabsTrigger value="balances" className="data-[state=active]:bg-[#2f8cff]/20 data-[state=active]:text-[#2f8cff]">
            <AlertCircle className="w-4 h-4 mr-2" /> Balances
          </TabsTrigger>
          <TabsTrigger value="audit" className="data-[state=active]:bg-[#2f8cff]/20 data-[state=active]:text-[#2f8cff]">
            <History className="w-4 h-4 mr-2" /> Audit Log
          </TabsTrigger>
        </TabsList>

        <TabsContent value="requests">
          <LeaveRequestsTab
            employeeId={employeeFilter}
            onClearEmployeeFilter={() => {
              setEmployeeFilter("");
              setLocation("/leave-management");
            }}
          />
        </TabsContent>
        <TabsContent value="policies">
          <LeavePoliciesTab />
        </TabsContent>
        <TabsContent value="balances">
          <LeaveBalancesTab />
        </TabsContent>
        <TabsContent value="audit">
          <AuditLogTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}

// ============================================================================
// LEAVE REQUESTS TAB
// ============================================================================

function LeaveRequestsTab({
  employeeId = "",
  onClearEmployeeFilter,
}: {
  employeeId?: string;
  onClearEmployeeFilter?: () => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { hasAnyPermission } = usePermissions();
  const [statusFilter, setStatusFilter] = useState("all");
  const [rejectReason, setRejectReason] = useState("");
  const [rejectingId, setRejectingId] = useState<number | null>(null);
  const canUpdateLeaveRequests = hasAnyPermission(["leaves:edit", "leaves:manage"]);

  const { data: requests = [], isLoading } = useQuery<LeaveRequest[]>({
    queryKey: ["/api/admin/leave-requests", { status: statusFilter, employeeId }],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (employeeId) params.set("employeeId", employeeId);
      const query = params.toString();
      const res = await fetch(`/api/admin/leave-requests${query ? `?${query}` : ""}`);
      if (!res.ok) throw new Error("Failed to fetch");
      return res.json();
    },
  });

  const filteredRequests = useMemo(() => {
    if (!employeeId) return requests;
    return requests.filter(
      (request) => String(request.employeeId) === String(employeeId),
    );
  }, [employeeId, requests]);

  const { data: leaveTypes = [] } = useQuery<LeaveType[]>({
    queryKey: ["/api/leave-types"],
  });

  const statusMutation = useMutation({
    mutationFn: async ({ id, status, rejectedReason }: { id: number; status: string; rejectedReason?: string }) => {
      const res = await apiRequest("PATCH", `/api/admin/leave-requests/${id}/status`, { status, rejectedReason });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/leave-requests"] });
      toast({ title: "Leave request updated" });
      setRejectingId(null);
      setRejectReason("");
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const getLeaveTypeName = (id?: number) => {
    if (!id) return 'N/A';
    return leaveTypes.find(lt => lt.id === id)?.name || `Type #${id}`;
  };

  return (
    <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)]">
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <div className="space-y-1">
          <CardTitle className="text-[#f9faff]">Leave Requests</CardTitle>
          {employeeId && (
            <p className="text-xs text-[#676d7f]">
              Showing archived employee history only.
              {onClearEmployeeFilter && (
                <button
                  type="button"
                  className="ml-2 text-[#8fc4ff] hover:underline"
                  onClick={onClearEmployeeFilter}
                >
                  Clear filter
                </button>
              )}
            </p>
          )}
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-[130px] bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
            <SelectItem value="all" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>All</SelectItem>
            <SelectItem value="pending" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Pending</SelectItem>
            <SelectItem value="approved" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Approved</SelectItem>
            <SelectItem value="rejected" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Rejected</SelectItem>
          </SelectContent>
        </Select>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <p className="text-[#c3c8d9] text-center py-8">Loading...</p>
        ) : filteredRequests.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-[rgba(38,52,83,0.3)]">
                  <th className="text-left py-3 px-3 text-xs font-medium text-[#c3c8d9] uppercase">Employee</th>
                  <th className="text-left py-3 px-3 text-xs font-medium text-[#c3c8d9] uppercase">Type</th>
                  <th className="text-left py-3 px-3 text-xs font-medium text-[#c3c8d9] uppercase">Period</th>
                  <th className="text-center py-3 px-3 text-xs font-medium text-[#c3c8d9] uppercase">Days</th>
                  <th className="text-center py-3 px-3 text-xs font-medium text-[#c3c8d9] uppercase">Status</th>
                  <th className="text-left py-3 px-3 text-xs font-medium text-[#c3c8d9] uppercase">Notes</th>
                  {canUpdateLeaveRequests && (
                    <th className="text-center py-3 px-3 text-xs font-medium text-[#c3c8d9] uppercase">Actions</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {filteredRequests.map(req => (
                  <tr key={req.id} className="border-b border-[rgba(38,52,83,0.15)] hover:bg-[rgba(38,52,83,0.1)]">
                    <td className="py-3 px-3 text-sm text-[#f9faff]">{req.employeeName || `#${req.employeeId}`}</td>
                    <td className="py-3 px-3 text-sm text-[#c3c8d9]">{getLeaveTypeName(req.leaveTypeId)}</td>
                    <td className="py-3 px-3 text-sm text-[#c3c8d9]">
                      {new Date(req.startDate).toLocaleDateString()} - {new Date(req.endDate).toLocaleDateString()}
                    </td>
                    <td className="py-3 px-3 text-sm text-center text-[#f9faff]">{req.totalDays || '-'}</td>
                    <td className="py-3 px-3 text-center">
                      <Badge className={
                        req.status === 'approved' ? 'bg-green-500/20 text-green-400' :
                        req.status === 'pending' ? 'bg-yellow-500/20 text-yellow-400' :
                        'bg-red-500/20 text-red-400'
                      }>
                        {req.status}
                      </Badge>
                    </td>
                    <td className="py-3 px-3 text-sm text-[#c3c8d9] max-w-[150px] truncate">{req.notes || '-'}</td>
                    {canUpdateLeaveRequests && (
                      <td className="py-3 px-3 text-center">
                        {req.status === 'pending' && (
                          <div className="flex items-center justify-center gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => statusMutation.mutate({ id: req.id, status: 'approved' })}
                              disabled={statusMutation.isPending}
                              className="text-green-400 hover:text-green-300 hover:bg-green-500/10"
                            >
                              <Check className="w-4 h-4" />
                            </Button>
                            {rejectingId === req.id ? (
                              <div className="flex items-center gap-1">
                                <Input
                                  value={rejectReason}
                                  onChange={(e) => setRejectReason(e.target.value)}
                                  placeholder="Reason..."
                                  className="h-8 w-32 text-xs bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)] text-[#f9faff]"
                                />
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => statusMutation.mutate({ id: req.id, status: 'rejected', rejectedReason: rejectReason })}
                                  className="text-red-400"
                                >
                                  <Check className="w-3 h-3" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => { setRejectingId(null); setRejectReason(""); }}
                                  className="text-[#c3c8d9]"
                                >
                                  <X className="w-3 h-3" />
                                </Button>
                              </div>
                            ) : (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setRejectingId(req.id)}
                                className="text-red-400 hover:text-red-300 hover:bg-red-500/10"
                              >
                                <X className="w-4 h-4" />
                              </Button>
                            )}
                          </div>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-[#c3c8d9] text-center py-8">No {statusFilter !== 'all' ? statusFilter : ''} leave requests</p>
        )}
      </CardContent>
    </Card>
  );
}

// ============================================================================
// LEAVE POLICIES TAB
// ============================================================================

function LeavePoliciesTab() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingPolicy, setEditingPolicy] = useState<LeavePolicy | null>(null);

  const [form, setForm] = useState({
    name: '',
    leaveTypeId: '',
    methodType: 'accrual',
    accrualFrequency: 'monthly',
    accrualRate: '',
    maxDaysPerYear: '',
    accrualCap: '',
    carryOverType: 'none',
    carryOverValue: '',
    carryOverCap: '',
    proRataEnabled: true,
    allowNegativeBalance: false,
    negativeBalanceLimit: '',
    isActive: true,
  });

  const { data: policies = [] } = useQuery<LeavePolicy[]>({
    queryKey: ["/api/leave-policies"],
  });

  const { data: leaveTypes = [] } = useQuery<LeaveType[]>({
    queryKey: ["/api/leave-types"],
  });

  const resetForm = () => {
    setForm({
      name: '', leaveTypeId: '', methodType: 'accrual', accrualFrequency: 'monthly',
      accrualRate: '', maxDaysPerYear: '', accrualCap: '', carryOverType: 'none',
      carryOverValue: '', carryOverCap: '', proRataEnabled: true,
      allowNegativeBalance: false, negativeBalanceLimit: '', isActive: true,
    });
    setEditingPolicy(null);
  };

  const openEdit = (policy: LeavePolicy) => {
    setEditingPolicy(policy);
    setForm({
      name: policy.name,
      leaveTypeId: String(policy.leaveTypeId),
      methodType: policy.methodType,
      accrualFrequency: policy.accrualFrequency || 'monthly',
      accrualRate: policy.accrualRate ? String(policy.accrualRate) : '',
      maxDaysPerYear: policy.maxDaysPerYear ? String(policy.maxDaysPerYear) : '',
      accrualCap: policy.accrualCap ? String(policy.accrualCap) : '',
      carryOverType: policy.carryOverType || 'none',
      carryOverValue: policy.carryOverValue ? String(policy.carryOverValue) : '',
      carryOverCap: policy.carryOverCap ? String(policy.carryOverCap) : '',
      proRataEnabled: policy.proRataEnabled ?? true,
      allowNegativeBalance: policy.allowNegativeBalance ?? false,
      negativeBalanceLimit: policy.negativeBalanceLimit ? String(policy.negativeBalanceLimit) : '',
      isActive: policy.isActive ?? true,
    });
    setIsDialogOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: async (data: any) => {
      const url = editingPolicy ? `/api/leave-policies/${editingPolicy.id}` : '/api/leave-policies';
      const method = editingPolicy ? 'PATCH' : 'POST';
      const res = await apiRequest(method, url, data);
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/leave-policies"] });
      setIsDialogOpen(false);
      resetForm();
      toast({ title: editingPolicy ? "Policy updated" : "Policy created" });
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await apiRequest("DELETE", `/api/leave-policies/${id}`);
      if (!res.ok) throw new Error("Failed to delete");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/leave-policies"] });
      toast({ title: "Policy deleted" });
    },
  });

  const handleSave = () => {
    const payload: any = {
      name: form.name,
      leaveTypeId: parseInt(form.leaveTypeId),
      methodType: form.methodType,
      maxDaysPerYear: form.maxDaysPerYear ? parseFloat(form.maxDaysPerYear) : undefined,
      proRataEnabled: form.proRataEnabled,
      allowNegativeBalance: form.allowNegativeBalance,
      isActive: form.isActive,
      carryOverType: form.carryOverType,
    };

    if (form.methodType === 'accrual') {
      payload.accrualFrequency = form.accrualFrequency;
      payload.accrualRate = form.accrualRate ? parseFloat(form.accrualRate) : undefined;
      payload.accrualCap = form.accrualCap ? parseFloat(form.accrualCap) : undefined;
    }

    if (form.carryOverType !== 'none') {
      payload.carryOverValue = form.carryOverValue ? parseFloat(form.carryOverValue) : undefined;
      payload.carryOverCap = form.carryOverCap ? parseFloat(form.carryOverCap) : undefined;
    }

    if (form.allowNegativeBalance) {
      payload.negativeBalanceLimit = form.negativeBalanceLimit ? parseFloat(form.negativeBalanceLimit) : 0;
    }

    saveMutation.mutate(payload);
  };

  const getLeaveTypeName = (id: number) => leaveTypes.find(lt => lt.id === id)?.name || `Type #${id}`;

  return (
    <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)]">
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-[#f9faff]">Leave Policies</CardTitle>
        <Dialog open={isDialogOpen} onOpenChange={(open) => { setIsDialogOpen(open); if (!open) resetForm(); }}>
          <DialogTrigger asChild>
            <PurpleLiquidButton icon={Plus}>
              New Policy
            </PurpleLiquidButton>
          </DialogTrigger>
          <DialogContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)] text-[#f9faff] max-w-lg max-h-[80vh] overflow-y-auto" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            <DialogHeader>
              <DialogTitle>{editingPolicy ? 'Edit Policy' : 'Create Leave Policy'}</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div>
                <Label className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Policy Name *</Label>
                <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                  placeholder="e.g., Annual Leave Policy" />
              </div>
              <div>
                <Label className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Leave Type *</Label>
                <Select value={form.leaveTypeId} onValueChange={(v) => setForm({ ...form, leaveTypeId: v })}>
                  <SelectTrigger className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    <SelectValue placeholder="Select leave type" />
                  </SelectTrigger>
                  <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                    {leaveTypes.map(lt => (
                      <SelectItem key={lt.id} value={String(lt.id)} className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>{lt.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Allocation Method *</Label>
                <Select value={form.methodType} onValueChange={(v) => setForm({ ...form, methodType: v })}>
                  <SelectTrigger className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                    <SelectItem value="accrual" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Accrual (earn over time)</SelectItem>
                    <SelectItem value="front_load" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Front-load (allocate upfront)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Max Days Per Year</Label>
                <Input type="number" value={form.maxDaysPerYear} onChange={(e) => setForm({ ...form, maxDaysPerYear: e.target.value })}
                  className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                  placeholder="e.g., 20" />
              </div>

              {form.methodType === 'accrual' && (
                <>
                  <div>
                    <Label className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Accrual Frequency</Label>
                    <Select value={form.accrualFrequency} onValueChange={(v) => setForm({ ...form, accrualFrequency: v })}>
                      <SelectTrigger className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                        <SelectItem value="daily" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Daily</SelectItem>
                        <SelectItem value="weekly" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Weekly</SelectItem>
                        <SelectItem value="bi_weekly" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Bi-weekly</SelectItem>
                        <SelectItem value="monthly" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Monthly</SelectItem>
                        <SelectItem value="quarterly" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Quarterly</SelectItem>
                        <SelectItem value="annually" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Annually</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Accrual Rate (days per period)</Label>
                    <Input type="number" step="0.01" value={form.accrualRate}
                      onChange={(e) => setForm({ ...form, accrualRate: e.target.value })}
                      className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                      placeholder="Auto-calculated if empty" />
                  </div>
                  <div>
                    <Label className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Accrual Cap (max balance)</Label>
                    <Input type="number" step="0.01" value={form.accrualCap}
                      onChange={(e) => setForm({ ...form, accrualCap: e.target.value })}
                      className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                      placeholder="No cap if empty" />
                  </div>
                </>
              )}

              <div>
                <Label className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Carry-Over Type</Label>
                <Select value={form.carryOverType} onValueChange={(v) => setForm({ ...form, carryOverType: v })}>
                  <SelectTrigger className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                    <SelectItem value="none" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>No carry-over</SelectItem>
                    <SelectItem value="unlimited" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Unlimited</SelectItem>
                    <SelectItem value="percentage" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Percentage</SelectItem>
                    <SelectItem value="fixed" className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Fixed days</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {(form.carryOverType === 'percentage' || form.carryOverType === 'fixed') && (
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      {form.carryOverType === 'percentage' ? 'Carry-Over %' : 'Max Carry-Over Days'}
                    </Label>
                    <Input type="number" value={form.carryOverValue}
                      onChange={(e) => setForm({ ...form, carryOverValue: e.target.value })}
                      className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }} />
                  </div>
                  {form.carryOverType === 'percentage' && (
                    <div>
                      <Label className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Max Cap (days)</Label>
                      <Input type="number" value={form.carryOverCap}
                        onChange={(e) => setForm({ ...form, carryOverCap: e.target.value })}
                        className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]"
                        style={{ fontFamily: "'Aeonik', sans-serif" }} />
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center justify-between rounded-lg bg-[rgba(38,52,83,0.15)] px-3 py-2.5 border border-[rgba(38,52,83,0.2)]">
                <Label className="text-[#c3c8d9] text-sm" style={{ fontFamily: "'Aeonik', sans-serif" }}>Pro-Rata for Mid-Year Hires</Label>
                <Switch checked={form.proRataEnabled} onCheckedChange={(v) => setForm({ ...form, proRataEnabled: v })} />
              </div>
              <div className="flex items-center justify-between rounded-lg bg-[rgba(38,52,83,0.15)] px-3 py-2.5 border border-[rgba(38,52,83,0.2)]">
                <Label className="text-[#c3c8d9] text-sm" style={{ fontFamily: "'Aeonik', sans-serif" }}>Allow Negative Balance</Label>
                <Switch checked={form.allowNegativeBalance} onCheckedChange={(v) => setForm({ ...form, allowNegativeBalance: v })} />
              </div>
              {form.allowNegativeBalance && (
                <div>
                  <Label className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Negative Balance Limit (days)</Label>
                  <Input type="number" value={form.negativeBalanceLimit}
                    onChange={(e) => setForm({ ...form, negativeBalanceLimit: e.target.value })}
                    className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                    placeholder="e.g., 5" />
                </div>
              )}
              <div className="flex items-center justify-between rounded-lg bg-[rgba(38,52,83,0.15)] px-3 py-2.5 border border-[rgba(38,52,83,0.2)]">
                <Label className="text-[#c3c8d9] text-sm" style={{ fontFamily: "'Aeonik', sans-serif" }}>Active</Label>
                <Switch checked={form.isActive} onCheckedChange={(v) => setForm({ ...form, isActive: v })} />
              </div>
            </div>
            <DialogFooter className="gap-2 sm:gap-0">
              <DialogClose asChild>
                <PurpleLiquidButton>Cancel</PurpleLiquidButton>
              </DialogClose>
              <PurpleLiquidButton onClick={handleSave} disabled={saveMutation.isPending}>
                {saveMutation.isPending ? 'Saving...' : editingPolicy ? 'Update Policy' : 'Create Policy'}
              </PurpleLiquidButton>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardHeader>
      <CardContent>
        {policies.length > 0 ? (
          <div className="space-y-3">
            {policies.map(policy => (
              <div key={policy.id} className="border border-[rgba(38,52,83,0.3)] rounded-lg p-4 hover:border-[rgba(47,140,255,0.3)] transition-colors">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-medium text-[#f9faff]">{policy.name}</h3>
                      <Badge className={policy.isActive ? 'bg-green-500/20 text-green-400' : 'bg-gray-500/20 text-gray-400'}>
                        {policy.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                    </div>
                    <p className="text-xs text-[#c3c8d9] mt-1">
                      {getLeaveTypeName(policy.leaveTypeId)} &bull; {policy.methodType === 'accrual' ? 'Accrual' : 'Front-load'}
                      {policy.maxDaysPerYear && ` &bull; ${policy.maxDaysPerYear} days/year`}
                      {policy.accrualFrequency && ` &bull; ${policy.accrualFrequency}`}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button variant="ghost" size="sm" onClick={() => openEdit(policy)} className="text-[#2f8cff]">
                      <Pencil className="w-4 h-4" />
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => deleteMutation.mutate(policy.id)}
                      disabled={deleteMutation.isPending}
                      className="text-red-400 hover:text-red-300 hover:bg-red-500/10">
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[#c3c8d9] text-center py-8">No leave policies configured yet</p>
        )}
      </CardContent>
    </Card>
  );
}

// ============================================================================
// LEAVE BALANCES TAB
// ============================================================================

function LeaveBalancesTab() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [year] = useState(new Date().getFullYear());
  const [adjustDialog, setAdjustDialog] = useState(false);
  const [adjustForm, setAdjustForm] = useState({ employeeId: '', leaveTypeId: '', adjustment: '', reason: '' });

  const { data: balances = [] } = useQuery<LeaveBalance[]>({
    queryKey: ["/api/admin/leave-balances", { year }],
    queryFn: async () => {
      const res = await fetch(`/api/admin/leave-balances?year=${year}`);
      if (!res.ok) throw new Error("Failed to fetch");
      return res.json();
    },
  });

  const { data: leaveTypes = [] } = useQuery<LeaveType[]>({
    queryKey: ["/api/leave-types"],
  });

  const adjustMutation = useMutation({
    mutationFn: async (data: any) => {
      const res = await apiRequest("POST", "/api/admin/leave-balances/adjust", data);
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/leave-balances"] });
      setAdjustDialog(false);
      toast({ title: "Balance adjusted" });
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const getLeaveTypeName = (id: number) => leaveTypes.find(lt => lt.id === id)?.name || `Type #${id}`;

  return (
    <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)]">
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-[#f9faff]">Leave Balances ({year})</CardTitle>
        <Dialog open={adjustDialog} onOpenChange={setAdjustDialog}>
          <DialogTrigger asChild>
            <PurpleLiquidButton>
              Manual Adjustment
            </PurpleLiquidButton>
          </DialogTrigger>
          <DialogContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            <DialogHeader>
              <DialogTitle className="text-[#f9faff] text-lg" style={{ fontFamily: "'Aeonik', sans-serif" }}>Adjust Leave Balance</DialogTitle>
            </DialogHeader>
            <div className="space-y-5 py-4">
              <div className="space-y-1.5">
                <Label className="text-[#c3c8d9] text-sm" style={{ fontFamily: "'Aeonik', sans-serif" }}>Employee ID</Label>
                <Input value={adjustForm.employeeId} onChange={(e) => setAdjustForm({ ...adjustForm, employeeId: e.target.value })}
                  className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] h-10"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                  placeholder="Employee ID" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-[#c3c8d9] text-sm" style={{ fontFamily: "'Aeonik', sans-serif" }}>Leave Type</Label>
                <Select value={adjustForm.leaveTypeId} onValueChange={(v) => setAdjustForm({ ...adjustForm, leaveTypeId: v })}>
                  <SelectTrigger className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] h-10" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                    <SelectValue placeholder="Select type" />
                  </SelectTrigger>
                  <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                    {leaveTypes.map(lt => (
                      <SelectItem key={lt.id} value={String(lt.id)} className="text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]" style={{ fontFamily: "'Aeonik', sans-serif" }}>{lt.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-[#c3c8d9] text-sm" style={{ fontFamily: "'Aeonik', sans-serif" }}>Adjustment (+ or - days)</Label>
                <Input type="number" step="0.5" value={adjustForm.adjustment}
                  onChange={(e) => setAdjustForm({ ...adjustForm, adjustment: e.target.value })}
                  className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] h-10"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                  placeholder="e.g., 2 or -1" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-[#c3c8d9] text-sm" style={{ fontFamily: "'Aeonik', sans-serif" }}>Reason</Label>
                <Textarea value={adjustForm.reason} onChange={(e) => setAdjustForm({ ...adjustForm, reason: e.target.value })}
                  className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] min-h-[80px]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }} />
              </div>
            </div>
            <DialogFooter className="gap-2 sm:gap-0">
              <DialogClose asChild>
                <PurpleLiquidButton>Cancel</PurpleLiquidButton>
              </DialogClose>
              <PurpleLiquidButton onClick={() => adjustMutation.mutate({
                employeeId: parseInt(adjustForm.employeeId),
                leaveTypeId: parseInt(adjustForm.leaveTypeId),
                adjustment: parseFloat(adjustForm.adjustment),
                reason: adjustForm.reason,
                year,
              })}>
                Apply Adjustment
              </PurpleLiquidButton>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardHeader>
      <CardContent>
        {balances.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-[rgba(38,52,83,0.3)]">
                  <th className="text-left py-3 px-3 text-xs font-medium text-[#c3c8d9] uppercase">Employee</th>
                  <th className="text-left py-3 px-3 text-xs font-medium text-[#c3c8d9] uppercase">Type</th>
                  <th className="text-right py-3 px-3 text-xs font-medium text-[#c3c8d9] uppercase">Accrued</th>
                  <th className="text-right py-3 px-3 text-xs font-medium text-[#c3c8d9] uppercase">Front-Loaded</th>
                  <th className="text-right py-3 px-3 text-xs font-medium text-[#c3c8d9] uppercase">Carried</th>
                  <th className="text-right py-3 px-3 text-xs font-medium text-[#c3c8d9] uppercase">Used</th>
                  <th className="text-right py-3 px-3 text-xs font-medium text-[#c3c8d9] uppercase">Adjustment</th>
                  <th className="text-right py-3 px-3 text-xs font-medium text-[#c3c8d9] uppercase">Remaining</th>
                </tr>
              </thead>
              <tbody>
                {balances.map(b => {
                  const total = b.totalAccrued + b.frontLoadedAmount + b.carriedOver + b.adjustment;
                  const remaining = total - b.used - b.forfeited;
                  return (
                    <tr key={b.id} className="border-b border-[rgba(38,52,83,0.15)]">
                      <td className="py-3 px-3 text-sm text-[#f9faff]">{b.employeeName || `Employee #${b.employeeId}`}</td>
                      <td className="py-3 px-3 text-sm text-[#c3c8d9]">{getLeaveTypeName(b.leaveTypeId)}</td>
                      <td className="py-3 px-3 text-sm text-right text-[#f9faff]">{b.totalAccrued.toFixed(1)}</td>
                      <td className="py-3 px-3 text-sm text-right text-[#f9faff]">{b.frontLoadedAmount.toFixed(1)}</td>
                      <td className="py-3 px-3 text-sm text-right text-[#f9faff]">{b.carriedOver.toFixed(1)}</td>
                      <td className="py-3 px-3 text-sm text-right text-red-400">{b.used.toFixed(1)}</td>
                      <td className="py-3 px-3 text-sm text-right text-[#f9faff]">{b.adjustment.toFixed(1)}</td>
                      <td className="py-3 px-3 text-sm text-right font-medium text-[#2f8cff]">{remaining.toFixed(1)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-[#c3c8d9] text-center py-8">No leave balances for {year}</p>
        )}
      </CardContent>
    </Card>
  );
}

// ============================================================================
// AUDIT LOG TAB
// ============================================================================

function AuditLogTab() {
  const { data: logs = [] } = useQuery<AuditLog[]>({
    queryKey: ["/api/leave-settings-audit"],
  });

  return (
    <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)]">
      <CardHeader>
        <CardTitle className="text-[#f9faff]">Settings Change History</CardTitle>
      </CardHeader>
      <CardContent>
        {logs.length > 0 ? (
          <div className="space-y-2">
            {logs.map(log => (
              <div key={log.id} className="flex items-center justify-between p-3 rounded-lg bg-[rgba(38,52,83,0.2)]">
                <div>
                  <p className="text-sm text-[#f9faff]">
                    <span className="capitalize">{log.action}</span> {log.entityType}
                    {log.entityId ? ` #${log.entityId}` : ''}
                  </p>
                  {log.notes && <p className="text-xs text-[#c3c8d9] mt-1">{log.notes}</p>}
                </div>
                <div className="text-right">
                  <p className="text-xs text-[#c3c8d9]">{new Date(log.createdAt).toLocaleString()}</p>
                  <p className="text-xs text-[#c3c8d9]">by {log.changedBy}</p>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[#c3c8d9] text-center py-8">No audit logs yet</p>
        )}
      </CardContent>
    </Card>
  );
}
