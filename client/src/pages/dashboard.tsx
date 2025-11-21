import { useQuery } from "@tanstack/react-query";
import { Users, Clock, CheckCircle, XCircle, ArrowUpRight, ArrowDownRight } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { format } from "date-fns";
import type { Employee, AttendanceWithEmployee } from "@shared/schema";
import { SubscriptionStatus } from "@/components/subscription-status";

// Define the proper type for stats
interface StatsData {
  totalEmployees: number;
  presentToday: number;
  absentToday: number;
  activeSessions: number;
  comparison?: {
    period: string;
    label: string;
    presentToday: number;
    absentToday: number;
    totalEmployees: number;
    activeSessions: number;
  };
}

export default function Dashboard() {
  const { data: stats, isLoading: statsLoading } = useQuery<StatsData>({
    queryKey: ["/api/stats"],
    refetchInterval: 30000,
  });

  const { data: recentAttendance, isLoading: attendanceLoading } = useQuery<AttendanceWithEmployee[]>({
    queryKey: ["/api/attendance/recent"],
    refetchInterval: 10000,
  });

  const { data: employees, isLoading: employeesLoading } = useQuery<Employee[]>({
    queryKey: ["/api/employees"],
  });

  // Calculate trends based on comparison data
  const calculateTrend = (current: number, previous: number, label: string) => {
    if (previous === 0) {
      return current > 0 ? { value: "100%", up: true } : { value: "0%", up: false };
    }
    const change = ((current - previous) / previous) * 100;
    const absChange = Math.abs(change);
    return {
      value: `${change >= 0 ? "+" : ""}${change.toFixed(0)}%`,
      up: change >= 0,
    };
  };

  const statsCards = [
    {
      title: "Total Employees",
      value: stats?.totalEmployees ?? 0,
      icon: Users,
      trend: stats?.comparison 
        ? calculateTrend(stats.totalEmployees, stats.comparison.totalEmployees, stats.comparison.label)
        : { value: "0%", up: true },
      testId: "stat-employees",
    },
    {
      title: "Present Today",
      value: stats?.presentToday ?? 0,
      icon: CheckCircle,
      trend: stats?.comparison
        ? calculateTrend(stats.presentToday, stats.comparison.presentToday, stats.comparison.label)
        : { value: "0%", up: true },
      color: "text-green-600",
      testId: "stat-present",
    },
    {
      title: "Absent Today",
      value: stats?.absentToday ?? 0,
      icon: XCircle,
      trend: stats?.comparison
        ? calculateTrend(stats.absentToday, stats.comparison.absentToday, stats.comparison.label)
        : { value: "0%", up: false },
      color: "text-red-600",
      testId: "stat-absent",
    },
    {
      title: "Active Sessions",
      value: stats?.activeSessions ?? 0,
      icon: Clock,
      trend: { value: "Live", up: true },
      color: "text-blue-600",
      testId: "stat-active",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-foreground tracking-tight" data-testid="heading-dashboard">
            Dashboard
          </h1>
          <p className="text-sm text-muted-foreground mt-2">
            Real-time overview of your attendance system
          </p>
        </div>
        <Badge variant="outline" className="px-3 py-1.5">
          <div className="w-2 h-2 bg-green-500 rounded-full mr-2 animate-pulse" />
          Live Data
        </Badge>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        {statsCards.map((stat) => (
          <Card key={stat.title} className="hover-elevate overflow-hidden border-0 shadow-lg" data-testid={stat.testId}>
            <div className="absolute inset-0 bg-gradient-to-br from-primary/5 to-transparent" />
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2 relative">
              <CardTitle className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
                {stat.title}
              </CardTitle>
              <div className={`p-2.5 rounded-xl bg-gradient-to-br ${
                stat.color?.includes("green") ? "from-green-500 to-green-600" :
                stat.color?.includes("red") ? "from-red-500 to-red-600" :
                stat.color?.includes("blue") ? "from-blue-500 to-blue-600" :
                "from-primary to-primary/80"
              } shadow-lg`}>
                <stat.icon className="h-5 w-5 text-white" />
              </div>
            </CardHeader>
            <CardContent className="relative">
              {statsLoading ? (
                <Skeleton className="h-10 w-24" />
              ) : (
                <>
                  <div className="text-4xl font-bold text-foreground tracking-tight">{stat.value}</div>
                  <div className="flex items-center gap-1.5 mt-3">
                    {stat.trend.up ? (
                      <ArrowUpRight className="h-4 w-4 text-green-600" />
                    ) : (
                      <ArrowDownRight className="h-4 w-4 text-red-600" />
                    )}
                    <span className={`text-sm font-semibold ${stat.trend.up ? "text-green-600" : "text-red-600"}`}>
                      {stat.trend.value}
                    </span>
                    {stats?.comparison && stat.trend.value !== "Live" && (
                      <span className="text-xs text-muted-foreground">from {stats.comparison.label}</span>
                    )}
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Subscription Status */}
      <SubscriptionStatus />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="shadow-md">
          <CardHeader className="border-b">
            <CardTitle className="text-xl font-bold flex items-center gap-2">
              <Clock className="w-5 h-5 text-primary" />
              Recent Clock-Ins
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-6">
            {attendanceLoading ? (
              <div className="space-y-3">
                {[...Array(5)].map((_, i) => (
                  <div key={i} className="flex items-center gap-3">
                    <Skeleton className="h-10 w-10 rounded-full" />
                    <div className="flex-1">
                      <Skeleton className="h-4 w-32 mb-2" />
                      <Skeleton className="h-3 w-24" />
                    </div>
                  </div>
                ))}
              </div>
            ) : recentAttendance && recentAttendance.length > 0 ? (
              <div className="space-y-4" data-testid="list-recent-attendance">
                {recentAttendance.slice(0, 5).map((record) => (
                  <div key={record.id} className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                        <Users className="w-5 h-5 text-primary" />
                      </div>
                      <div>
                        <p className="text-sm font-medium text-foreground">
                          {record.employee?.firstName} {record.employee?.lastName}
                        </p>
                        <p className="text-xs text-muted-foreground font-mono">
                          {record.clockIn ? format(new Date(record.clockIn), "hh:mm a") : "N/A"}
                        </p>
                      </div>
                    </div>
                    <Badge
                      variant={record.biometricStatus === "success" ? "default" : "secondary"}
                      className="text-xs"
                    >
                      {record.biometricStatus}
                    </Badge>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-8">
                <Clock className="h-12 w-12 text-muted-foreground mx-auto mb-3" />
                <p className="text-sm text-muted-foreground">No attendance records yet</p>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="shadow-md">
          <CardHeader className="border-b">
            <CardTitle className="text-xl font-bold flex items-center gap-2">
              <Users className="w-5 h-5 text-primary" />
              Employee Overview
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-6">
            {employeesLoading ? (
              <div className="space-y-3">
                {[...Array(5)].map((_, i) => (
                  <Skeleton key={i} className="h-12 w-full" />
                ))}
              </div>
            ) : employees && employees.length > 0 ? (
              <div className="space-y-3" data-testid="list-employee-overview">
                {employees.slice(0, 5).map((employee) => (
                  <div
                    key={employee.id}
                    className="flex items-center justify-between p-3 rounded-lg hover-elevate border border-border"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                        <span className="text-sm font-semibold text-primary">
                          {employee.firstName[0]}
                          {employee.lastName[0]}
                        </span>
                      </div>
                      <div>
                        <p className="text-sm font-medium text-foreground">
                          {employee.firstName} {employee.lastName}
                        </p>
                        <p className="text-xs text-muted-foreground">{employee.position || "N/A"}</p>
                      </div>
                    </div>
                    <Badge
                      variant={
                        employee.status === "active"
                          ? "default"
                          : employee.status === "on_leave"
                          ? "secondary"
                          : "outline"
                      }
                      className="text-xs"
                    >
                      {employee.status}
                    </Badge>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-8">
                <Users className="h-12 w-12 text-muted-foreground mx-auto mb-3" />
                <p className="text-sm text-muted-foreground">No employees yet</p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}