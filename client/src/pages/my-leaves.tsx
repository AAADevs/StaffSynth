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
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter, DialogClose } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { Plus, X, Calendar, Trash2, AlertCircle } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";

interface LeaveType {
  id: number;
  name: string;
  maxDaysPerYear: number;
  isPaid: boolean;
  requiresApproval: boolean;
}

interface LeaveBalanceSummary {
  leaveTypeId: number;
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
  id: number;
  startDate: string;
  endDate: string;
  status: string;
  leaveTypeId?: number;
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
      leaveTypeId: parseInt(formData.leaveTypeId),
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

  const getLeaveTypeName = (id?: number) => {
    if (!id) return 'Unknown';
    return leaveTypes.find(lt => lt.id === id)?.name || `Type #${id}`;
  };

  return (
    <div className="space-y-6">
      {/* Header with Actions */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Select value={String(selectedYear)} onValueChange={(v) => setSelectedYear(parseInt(v))}>
            <SelectTrigger className="w-[120px] bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)] text-[#f9faff]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[0, -1, -2].map(offset => {
                const y = new Date().getFullYear() + offset;
                return <SelectItem key={y} value={String(y)}>{y}</SelectItem>;
              })}
            </SelectContent>
          </Select>
        </div>

        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogTrigger asChild>
            <Button className="bg-[#2f8cff] hover:bg-[#2f8cff]/80 text-white">
              <Plus className="w-4 h-4 mr-2" /> New Leave Request
            </Button>
          </DialogTrigger>
          <DialogContent className="bg-[#0d1329] border-[rgba(38,52,83,0.3)] text-[#f9faff]">
            <DialogHeader>
              <DialogTitle>Submit Leave Request</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div>
                <Label className="text-[#c3c8d9]">Leave Type *</Label>
                <Select value={formData.leaveTypeId} onValueChange={(v) => setFormData({ ...formData, leaveTypeId: v })}>
                  <SelectTrigger className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)] text-[#f9faff]">
                    <SelectValue placeholder="Select leave type" />
                  </SelectTrigger>
                  <SelectContent>
                    {leaveTypes.map(lt => (
                      <SelectItem key={lt.id} value={String(lt.id)}>
                        {lt.name} {lt.isPaid ? '(Paid)' : '(Unpaid)'}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label className="text-[#c3c8d9]">Start Date *</Label>
                  <Input
                    type="date"
                    value={formData.startDate}
                    onChange={(e) => setFormData({ ...formData, startDate: e.target.value })}
                    className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)] text-[#f9faff]"
                  />
                </div>
                <div>
                  <Label className="text-[#c3c8d9]">End Date *</Label>
                  <Input
                    type="date"
                    value={formData.endDate}
                    onChange={(e) => setFormData({ ...formData, endDate: e.target.value })}
                    className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)] text-[#f9faff]"
                  />
                </div>
              </div>
              <div>
                <Label className="text-[#c3c8d9]">Half Day (optional)</Label>
                <Select value={formData.halfDayType} onValueChange={(v) => setFormData({ ...formData, halfDayType: v })}>
                  <SelectTrigger className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)] text-[#f9faff]">
                    <SelectValue placeholder="Full day" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Full Day</SelectItem>
                    <SelectItem value="first_half">First Half</SelectItem>
                    <SelectItem value="second_half">Second Half</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-[#c3c8d9]">Notes (optional)</Label>
                <Textarea
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  placeholder="Reason for leave..."
                  className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)] text-[#f9faff]"
                />
              </div>
            </div>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="ghost" className="text-[#c3c8d9]">Cancel</Button>
              </DialogClose>
              <Button
                onClick={handleSubmit}
                disabled={submitMutation.isPending}
                className="bg-[#2f8cff] hover:bg-[#2f8cff]/80 text-white"
              >
                {submitMutation.isPending ? 'Submitting...' : 'Submit Request'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {/* Leave Balance Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {leaveBalance.map(b => (
          <Card key={b.leaveTypeId} className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)]">
            <CardContent className="p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-medium text-[#f9faff]">{b.leaveTypeName}</h3>
                <Badge className="bg-[#2f8cff]/20 text-[#2f8cff]">{b.remaining.toFixed(1)} left</Badge>
              </div>
              {/* Progress bar */}
              <div className="w-full h-2 bg-[rgba(38,52,83,0.3)] rounded-full mb-3">
                <div
                  className="h-full bg-[#2f8cff] rounded-full transition-all"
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
          <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)] col-span-full">
            <CardContent className="p-8 text-center">
              <Calendar className="w-8 h-8 text-[#c3c8d9] mx-auto mb-2" />
              <p className="text-[#c3c8d9]">No leave balance data for {selectedYear}</p>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Leave Request History */}
      <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)]">
        <CardHeader>
          <CardTitle className="text-[#f9faff] text-lg">Leave Request History</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <p className="text-[#c3c8d9] text-center py-8">Loading...</p>
          ) : leaveRequests.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-[rgba(38,52,83,0.3)]">
                    <th className="text-left py-3 px-4 text-xs font-medium text-[#c3c8d9] uppercase">Type</th>
                    <th className="text-left py-3 px-4 text-xs font-medium text-[#c3c8d9] uppercase">From</th>
                    <th className="text-left py-3 px-4 text-xs font-medium text-[#c3c8d9] uppercase">To</th>
                    <th className="text-center py-3 px-4 text-xs font-medium text-[#c3c8d9] uppercase">Days</th>
                    <th className="text-center py-3 px-4 text-xs font-medium text-[#c3c8d9] uppercase">Status</th>
                    <th className="text-left py-3 px-4 text-xs font-medium text-[#c3c8d9] uppercase">Notes</th>
                    <th className="text-center py-3 px-4 text-xs font-medium text-[#c3c8d9] uppercase">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {leaveRequests.map(leave => (
                    <tr key={leave.id} className="border-b border-[rgba(38,52,83,0.15)] hover:bg-[rgba(38,52,83,0.1)]">
                      <td className="py-3 px-4 text-sm text-[#f9faff]">
                        {getLeaveTypeName(leave.leaveTypeId)}
                      </td>
                      <td className="py-3 px-4 text-sm text-[#c3c8d9]">
                        {new Date(leave.startDate).toLocaleDateString()}
                      </td>
                      <td className="py-3 px-4 text-sm text-[#c3c8d9]">
                        {new Date(leave.endDate).toLocaleDateString()}
                      </td>
                      <td className="py-3 px-4 text-sm text-center text-[#f9faff]">
                        {leave.totalDays || '-'}
                        {leave.halfDayType && leave.halfDayType !== 'none' && (
                          <span className="text-xs text-[#c3c8d9] block">({leave.halfDayType.replace('_', ' ')})</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <Badge className={getStatusColor(leave.status)}>
                          {leave.status}
                        </Badge>
                      </td>
                      <td className="py-3 px-4 text-sm text-[#c3c8d9] max-w-[200px] truncate">
                        {leave.rejectedReason && (
                          <span className="text-red-400 flex items-center gap-1">
                            <AlertCircle className="w-3 h-3" /> {leave.rejectedReason}
                          </span>
                        )}
                        {!leave.rejectedReason && (leave.notes || '-')}
                      </td>
                      <td className="py-3 px-4 text-center">
                        {leave.status === 'pending' && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => cancelMutation.mutate(leave.id)}
                            disabled={cancelMutation.isPending}
                            className="text-red-400 hover:text-red-300 hover:bg-red-500/10"
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-[#c3c8d9] text-sm py-8 text-center">No leave requests for {selectedYear}</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
