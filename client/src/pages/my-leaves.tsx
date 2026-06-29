/**
 * My Leaves Page
 * 
 * Employee self-service page for leave management:
 * - Leave balance summary per type
 * - Submit new leave request
 * - View leave request history with status
 * - Cancel pending leave requests
 */

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger, DialogClose } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { Plus, X, Calendar, Trash2, AlertCircle } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";

interface LeaveType {
  id: string;
  name: string;
  maxDaysPerYear: number;
  isPaid: boolean;
  requiresApproval: boolean;
}

interface LeaveBalanceSummary {
  leaveTypeId: string;
  leaveTypeName: string;
  total: number;
  used: number;
  remaining: number;
  carriedOver: number;
  accrued: number;
  frontLoaded: number;
  adjustment: number;
  forfeited: number;
}

interface LeaveRequest {
  id: string;
  startDate: string;
  endDate: string;
  status: string;
  leaveTypeId?: string;
  totalDays?: number;
  halfDayType?: string;
  notes?: string;
  rejectedReason?: string;
  approvedAt?: string;
  createdAt: string;
}

export default function MyLeaves() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());

  // Form state
  const [formData, setFormData] = useState({
    leaveTypeId: '',
    startDate: '',
    endDate: '',
    halfDayType: '',
    notes: '',
  });

  const { data: leaveTypes = [] } = useQuery<LeaveType[]>({
    queryKey: ["/api/my/leave-types"],
  });

  const { data: leaveBalance = [] } = useQuery<LeaveBalanceSummary[]>({
    queryKey: ["/api/my/leave-balance", { year: selectedYear }],
    queryFn: async () => {
      const res = await fetch(`/api/my/leave-balance?year=${selectedYear}`);
      if (!res.ok) throw new Error("Failed to fetch balance");
      return res.json();
    },
  });

  const { data: leaveRequests = [], isLoading } = useQuery<LeaveRequest[]>({
    queryKey: ["/api/my/leave-requests", { year: selectedYear }],
    queryFn: async () => {
      const res = await fetch(`/api/my/leave-requests?year=${selectedYear}`);
      if (!res.ok) throw new Error("Failed to fetch requests");
      return res.json();
    },
  });

  const submitMutation = useMutation({
    mutationFn: async (data: any) => {
      const res = await apiRequest("POST", "/api/my/leave-requests", data);
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed to submit leave request");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/my/leave-requests"] });
      queryClient.invalidateQueries({ queryKey: ["/api/my/leave-balance"] });
      setIsDialogOpen(false);
      setFormData({ leaveTypeId: '', startDate: '', endDate: '', halfDayType: '', notes: '' });
      toast({ title: "Leave request submitted successfully" });
    },
    onError: (err: Error) => {
      toast({ title: "Failed to submit", description: err.message, variant: "destructive" });
    },
  });

  const cancelMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await apiRequest("DELETE", `/api/my/leave-requests/${id}`);
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed to cancel");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/my/leave-requests"] });
      queryClient.invalidateQueries({ queryKey: ["/api/my/leave-balance"] });
      toast({ title: "Leave request cancelled" });
    },
    onError: (err: Error) => {
      toast({ title: "Failed to cancel", description: err.message, variant: "destructive" });
    },
  });

  const handleSubmit = () => {
    if (!formData.leaveTypeId || !formData.startDate || !formData.endDate) {
      toast({ title: "Please fill all required fields", variant: "destructive" });
      return;
    }
    submitMutation.mutate({
      leaveTypeId: formData.leaveTypeId,
      startDate: formData.startDate,
      endDate: formData.endDate,
      halfDayType: formData.halfDayType || undefined,
      notes: formData.notes || undefined,
    });
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'approved': return 'bg-green-500/20 text-green-400';
      case 'pending': return 'bg-yellow-500/20 text-yellow-400';
      case 'rejected': return 'bg-red-500/20 text-red-400';
      default: return 'bg-gray-500/20 text-gray-400';
    }
  };

  const getLeaveTypeName = (id?: string) => {
    if (!id) return 'Unknown';
    return leaveTypes.find(lt => lt.id === id)?.name || `Type #${id}`;
  };

  const fieldClassName = "h-[50px] rounded-[10px] border-0 bg-[rgba(14,22,42,0.6)] px-[15px] text-sm text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)] focus-visible:ring-0 focus-visible:ring-offset-0";
  const selectContentClassName = "bg-[rgba(14,22,42,0.95)] border-[rgba(38,52,83,0.5)] text-[#f9faff]";
  const selectItemClassName = "text-[#f9faff] hover:bg-[rgba(38,52,83,0.35)] focus:bg-[rgba(38,52,83,0.35)]";

  return (
    <div className="relative w-full space-y-6" style={{ fontFamily: "'Aeonik', sans-serif" }}>
      {/* Header with Actions */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Select value={String(selectedYear)} onValueChange={(v) => setSelectedYear(parseInt(v))}>
            <SelectTrigger className="h-[42px] w-[120px] rounded-[10px] border border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.6)] text-[#f9faff] focus:ring-0 focus:ring-offset-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className={selectContentClassName}>
              {[0, -1, -2].map(offset => {
                const y = new Date().getFullYear() + offset;
                return <SelectItem key={y} value={String(y)} className={selectItemClassName}>{y}</SelectItem>;
              })}
            </SelectContent>
          </Select>
        </div>

        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogTrigger asChild>
            <PurpleLiquidButton icon={Plus} iconSize={16}>
              New Leave Request
            </PurpleLiquidButton>
          </DialogTrigger>
          <DialogContent className="max-w-[640px] p-0 bg-transparent border-0 shadow-none [&>button]:hidden overflow-hidden">
            <div className="relative flex max-h-[90vh] min-h-[620px] w-[640px] flex-col overflow-hidden rounded-[14px] bg-gradient-to-b from-[rgba(5,8,20,0)] to-[#050814] to-[59.679%]">
              <div className="absolute inset-0 rounded-[14px] bg-[rgba(8,13,31,0.72)]" />
              <div className="absolute right-[-24px] top-[400px] size-[256px] rounded-[33554400px] bg-[rgba(47,140,255,0.12)] blur-[100px] filter pointer-events-none" />

              <DialogClose className="absolute right-5 top-5 z-10 flex h-9 w-9 items-center justify-center rounded-full border border-[rgba(255,255,255,0.08)] bg-[rgba(8,13,31,0.72)] text-[#c3c8d9] transition-colors hover:border-[rgba(255,255,255,0.2)] hover:text-[#f9faff]">
                <X className="h-5 w-5" />
              </DialogClose>

              <DialogHeader className="relative px-[32px] pt-[24px] pb-[20px]">
                <div className="mb-3 inline-flex w-fit items-center gap-2 rounded-full border border-[rgba(91,112,151,0.24)] bg-[rgba(12,18,36,0.68)] px-3 py-1.5 text-[12px] text-[#c3c8d9]">
                  <Calendar className="h-4 w-4 text-[#8fc4ff]" />
                  Leave Request
                </div>
                <DialogTitle className="text-[24px] font-medium leading-[32px] text-[#f9faff]">
                  Submit Leave Request
                </DialogTitle>
                <DialogDescription className="mt-2 max-w-[500px] text-[14px] leading-[22px] text-[#aeb6cc]">
                  Select leave type, dates, and optional notes for approval.
                </DialogDescription>
              </DialogHeader>

              <div className="relative h-px w-full bg-[rgba(91,112,151,0.18)]" />

              <div className="relative flex-1 overflow-y-auto px-[32px] py-6">
                <div className="mb-5 rounded-[18px] border border-[rgba(91,112,151,0.22)] bg-[rgba(8,13,31,0.42)] p-5">
                  <div className="mb-4">
                    <Label className="mb-2 block text-[12px] leading-[20px] text-[#f9faff]">
                      Leave Type <span className="text-[#ff3e7a]">*</span>
                    </Label>
                    <Select value={formData.leaveTypeId} onValueChange={(v) => setFormData({ ...formData, leaveTypeId: v })}>
                      <SelectTrigger className={fieldClassName}>
                        <SelectValue placeholder="Select leave type" />
                      </SelectTrigger>
                      <SelectContent className={selectContentClassName}>
                        {leaveTypes.map(lt => (
                          <SelectItem key={lt.id} value={String(lt.id)} className={selectItemClassName}>
                            {lt.name} {lt.isPaid ? '(Paid)' : '(Unpaid)'}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <Label className="mb-2 block text-[12px] leading-[20px] text-[#f9faff]">
                        Start Date <span className="text-[#ff3e7a]">*</span>
                      </Label>
                      <Input
                        type="date"
                        value={formData.startDate}
                        onChange={(e) => setFormData({ ...formData, startDate: e.target.value })}
                        className={fieldClassName}
                      />
                    </div>
                    <div>
                      <Label className="mb-2 block text-[12px] leading-[20px] text-[#f9faff]">
                        End Date <span className="text-[#ff3e7a]">*</span>
                      </Label>
                      <Input
                        type="date"
                        value={formData.endDate}
                        onChange={(e) => setFormData({ ...formData, endDate: e.target.value })}
                        className={fieldClassName}
                      />
                    </div>
                  </div>
                </div>

                <div className="mb-5">
                  <Label className="mb-2 block text-[12px] leading-[20px] text-[#f9faff]">Half Day (optional)</Label>
                  <Select value={formData.halfDayType} onValueChange={(v) => setFormData({ ...formData, halfDayType: v })}>
                    <SelectTrigger className={fieldClassName}>
                      <SelectValue placeholder="Full day" />
                    </SelectTrigger>
                    <SelectContent className={selectContentClassName}>
                      <SelectItem value="none" className={selectItemClassName}>Full Day</SelectItem>
                      <SelectItem value="first_half" className={selectItemClassName}>First Half</SelectItem>
                      <SelectItem value="second_half" className={selectItemClassName}>Second Half</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <Label className="mb-2 block text-[12px] leading-[20px] text-[#f9faff]">Notes (optional)</Label>
                  <Textarea
                    value={formData.notes}
                    onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                    placeholder="Reason for leave..."
                    className="min-h-[110px] rounded-[14px] border border-[rgba(91,112,151,0.28)] bg-[rgba(8,13,31,0.62)] text-[#f9faff] placeholder:text-[#8a90a3] focus-visible:ring-0 focus-visible:ring-offset-0"
                  />
                </div>
              </div>

              <div className="relative flex items-center justify-end gap-3 border-t border-[rgba(91,112,151,0.18)] bg-[rgba(5,8,20,0.72)] px-[32px] py-5">
                <DialogClose asChild>
                  <button
                    type="button"
                    className="relative h-[46px] w-[150px] overflow-hidden rounded-[14px] border-0 bg-[rgba(14,22,42,0.8)] text-xs text-[#ff3e7a] shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] transition-opacity hover:opacity-80"
                  >
                    <div
                      className="absolute inset-0 rounded-[14px] z-0"
                      style={{
                        padding: '1px',
                        background: 'linear-gradient(-45deg, rgba(255,62,122,0.4) 0%, rgba(255,62,122,0.15) 25%, rgba(255,62,122,0.05) 50%, rgba(255,62,122,0.15) 75%, rgba(255,62,122,0.4) 100%)',
                        WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                        WebkitMaskComposite: 'xor',
                        mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                        maskComposite: 'exclude',
                        pointerEvents: 'none'
                      }}
                    />
                    <span className="relative z-10">Cancel</span>
                  </button>
                </DialogClose>
                <PurpleLiquidButton
                  onClick={handleSubmit}
                  disabled={submitMutation.isPending}
                  icon={Plus}
                  iconSize={18}
                  width={170}
                  height={46}
                  borderRadius={14}
                  className="text-xs disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submitMutation.isPending ? 'Submitting...' : 'Submit Request'}
                </PurpleLiquidButton>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      {/* Leave Balance Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {leaveBalance.map(b => (
          <Card key={b.leaveTypeId} className="relative overflow-hidden rounded-[14px] border border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.6)] shadow-[inset_0_0_10px_rgba(255,255,255,0.03)]">
            <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[rgba(47,140,255,0.45)] to-transparent" />
            <div className="absolute right-[-44px] top-[-44px] size-[120px] rounded-full bg-[rgba(47,140,255,0.12)] blur-[60px]" />
            <CardContent className="relative p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-medium text-[#f9faff]">{b.leaveTypeName}</h3>
                <Badge className="border border-[rgba(47,140,255,0.25)] bg-[rgba(47,140,255,0.18)] text-[#8fc4ff]">{b.remaining.toFixed(1)} left</Badge>
              </div>
              {/* Progress bar */}
              <div className="w-full h-2 bg-[rgba(38,52,83,0.45)] rounded-full mb-3 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#2f8cff] to-[#b24cff] transition-all"
                  style={{ width: `${b.total > 0 ? Math.min(100, (b.used / b.total) * 100) : 0}%` }}
                />
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs text-[#c3c8d9]">
                <div>
                  <p className="font-medium text-[#f9faff]">{b.total.toFixed(1)}</p>
                  <p>Total</p>
                </div>
                <div>
                  <p className="font-medium text-[#f9faff]">{b.used.toFixed(1)}</p>
                  <p>Used</p>
                </div>
                <div>
                  <p className="font-medium text-[#f9faff]">{b.carriedOver.toFixed(1)}</p>
                  <p>Carried</p>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
        {leaveBalance.length === 0 && (
          <Card className="col-span-full rounded-[14px] border border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.6)]">
            <CardContent className="p-8 text-center">
              <Calendar className="w-8 h-8 text-[#c3c8d9] mx-auto mb-2" />
              <p className="text-[#c3c8d9]">No leave balance data for {selectedYear}</p>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Leave Request History */}
      <Card className="overflow-hidden rounded-[14px] border border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.6)]">
        <CardHeader className="pb-4">
          <CardTitle className="text-[#f9faff] text-lg">Leave Request History</CardTitle>
        </CardHeader>
        <CardContent className="px-2 pb-6">
          {isLoading ? (
            <p className="text-[#c3c8d9] text-center py-8">Loading...</p>
          ) : leaveRequests.length > 0 ? (
            <div className="relative overflow-hidden rounded-[14px]">
              <div className="relative h-[56px] overflow-hidden rounded-t-[14px] bg-[#080d1f]">
                <div className="absolute inset-0 bg-[rgba(14,22,42,0.6)]" />
                <div className="absolute left-[-19px] top-[44px] h-[137px] w-[137px] rounded-[10px] bg-[rgba(178,76,255,0.35)] blur-[100px] filter" />
                <div className="absolute left-[60%] top-[-74px] h-[92px] w-[376px] rounded-[10px] bg-[rgba(47,140,255,0.35)] blur-[100px] filter" />
                <div className="relative flex h-full min-w-[880px] items-center gap-4 px-[20px]">
                  <p className="flex-[1.2] text-[13px] font-medium leading-[24px] text-[#c3c8d9]">Type</p>
                  <p className="flex-1 text-[13px] font-medium leading-[24px] text-[#c3c8d9]">From</p>
                  <p className="flex-1 text-[13px] font-medium leading-[24px] text-[#c3c8d9]">To</p>
                  <p className="flex-[0.7] text-center text-[13px] font-medium leading-[24px] text-[#c3c8d9]">Days</p>
                  <p className="flex-[0.9] text-center text-[13px] font-medium leading-[24px] text-[#c3c8d9]">Status</p>
                  <p className="flex-[1.8] text-[13px] font-medium leading-[24px] text-[#c3c8d9]">Notes</p>
                  <p className="flex-[0.8] text-right text-[13px] font-medium leading-[24px] text-[#c3c8d9]">Actions</p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <div className="min-w-[880px]">
                  {leaveRequests.map((leave, index) => (
                    <div
                      key={leave.id}
                      className={`relative flex min-h-[50px] items-center gap-4 px-[20px] ${index % 2 === 1 ? 'bg-[rgba(20,27,43,0.7)]' : 'bg-[rgba(38,52,83,0.7)]'}`}
                    >
                      <p className="flex-[1.2] truncate text-[14px] leading-[24px] text-[#f9faff]">
                        {getLeaveTypeName(leave.leaveTypeId)}
                      </p>
                      <p className="flex-1 truncate text-[13px] leading-[24px] text-[#c3c8d9]">
                        {new Date(leave.startDate).toLocaleDateString()}
                      </p>
                      <p className="flex-1 truncate text-[13px] leading-[24px] text-[#c3c8d9]">
                        {new Date(leave.endDate).toLocaleDateString()}
                      </p>
                      <div className="flex-[0.7] text-center">
                        <p className="text-[14px] leading-[20px] text-[#f9faff]">{leave.totalDays || '-'}</p>
                        {leave.halfDayType && leave.halfDayType !== 'none' && (
                          <span className="block text-[11px] text-[#c3c8d9]">({leave.halfDayType.replace('_', ' ')})</span>
                        )}
                      </div>
                      <div className="flex-[0.9] text-center">
                        <Badge className={`${getStatusColor(leave.status)} border text-xs capitalize`}>
                          {leave.status}
                        </Badge>
                      </div>
                      <div className="flex-[1.8] min-w-0">
                        {leave.rejectedReason ? (
                          <span className="flex items-center gap-1 truncate text-[13px] text-[#ff3e7a]">
                            <AlertCircle className="h-3 w-3 flex-shrink-0" /> {leave.rejectedReason}
                          </span>
                        ) : (
                          <p className="truncate text-[13px] text-[#c3c8d9]">{leave.notes || '-'}</p>
                        )}
                      </div>
                      <div className="flex-[0.8] text-right">
                        {leave.status === 'pending' && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => cancelMutation.mutate(leave.id)}
                            disabled={cancelMutation.isPending}
                            className="h-[30px] w-[30px] rounded-full p-0 text-[#ff3e7a] shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] hover:bg-[rgba(255,62,122,0.1)] hover:text-[#ff6b9c]"
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <p className="text-[#c3c8d9] text-sm py-8 text-center">No leave requests for {selectedYear}</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
