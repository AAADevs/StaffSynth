/**
 * My Attendance Page
 * 
 * Employee self-service page showing:
 * - Monthly attendance calendar view
 * - Attendance details (clock in/out times, work hours)
 * - Monthly summary statistics
 */

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ChevronLeft, ChevronRight, Clock } from "lucide-react";

interface AttendanceDay {
  workDate: string;
  status: string;
  firstIn?: string;
  lastOut?: string;
  workHours?: number;
  overtimeHours?: number;
  breakMinutes?: number;
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

export default function MyAttendance() {
  const now = new Date();
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());

  const { data: attendance = [], isLoading } = useQuery<AttendanceDay[]>({
    queryKey: ["/api/my/attendance", { month, year }],
    queryFn: async () => {
      const res = await fetch(`/api/my/attendance?month=${month}&year=${year}`);
      if (!res.ok) throw new Error("Failed to fetch attendance");
      return res.json();
    },
  });

  const goToPreviousMonth = () => {
    if (month === 1) {
      setMonth(12);
      setYear(year - 1);
    } else {
      setMonth(month - 1);
    }
  };

  const goToNextMonth = () => {
    if (month === 12) {
      setMonth(1);
      setYear(year + 1);
    } else {
      setMonth(month + 1);
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'present': return 'bg-green-500/20 text-green-400 border-green-500/30';
      case 'absent': return 'bg-red-500/20 text-red-400 border-red-500/30';
      case 'paid_leave': return 'bg-blue-500/20 text-blue-400 border-blue-500/30';
      case 'half_day': return 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30';
      case 'holiday': return 'bg-purple-500/20 text-purple-400 border-purple-500/30';
      case 'weekend': return 'bg-gray-500/20 text-gray-400 border-gray-500/30';
      default: return 'bg-gray-500/20 text-gray-400 border-gray-500/30';
    }
  };

  // Summary stats
  const presentDays = attendance.filter(a => a.status === 'present').length;
  const absentDays = attendance.filter(a => a.status === 'absent').length;
  const leaveDays = attendance.filter(a => a.status === 'paid_leave').length;
  const halfDays = attendance.filter(a => a.status === 'half_day').length;
  const totalWorkHours = attendance.reduce((sum, a) => sum + (a.workHours || 0), 0);
  const totalOvertimeHours = attendance.reduce((sum, a) => sum + (a.overtimeHours || 0), 0);

  return (
    <div className="space-y-6">
      {/* Month Navigation */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={goToPreviousMonth} className="text-[#c3c8d9]">
            <ChevronLeft className="w-5 h-5" />
          </Button>
          <h2 className="text-xl font-semibold text-[#f9faff] min-w-[200px] text-center">
            {MONTHS[month - 1]} {year}
          </h2>
          <Button variant="ghost" size="icon" onClick={goToNextMonth} className="text-[#c3c8d9]">
            <ChevronRight className="w-5 h-5" />
          </Button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)]">
          <CardContent className="p-4 text-center">
            <p className="text-2xl font-bold text-green-400">{presentDays}</p>
            <p className="text-xs text-[#c3c8d9]">Present</p>
          </CardContent>
        </Card>
        <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)]">
          <CardContent className="p-4 text-center">
            <p className="text-2xl font-bold text-red-400">{absentDays}</p>
            <p className="text-xs text-[#c3c8d9]">Absent</p>
          </CardContent>
        </Card>
        <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)]">
          <CardContent className="p-4 text-center">
            <p className="text-2xl font-bold text-blue-400">{leaveDays}</p>
            <p className="text-xs text-[#c3c8d9]">Leave</p>
          </CardContent>
        </Card>
        <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)]">
          <CardContent className="p-4 text-center">
            <p className="text-2xl font-bold text-yellow-400">{halfDays}</p>
            <p className="text-xs text-[#c3c8d9]">Half Day</p>
          </CardContent>
        </Card>
        <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)]">
          <CardContent className="p-4 text-center">
            <p className="text-2xl font-bold text-[#f9faff]">{totalWorkHours.toFixed(1)}</p>
            <p className="text-xs text-[#c3c8d9]">Work Hours</p>
          </CardContent>
        </Card>
        <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)]">
          <CardContent className="p-4 text-center">
            <p className="text-2xl font-bold text-purple-400">{totalOvertimeHours.toFixed(1)}</p>
            <p className="text-xs text-[#c3c8d9]">Overtime</p>
          </CardContent>
        </Card>
      </div>

      {/* Attendance Records Table */}
      <Card className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.3)]">
        <CardHeader>
          <CardTitle className="text-[#f9faff] text-lg">Daily Records</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="text-center py-8">
              <Clock className="w-8 h-8 text-[#c3c8d9] animate-spin mx-auto mb-2" />
              <p className="text-[#c3c8d9]">Loading attendance...</p>
            </div>
          ) : attendance.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-[rgba(38,52,83,0.3)]">
                    <th className="text-left py-3 px-4 text-xs font-medium text-[#c3c8d9] uppercase">Date</th>
                    <th className="text-left py-3 px-4 text-xs font-medium text-[#c3c8d9] uppercase">Status</th>
                    <th className="text-left py-3 px-4 text-xs font-medium text-[#c3c8d9] uppercase">Clock In</th>
                    <th className="text-left py-3 px-4 text-xs font-medium text-[#c3c8d9] uppercase">Clock Out</th>
                    <th className="text-right py-3 px-4 text-xs font-medium text-[#c3c8d9] uppercase">Hours</th>
                    <th className="text-right py-3 px-4 text-xs font-medium text-[#c3c8d9] uppercase">Overtime</th>
                  </tr>
                </thead>
                <tbody>
                  {attendance.map((day, i) => (
                    <tr key={i} className="border-b border-[rgba(38,52,83,0.15)] hover:bg-[rgba(38,52,83,0.1)]">
                      <td className="py-3 px-4 text-sm text-[#f9faff]">
                        {new Date(day.workDate).toLocaleDateString('en-US', {
                          weekday: 'short', month: 'short', day: 'numeric'
                        })}
                      </td>
                      <td className="py-3 px-4">
                        <Badge className={getStatusColor(day.status)}>
                          {day.status.replace('_', ' ')}
                        </Badge>
                      </td>
                      <td className="py-3 px-4 text-sm text-[#c3c8d9]">
                        {day.firstIn ? new Date(day.firstIn).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }) : '-'}
                      </td>
                      <td className="py-3 px-4 text-sm text-[#c3c8d9]">
                        {day.lastOut ? new Date(day.lastOut).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }) : '-'}
                      </td>
                      <td className="py-3 px-4 text-sm text-right text-[#f9faff]">
                        {day.workHours ? `${day.workHours.toFixed(1)}h` : '-'}
                      </td>
                      <td className="py-3 px-4 text-sm text-right text-purple-400">
                        {day.overtimeHours ? `${day.overtimeHours.toFixed(1)}h` : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-[#c3c8d9] text-sm py-8 text-center">No attendance records for this month</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
