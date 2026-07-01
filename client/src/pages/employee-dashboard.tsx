/**
 * Employee Dashboard Page
 * 
 * Landing page for employees showing:
 * - Welcome message
 * - Quick leave balance summary
 * - Recent attendance summary
 * - Pending leave requests status
 */

import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Calendar, Clock, FileText, DollarSign, ArrowRight } from "lucide-react";
import { useLocation } from "wouter";
import { asApiArray } from "@/lib/api-normalize";

interface LeaveBalanceSummary {
  leaveTypeId: number;
  leaveTypeName: string;
  total: number;
  used: number;
  remaining: number;
}

interface AttendanceDay {
  workDate: string;
  status: string;
  firstIn?: string;
  lastOut?: string;
  workHours?: number;
}

interface LeaveRequest {
  id: number;
  startDate: string;
  endDate: string;
  status: string;
  totalDays?: number;
  notes?: string;
}

export default function EmployeeDashboard() {
  const [, setLocation] = useLocation();

  const { data: profile } = useQuery<any>({
    queryKey: ["/api/employee/profile"],
  });

  const { data: leaveBalance = [] } = useQuery<LeaveBalanceSummary[]>({
    queryKey: ["/api/my/leave-balance"],
    queryFn: async () => {
      const res = await fetch("/api/my/leave-balance", { credentials: "include" });
      if (!res.ok) return [];
      return asApiArray<LeaveBalanceSummary>(await res.json());
    },
  });

  const { data: attendance = [] } = useQuery<AttendanceDay[]>({
    queryKey: ["/api/my/attendance"],
    queryFn: async () => {
      const res = await fetch("/api/my/attendance", { credentials: "include" });
      if (!res.ok) return [];
      return asApiArray<AttendanceDay>(await res.json());
    },
  });

  const { data: leaveRequests = [] } = useQuery<LeaveRequest[]>({
    queryKey: ["/api/my/leave-requests"],
    queryFn: async () => {
      const res = await fetch("/api/my/leave-requests", { credentials: "include" });
      if (!res.ok) return [];
      return asApiArray<LeaveRequest>(await res.json());
    },
  });

  const pendingLeaves = leaveRequests.filter(l => l.status === 'pending');
  const recentAttendance = attendance.slice(0, 7);

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'present': return 'bg-green-500/20 text-green-400 border-green-500/30';
      case 'absent': return 'bg-red-500/20 text-red-400 border-red-500/30';
      case 'paid_leave': return 'bg-blue-500/20 text-blue-400 border-blue-500/30';
      case 'half_day': return 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30';
      case 'holiday': return 'bg-purple-500/20 text-purple-400 border-purple-500/30';
      default: return 'bg-gray-500/20 text-gray-400 border-gray-500/30';
    }
  };

  const getLeaveStatusColor = (status: string) => {
    switch (status) {
      case 'approved': return 'bg-green-500/20 text-green-400';
      case 'pending': return 'bg-yellow-500/20 text-yellow-400';
      case 'rejected': return 'bg-red-500/20 text-red-400';
      default: return 'bg-gray-500/20 text-gray-400';
    }
  };

  return (
    <div className="w-full max-w-none space-y-6">
      {/* Welcome Section */}
      <div className="bg-gradient-to-r from-[rgba(47,140,255,0.1)] to-[rgba(178,76,255,0.1)] rounded-xl p-6 border border-[rgba(38,52,83,0.3)]">
        <h2 className="text-2xl font-semibold text-[#f9faff]">
          Welcome back, {profile?.firstName || 'Employee'}!
        </h2>
        <p className="text-[#c3c8d9] mt-1">Here's your work overview at a glance.</p>
      </div>

      {/* Quick Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Leave Balance Card */}
        <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)] hover:border-[rgba(47,140,255,0.3)] transition-colors cursor-pointer" onClick={() => setLocation('/my-leaves')}>
          <CardContent className="p-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-blue-500/20 flex items-center justify-center">
                <Calendar className="w-5 h-5 text-blue-400" />
              </div>
              <div>
                <p className="text-sm text-[#c3c8d9]">Leave Balance</p>
                <p className="text-xl font-semibold text-[#f9faff]">
                  {leaveBalance.reduce((sum, b) => sum + b.remaining, 0).toFixed(1)} days
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Pending Requests */}
        <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)] hover:border-[rgba(47,140,255,0.3)] transition-colors cursor-pointer" onClick={() => setLocation('/my-leaves')}>
          <CardContent className="p-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-yellow-500/20 flex items-center justify-center">
                <Clock className="w-5 h-5 text-yellow-400" />
              </div>
              <div>
                <p className="text-sm text-[#c3c8d9]">Pending Requests</p>
                <p className="text-xl font-semibold text-[#f9faff]">{pendingLeaves.length}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* This Month Attendance */}
        <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)] hover:border-[rgba(47,140,255,0.3)] transition-colors cursor-pointer" onClick={() => setLocation('/my-attendance')}>
          <CardContent className="p-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-green-500/20 flex items-center justify-center">
                <FileText className="w-5 h-5 text-green-400" />
              </div>
              <div>
                <p className="text-sm text-[#c3c8d9]">Present Days</p>
                <p className="text-xl font-semibold text-[#f9faff]">
                  {attendance.filter(a => a.status === 'present' || a.status === 'half_day').length}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Payroll */}
        <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)] hover:border-[rgba(47,140,255,0.3)] transition-colors cursor-pointer" onClick={() => setLocation('/my-payroll')}>
          <CardContent className="p-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-purple-500/20 flex items-center justify-center">
                <DollarSign className="w-5 h-5 text-purple-400" />
              </div>
              <div>
                <p className="text-sm text-[#c3c8d9]">Salary History</p>
                <p className="text-xl font-semibold text-[#f9faff]">View</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Leave Balance Breakdown + Pending Requests */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Leave Balance Breakdown */}
        <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)]">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-[#f9faff] text-lg">Leave Balance</CardTitle>
            <Button variant="ghost" size="sm" className="text-[#2f8cff]" onClick={() => setLocation('/my-leaves')}>
              View All <ArrowRight className="w-4 h-4 ml-1" />
            </Button>
          </CardHeader>
          <CardContent>
            {leaveBalance.length > 0 ? (
              <div className="space-y-3">
                {leaveBalance.map(b => (
                  <div key={b.leaveTypeId} className="flex items-center justify-between p-3 rounded-lg bg-[rgba(38,52,83,0.2)]">
                    <div>
                      <p className="text-sm font-medium text-[#f9faff]">{b.leaveTypeName}</p>
                      <p className="text-xs text-[#c3c8d9]">{b.used} used of {b.total}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-lg font-semibold text-[#2f8cff]">{b.remaining.toFixed(1)}</p>
                      <p className="text-xs text-[#c3c8d9]">remaining</p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[#c3c8d9] text-sm py-4 text-center">No leave balance data available</p>
            )}
          </CardContent>
        </Card>

        {/* Pending Leave Requests */}
        <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)]">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-[#f9faff] text-lg">Leave Requests</CardTitle>
            <Button variant="ghost" size="sm" className="text-[#2f8cff]" onClick={() => setLocation('/my-leaves')}>
              New Request <ArrowRight className="w-4 h-4 ml-1" />
            </Button>
          </CardHeader>
          <CardContent>
            {leaveRequests.length > 0 ? (
              <div className="space-y-3">
                {leaveRequests.slice(0, 5).map(leave => (
                  <div key={leave.id} className="flex items-center justify-between p-3 rounded-lg bg-[rgba(38,52,83,0.2)]">
                    <div>
                      <p className="text-sm text-[#f9faff]">
                        {new Date(leave.startDate).toLocaleDateString()} - {new Date(leave.endDate).toLocaleDateString()}
                      </p>
                      <p className="text-xs text-[#c3c8d9]">{leave.totalDays || '-'} days</p>
                    </div>
                    <Badge className={getLeaveStatusColor(leave.status)}>
                      {leave.status}
                    </Badge>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[#c3c8d9] text-sm py-4 text-center">No leave requests yet</p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Recent Attendance */}
      <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)]">
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-[#f9faff] text-lg">Recent Attendance</CardTitle>
          <Button variant="ghost" size="sm" className="text-[#2f8cff]" onClick={() => setLocation('/my-attendance')}>
            View All <ArrowRight className="w-4 h-4 ml-1" />
          </Button>
        </CardHeader>
        <CardContent>
          {recentAttendance.length > 0 ? (
            <div className="space-y-2">
              {recentAttendance.map((day, i) => (
                <div key={i} className="flex items-center justify-between p-3 rounded-lg bg-[rgba(38,52,83,0.2)]">
                  <div className="flex items-center gap-3">
                    <Badge className={getStatusColor(day.status)}>
                      {day.status.replace('_', ' ')}
                    </Badge>
                    <p className="text-sm text-[#f9faff]">
                      {new Date(day.workDate).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm text-[#c3c8d9]">
                      {day.workHours ? `${day.workHours.toFixed(1)}h` : '-'}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[#c3c8d9] text-sm py-4 text-center">No attendance records this month</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
