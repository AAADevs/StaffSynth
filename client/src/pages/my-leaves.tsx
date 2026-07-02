/**
 * Leaves Page (employee self-service)
 * 
 * Employee self-service page for leave management:
 * - Leave balance summary per type
 * - Submit new leave request
 * - View leave request history with status
 * - Cancel pending leave requests
 */

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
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
import { EssPageShell } from "@/components/ess/ess-page-shell";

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

const selectTriggerClass =
  "h-10 w-[108px] rounded-[10px] border border-[rgba(255,255,255,0.08)] bg-[#12162d] text-sm text-[#f9faff] shadow-none focus:ring-0 focus:ring-offset-0";
const selectContentClassName = "border-[rgba(38,52,83,0.5)] bg-[#0a0c1b] text-[#f9faff]";
const selectItemClassName = "text-[#f9faff] focus:bg-[rgba(47,140,255,0.12)]";

function LeaveBalanceCard({ balance }: { balance: LeaveBalanceSummary }) {
  const usedPercent =
    balance.total > 0 ? Math.min(100, (balance.used / balance.total) * 100) : 0;

  return (
    <div
      className="rounded-[12px] border border-[rgba(255,255,255,0.06)] bg-[#12162d] p-5"
      style={{ fontFamily: "'Aeonik', sans-serif" }}
    >
      <div className="mb-4 flex items-start justify-between gap-3">
        <h3 className="text-[15px] font-semibold leading-5 text-[#f9faff]">
          {balance.leaveTypeName}
        </h3>
        <span className="shrink-0 rounded-full bg-[rgba(47,140,255,0.16)] px-2.5 py-1 text-[11px] font-medium text-[#76b4ff]">
          {balance.remaining.toFixed(1)} left
        </span>
      </div>

      <div className="mb-4 h-1.5 w-full overflow-hidden rounded-full bg-[rgba(255,255,255,0.06)]">
        <div
          className="h-full rounded-full bg-gradient-to-r from-[#2f8cff] via-[#5b9dff] to-[#b24cff] transition-all duration-300"
          style={{ width: `${usedPercent}%` }}
        />
      </div>

      <div className="grid grid-cols-3 gap-3">
        {[
          { label: "Total", value: balance.total },
          { label: "Used", value: balance.used },
          { label: "Carried", value: balance.carriedOver },
        ].map((item) => (
          <div key={item.label}>
            <p className="text-[14px] font-medium leading-5 text-[#f9faff]">
              {item.value.toFixed(1)}
            </p>
            <p className="mt-0.5 text-[11px] leading-4 text-[#8a90a3]">{item.label}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function LeaveStatusPill({ status }: { status: string }) {
  const normalized = status.toLowerCase();
  const styles =
    normalized === "approved"
      ? "bg-[rgba(92,255,113,0.16)] text-[#c4ffd0] border-[rgba(92,255,113,0.28)]"
      : normalized === "pending"
        ? "bg-[rgba(250,204,21,0.14)] text-[#facc15] border-[rgba(250,204,21,0.28)]"
        : normalized === "rejected"
          ? "bg-[rgba(255,62,122,0.16)] text-[#ff7bd4] border-[rgba(255,62,122,0.28)]"
          : "bg-[rgba(107,114,128,0.16)] text-[#9ca3af] border-[rgba(107,114,128,0.28)]";

  return (
    <span
      className={`inline-flex h-6 items-center rounded-full border px-2.5 text-[11px] font-medium capitalize ${styles}`}
      style={{ fontFamily: "'Aeonik', sans-serif" }}
    >
      {status}
    </span>
  );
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

  const getLeaveTypeName = (id?: string) => {
    if (!id) return 'Unknown';
    return leaveTypes.find(lt => lt.id === id)?.name || `Type #${id}`;
  };

  const fieldClassName =
    "h-[50px] rounded-[10px] border border-[rgba(255,255,255,0.06)] bg-[#12162d] px-[15px] text-sm text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)] focus-visible:ring-0 focus-visible:ring-offset-0";

  return (
    <EssPageShell variant="flush" className="space-y-5">
      <div className="flex items-center justify-between gap-4">
        <Select value={String(selectedYear)} onValueChange={(v) => setSelectedYear(parseInt(v))}>
          <SelectTrigger className={selectTriggerClass} style={{ fontFamily: "'Aeonik', sans-serif" }}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent className={selectContentClassName}>
            {[0, -1, -2].map((offset) => {
              const y = new Date().getFullYear() + offset;
              return (
                <SelectItem key={y} value={String(y)} className={selectItemClassName}>
                  {y}
                </SelectItem>
              );
            })}
          </SelectContent>
        </Select>

        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogTrigger asChild>
            <PurpleLiquidButton icon={Plus} iconSize={16} height={40} borderRadius={12} width={140}>
              New Leave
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

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {leaveBalance.map((balance) => (
          <LeaveBalanceCard key={balance.leaveTypeId} balance={balance} />
        ))}
        {leaveBalance.length === 0 && (
          <div className="col-span-full rounded-[12px] border border-[rgba(255,255,255,0.06)] bg-[#12162d] px-6 py-12 text-center">
            <Calendar className="mx-auto mb-3 h-8 w-8 text-[#8a90a3]" />
            <p className="text-sm text-[#8a90a3]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              No leave balance for {selectedYear}
            </p>
          </div>
        )}
      </div>

      <div
        className="overflow-hidden rounded-[12px] border border-[rgba(255,255,255,0.06)] bg-[#12162d]"
        style={{ fontFamily: "'Aeonik', sans-serif" }}
      >
        <div className="border-b border-[rgba(255,255,255,0.06)] px-5 py-4">
          <h3 className="text-[15px] font-semibold leading-5 text-[#f9faff]">Leave Requests</h3>
          <p className="mt-0.5 text-[12px] leading-4 text-[#8a90a3]">
            Track submitted requests and their approval status
          </p>
        </div>

        {isLoading ? (
          <p className="px-5 py-10 text-center text-sm text-[#8a90a3]">Loading...</p>
        ) : leaveRequests.length > 0 ? (
          <div className="overflow-x-auto">
            <div className="min-w-[760px]">
              <div className="grid h-12 grid-cols-[1.2fr_1fr_1fr_0.6fr_0.8fr_1.4fr_0.5fr] items-center gap-3 border-b border-[rgba(255,255,255,0.06)] bg-[#0a0c1b] px-5">
                {["Type", "From", "To", "Days", "Status", "Notes", ""].map((label) => (
                  <p key={label || "actions"} className="text-[12px] font-medium text-[#8a90a3]">
                    {label}
                  </p>
                ))}
              </div>

              {leaveRequests.map((leave, index) => (
                <div
                  key={leave.id}
                  className={`grid min-h-[52px] grid-cols-[1.2fr_1fr_1fr_0.6fr_0.8fr_1.4fr_0.5fr] items-center gap-3 px-5 ${
                    index % 2 === 0 ? "bg-[rgba(18,22,45,0.55)]" : "bg-[rgba(10,12,27,0.55)]"
                  }`}
                >
                  <p className="truncate text-[13px] text-[#f9faff]">
                    {getLeaveTypeName(leave.leaveTypeId)}
                  </p>
                  <p className="truncate text-[13px] text-[#c3c8d9]">
                    {new Date(leave.startDate).toLocaleDateString()}
                  </p>
                  <p className="truncate text-[13px] text-[#c3c8d9]">
                    {new Date(leave.endDate).toLocaleDateString()}
                  </p>
                  <p className="text-[13px] text-[#f9faff]">
                    {leave.totalDays ?? "—"}
                    {leave.halfDayType && leave.halfDayType !== "none" && (
                      <span className="mt-0.5 block text-[10px] text-[#8a90a3]">
                        {leave.halfDayType.replace("_", " ")}
                      </span>
                    )}
                  </p>
                  <div>
                    <LeaveStatusPill status={leave.status} />
                  </div>
                  <div className="min-w-0">
                    {leave.rejectedReason ? (
                      <span className="flex items-center gap-1 truncate text-[12px] text-[#ff7bd4]">
                        <AlertCircle className="h-3 w-3 shrink-0" />
                        {leave.rejectedReason}
                      </span>
                    ) : (
                      <p className="truncate text-[12px] text-[#8a90a3]">{leave.notes || "—"}</p>
                    )}
                  </div>
                  <div className="text-right">
                    {leave.status === "pending" && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => cancelMutation.mutate(Number(leave.id))}
                        disabled={cancelMutation.isPending}
                        className="h-8 w-8 rounded-full p-0 text-[#ff7bd4] hover:bg-[rgba(255,62,122,0.12)] hover:text-[#ff9ecf]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <p className="px-5 py-10 text-center text-sm text-[#8a90a3]">
            No leave requests for {selectedYear}
          </p>
        )}
      </div>
    </EssPageShell>
  );
}
