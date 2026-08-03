import { Switch, Route, useLocation, useRoute } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { NewSidebar } from "@/components/new-sidebar";
import { ThemeProvider } from "@/components/theme-provider";
import { useAuth } from "@/hooks/useAuth";
import { useQuery } from "@tanstack/react-query";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import NotificationBell from "@/components/notification-bell";
import { apiRequest } from "@/lib/queryClient";
import { useCallback, useEffect, useState } from "react";
import { startAttendanceEventSource, stopAttendanceEventSource } from "@/lib/attendance-events";
import { invalidateAttendanceQueries } from "@/lib/attendance-sync";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { AccessDenied } from "@/components/access-denied";
import { usePermissions } from "@/hooks/usePermissions";
import { HR_APP_PERMISSIONS, ROUTE_PERMISSIONS, type AppRouteKey } from "@/lib/rbac-routes";
import { isEmployeePortalRoute } from "@/lib/employee-portal-routes";
import { useIsBelowLg } from "@/hooks/use-mobile";
import { EssPortalBackground } from "@/components/ess/ess-page-shell";
import type { PermissionInput } from "@/lib/rbac";
import type { ComponentType } from "react";

import Landing from "@/pages/landing";
import HrManagementDashboard from "@/pages/dashboard";
import Employees from "@/pages/employees";
import DisabledEmployees from "@/pages/disabled-employees";
import Departments from "@/pages/departments";
import DepartmentEmployees from "@/pages/department-employees";
import Attendance from "@/pages/attendance";
import BulkCalendar from "@/pages/bulk-calendar";
import Shifts from "@/pages/shifts";
import Reports from "@/pages/reports";
import Settings from "@/pages/settings";
import Users from "@/pages/users";
import Payroll from "@/pages/new-payroll";
import PayrollPeriodEntries from "@/pages/payroll-period-entries";
import LoansAdvances from "@/pages/loans-advances";
import AcceptInvitation from "@/pages/accept-invitation";
import Onboarding from "@/pages/onboarding";
import TrialSetup from "@/pages/trial-setup";
import NotFound from "@/pages/not-found";
import EmployeeDashboard from "@/pages/employee-dashboard";
import MyProfile from "@/pages/my-profile";
import MyAttendance from "@/pages/my-attendance";
import MyLeaves from "@/pages/my-leaves";
import MyPayroll from "@/pages/my-payroll";
import Notifications from "@/pages/notifications";
import HolidayCalendar from "@/pages/holiday-calendar";
import Announcements from "@/pages/announcements";
import CompanyDirectory from "@/pages/company-directory";
import MyTasks from "@/pages/my-tasks";
import LeaveManagement from "@/pages/leave-management";
import MyTeam from "@/pages/my-team";
import OrgChart from "@/pages/org-chart";

function PageLoading() {
  return (
    <div className="min-h-[240px] flex items-center justify-center text-[#c3c8d9]">
      Loading permissions...
    </div>
  );
}

function ProtectedRoute({
  component: Component,
  anyOf,
}: {
  component: ComponentType;
  anyOf?: PermissionInput[];
}) {
  const { isLoading, hasAnyPermission } = usePermissions();

  if (!anyOf?.length) return <Component />;
  if (isLoading) return <PageLoading />;
  if (!hasAnyPermission(anyOf)) return <AccessDenied />;

  return <Component />;
}

function Router() {
  const { isAuthenticated, isLoading, user } = useAuth();
  const [location, setLocation] = useLocation();
  const { isLoading: permissionsLoading, hasPermission, hasAnyPermission, canViewHrDashboard } = usePermissions();
  const hasHrAccess = hasAnyPermission(HR_APP_PERMISSIONS);
  const canViewAllAttendance = hasPermission("attendance", "view");
  const canViewAllPayroll = hasPermission("payroll", "view");
  const canManageLeaves = hasAnyPermission(["leaves:view", "leaves:edit", "leaves:manage"]);
  const hasLinkedEmployee = Boolean(user?.employeeId);

  const { data: subscriptionStatus } = useQuery<{ needsCardSetup?: boolean } | null>({
    queryKey: ["/api/subscription/status"],
    enabled: isAuthenticated,
    retry: false,
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/subscription/status");
      if (res.status === 404) return null;
      if (!res.ok) return null;
      return res.json();
    },
  });

  useEffect(() => {
    if (!isAuthenticated) return;
    // Keep trial-setup / invite / settings reachable so users aren't hard-locked
    // out of the app (billing lives under Settings) while card setup is pending.
    if (
      location === "/trial-setup" ||
      location === "/accept-invitation" ||
      location.startsWith("/settings")
    ) {
      return;
    }
    if (subscriptionStatus?.needsCardSetup) {
      setLocation("/trial-setup");
    }
  }, [isAuthenticated, location, subscriptionStatus?.needsCardSetup, setLocation]);

  const protectedPage = (component: ComponentType, route: AppRouteKey) => (
    <ProtectedRoute component={component} anyOf={ROUTE_PERMISSIONS[route]} />
  );

  // Always handle accept-invitation first, regardless of auth status
  return (
    <Switch>
      <Route path="/accept-invitation">
        <AcceptInvitation />
      </Route>
      <Route path="/onboarding">
        <Onboarding />
      </Route>
      <Route path="/trial-setup">
        <TrialSetup />
      </Route>
      {isLoading || !isAuthenticated ? (
        <>
          <Route path="/" component={Landing} />
          <Route component={Landing} />
        </>
      ) : permissionsLoading ? (
        <Route component={PageLoading} />
      ) : hasHrAccess ? (
        <>
          {/* Permission-protected HR routes */}
          <Route path="/">
            {canViewHrDashboard ? (
              protectedPage(HrManagementDashboard, "/")
            ) : (
              <EmployeeDashboard />
            )}
          </Route>
          <Route path="/employees">{protectedPage(Employees, "/employees")}</Route>
          <Route path="/employees/disabled">{protectedPage(DisabledEmployees, "/employees/disabled")}</Route>
          <Route path="/org-chart">{protectedPage(OrgChart, "/org-chart")}</Route>
          <Route path="/departments/:id">{protectedPage(DepartmentEmployees, "/departments/:id")}</Route>
          <Route path="/departments">{protectedPage(Departments, "/departments")}</Route>
          <Route path="/attendance">
            {canViewAllAttendance ? (
              protectedPage(Attendance, "/attendance")
            ) : hasLinkedEmployee ? (
              <MyAttendance />
            ) : (
              <AccessDenied />
            )}
          </Route>
          <Route path="/bulk-calendar">{protectedPage(BulkCalendar, "/bulk-calendar")}</Route>
          <Route path="/shifts">{protectedPage(Shifts, "/shifts")}</Route>
          <Route path="/reports">{protectedPage(Reports, "/reports")}</Route>
          <Route path="/payroll/loans">{protectedPage(LoansAdvances, "/payroll/loans")}</Route>
          <Route path="/payroll/periods/:periodId">
            {canViewAllPayroll ? (
              protectedPage(PayrollPeriodEntries, "/payroll")
            ) : (
              <AccessDenied />
            )}
          </Route>
          <Route path="/payroll">
            {canViewAllPayroll ? (
              protectedPage(Payroll, "/payroll")
            ) : hasLinkedEmployee ? (
              <MyPayroll />
            ) : (
              <AccessDenied />
            )}
          </Route>
          <Route path="/users">{protectedPage(Users, "/users")}</Route>
          <Route path="/settings">{protectedPage(Settings, "/settings")}</Route>
          <Route path="/leave-management">
            {canManageLeaves ? (
              <LeaveManagement />
            ) : hasLinkedEmployee ? (
              <MyLeaves />
            ) : (
              <AccessDenied />
            )}
          </Route>
          {/* HR users can also access employee self-service views */}
          <Route path="/my-attendance" component={MyAttendance} />
          {hasLinkedEmployee && <Route path="/my-profile" component={MyProfile} />}
          <Route path="/my-leaves" component={MyLeaves} />
          <Route path="/my-payroll" component={MyPayroll} />
          <Route path="/notifications" component={Notifications} />
          <Route path="/holidays" component={HolidayCalendar} />
          <Route path="/announcements" component={Announcements} />
          <Route path="/directory" component={CompanyDirectory} />
          <Route path="/my-tasks" component={MyTasks} />
          <Route path="/my-team" component={MyTeam} />
          <Route component={NotFound} />
        </>
      ) : (
        <>
          {/* Employee self-service routes */}
          <Route path="/" component={EmployeeDashboard} />
          {hasLinkedEmployee && <Route path="/my-profile" component={MyProfile} />}
          <Route path="/my-attendance" component={MyAttendance} />
          <Route path="/my-leaves" component={MyLeaves} />
          <Route path="/my-payroll" component={MyPayroll} />
          <Route path="/notifications" component={Notifications} />
          <Route path="/holidays" component={HolidayCalendar} />
          <Route path="/announcements" component={Announcements} />
          <Route path="/directory" component={CompanyDirectory} />
          <Route path="/my-tasks" component={MyTasks} />
          <Route path="/my-team" component={MyTeam} />
          <Route component={NotFound} />
        </>
      )}
    </Switch>
  );
}

function AuthenticatedLayout() {
  const { user } = useAuth();
  const [isInvitationRoute] = useRoute("/accept-invitation");
  const [isTrialSetupRoute] = useRoute("/trial-setup");
  const [location] = useLocation();
  const { hasAnyPermission, hasPermission, canViewHrDashboard } = usePermissions();
  
  // Never show layout for invitation / trial card setup
  if (isInvitationRoute || isTrialSetupRoute) {
    return <Router />;
  }
  
  const { data: companySettings } = useQuery<{ logoUrl?: string; companyName?: string } | null>({
    queryKey: ["/api/settings/company"],
    retry: false,
  });

  const companyLogoUrl = companySettings?.logoUrl
    ? (companySettings.logoUrl.startsWith("http") 
        ? companySettings.logoUrl 
        : companySettings.logoUrl.startsWith("/") 
          ? companySettings.logoUrl 
          : `/uploads/${companySettings.logoUrl}`)
    : null;

  // Check if user is super admin
  const normalizedRole = user?.role?.toLowerCase().replace(/[\s-]/g, "_");
  const isSuperAdmin = normalizedRole === "super_admin" || normalizedRole === "super admin";
  
  // For super admin, use company logo as profile picture if available
  const profileImageUrl = isSuperAdmin && companyLogoUrl 
    ? companyLogoUrl 
    : user?.profileImageUrl;

  // Fetch biometric devices to check online status for Live Data badge
  type BiometricDevice = {
    id: number;
    isOnline: boolean;
    isActive: boolean;
  };

  const { data: devices = [] } = useQuery<BiometricDevice[]>({
    queryKey: ["/api/biometric-devices"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/biometric-devices");
      if (!res.ok) {
        if (res.status === 403) return [];
        throw new Error("Failed to fetch devices");
      }
      return await res.json();
    },
    // No refetchInterval - updates come via Change Streams SSE
    refetchOnWindowFocus: true, // Keep for safety
  });

  // Check if primary device (or any active device) is online
  const primaryDevice = devices.find(d => d.isActive) || devices[0];
  const isDeviceOnline = primaryDevice?.isOnline ?? false;

  const isHrDashboardPage = location === "/" && canViewHrDashboard;
  const isAdminAttendancePage =
    location === "/attendance" && hasPermission("attendance", "view");
  const isFullScreenPage = isHrDashboardPage || isAdminAttendancePage;
  const isEmployeePortalPage = isEmployeePortalRoute(location, {
    canViewHrDashboard,
    canViewAllAttendance: hasPermission("attendance", "view"),
    canViewAllPayroll: hasPermission("payroll", "view"),
    canManageLeaves: hasAnyPermission(["leaves:view", "leaves:edit", "leaves:manage"]),
  });
  const isSelfServiceAttendancePage =
    location === "/attendance" && !hasPermission("attendance", "view");
  const isEmployeeAttendanceFullPage =
    location === "/my-attendance" || isSelfServiceAttendancePage;
  const isBelowLg = useIsBelowLg();
  const [bellAnchor, setBellAnchor] = useState<HTMLDivElement | null>(null);
  const setBellAnchorRef = useCallback((node: HTMLDivElement | null) => {
    setBellAnchor(node);
  }, []);

  // Route to page title and description mapping
  const pageInfo: Record<string, { title: string; description: string }> = {
    "/": {
      title: "HR Management Dashboard",
      description: "Real-time overview of your attendance system"
    },
    "/employees": {
      title: "Employees",
      description: "Manage your workforce and employee information"
    },
    "/employees/disabled": {
      title: "Disabled Employees",
      description: "Offboarded employees who are no longer active."
    },
    "/org-chart": {
      title: "Organization Chart",
      description: "View reporting hierarchy and manager relationships",
    },
    "/departments": {
      title: "Departments",
      description: "Manage company departments and organizational structure"
    },
    "/attendance": {
      title: "Attendance Records",
      description: "Track and manage employee clock-in and clock-out records"
    },
    "/bulk-calendar": {
      title: "Bulk Attendance Calendars",
      description: "Select employee and mark attendance for the entire month"
    },
    "/shifts": {
      title: "Shift Management",
      description: "Manage work schedules and assign employees to shifts"
    },
    "/reports": {
      title: "Reports & Analytics",
      description: "Comprehensive attendance and performance insights"
    },
    "/users": {
      title: "Users & Roles",
      description: "Manage system users, roles, and permissions"
    },
    "/settings": {
      title: "Settings",
      description: "Configure your application preferences"
    },
    "/payroll": {
      title: "Payroll",
      description: "Manage payroll periods and calculations"
    },
    "/payroll/loans": {
      title: "Loans & Advances",
      description: "Manage employee loans and salary advances"
    },
    "/payroll/periods": {
      title: "Payroll Entries",
      description: "Review employee payroll calculations for a period"
    },
    "/leave-management": {
      title: "Leave Management",
      description: "Manage leave policies, requests, and balances"
    },
    "/my-attendance": {
      title: "Attendance",
      description: "View your attendance records"
    },
    "/my-profile": {
      title: "Profile",
      description: "View and update your employee profile",
    },
    "/my-leaves": {
      title: "Leaves",
      description: "Manage your leave requests and balances"
    },
    "/my-payroll": {
      title: "Payroll",
      description: "View your salary history and download payslips"
    },
    "/notifications": {
      title: "Notifications",
      description: "Review and manage your notifications",
    },
    "/holidays": {
      title: "Holiday Calendar",
      description: "View company holidays",
    },
    "/announcements": {
      title: "Announcements",
      description: "Read active company announcements",
    },
    "/directory": {
      title: "Company Directory",
      description: "Find teammates and view your org structure",
    },
    "/my-tasks": {
      title: "Tasks",
      description: "Manage your assigned and personal tasks",
    },
    "/my-team": {
      title: "Team",
      description: "View your reporting manager and direct reports",
    }
  };

  const currentPageInfo = (() => {
    const departmentMatch = location.match(/^\/departments\/([^/]+)$/);
    if (departmentMatch) {
      return {
        title: "Department Employees",
        description: "View employees assigned to this department",
      };
    }

    const payrollPeriodMatch = location.match(/^\/payroll\/periods\/([^/]+)$/);
    if (payrollPeriodMatch) {
      return {
        title: "Payroll Entries",
        description: "Review employee payroll calculations for a period",
      };
    }

    const info = pageInfo[location] || { title: "", description: "" };
    // Override "/" title for employee role
    if (location === "/" && !canViewHrDashboard) {
      return { title: "Dashboard", description: "Your personal portal overview" };
    }
    if (location === "/attendance" && !hasPermission("attendance", "view")) {
      return { title: "Attendance", description: "View your attendance records" };
    }
    if (location === "/payroll" && !hasPermission("payroll", "view")) {
      return { title: "Payroll", description: "View your salary history and download payslips" };
    }
    if (location === "/leave-management" && !hasAnyPermission(["leaves:view", "leaves:edit", "leaves:manage"])) {
      return { title: "Leaves", description: "Apply for leave and track your requests" };
    }
    return info;
  })();

  const headerTitle =
    isHrDashboardPage && isBelowLg
      ? "Dashboard"
      : currentPageInfo.title;

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#050814]">
      {/* New Figma Sidebar - Always visible for all pages */}
      <NewSidebar />
      
      {/* Main Content Area */}
      <div className="flex-1 overflow-hidden flex flex-col min-w-0">
        <NotificationBell
          mountTarget={bellAnchor}
          fallbackClassName="notification-bell-wrapper fixed top-6 right-8 z-50 pointer-events-auto"
        />
        <header data-header className={`relative h-[4.5rem] sm:h-[88px] border-b flex-shrink-0 z-30 backdrop-blur-sm ${
          isEmployeePortalPage
            ? "border-[rgba(38,52,83,0.35)] bg-[rgba(5,8,20,0.92)]"
            : "border-[rgba(38,52,83,0.3)] bg-[rgba(8,13,31,0.9)]"
        }`}>
              <div className="absolute inset-0 bg-gradient-to-r from-[rgba(47,140,255,0.05)] to-[rgba(178,76,255,0.05)]" />
              <div className="absolute bottom-0 left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-[#2f8cff] to-transparent opacity-60" />
              <div className="relative flex items-center justify-between h-full px-4 sm:px-8">
                <div className="flex items-center gap-3 sm:gap-4 min-w-0 ss-app-header-title">
                  {headerTitle && (
                    <div className="flex flex-col gap-0.5 sm:gap-1 min-w-0 flex-1">
                      <h1 className="text-base sm:text-2xl font-medium text-[#f9faff] tracking-tight truncate" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        {headerTitle}
                      </h1>
                      {currentPageInfo.description && (
                        <p className="hidden sm:block text-sm text-[#c3c8d9] truncate" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          {currentPageInfo.description}
                        </p>
                      )}
                    </div>
                  )}
                </div>
                <div className="header-actions flex items-center gap-2 sm:gap-3 flex-shrink-0 relative">
                  {/* Live Data Badge */}
                  <div 
                    className={`relative flex items-center gap-1.5 sm:gap-2 px-2 sm:px-3 py-1.5 rounded-full bg-transparent ${
                      isDeviceOnline 
                        ? 'shadow-[inset_0_0_10px_rgba(196,255,208,0.1)]' 
                        : 'shadow-[inset_0_0_10px_rgba(239,68,68,0.1)]'
                    }`}
                  >
                    {/* -45 degree static light sweep on border only */}
                    <div 
                      className="absolute inset-0 rounded-full"
                      style={{
                        padding: '1px',
                        background: isDeviceOnline
                          ? 'linear-gradient(-45deg, rgba(196,255,208,0.4) 0%, rgba(196,255,208,0.15) 25%, rgba(196,255,208,0.05) 50%, rgba(196,255,208,0.15) 75%, rgba(196,255,208,0.4) 100%)'
                          : 'linear-gradient(-45deg, rgba(239,68,68,0.4) 0%, rgba(239,68,68,0.15) 25%, rgba(239,68,68,0.05) 50%, rgba(239,68,68,0.15) 75%, rgba(239,68,68,0.4) 100%)',
                        WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                        WebkitMaskComposite: 'xor',
                        mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                        maskComposite: 'exclude',
                        pointerEvents: 'none'
                      }}
                    />
                    <div 
                      className={`relative z-10 w-2 h-2 rounded-full ${
                        isDeviceOnline 
                          ? 'bg-green-400 shadow-[0px_0px_8px_0px_rgba(34,197,94,0.8)]' 
                          : 'bg-red-400 shadow-[0px_0px_8px_0px_rgba(239,68,68,0.8)]'
                      }`}
                    />
                    <span 
                      className={`relative z-10 text-xs hidden sm:inline ${
                        isDeviceOnline ? 'text-[#c4ffd0]' : 'text-[#fca5a5]'
                      }`}
                      style={{ fontFamily: "'Aeonik'" }}
                    >
                      Live Data
                    </span>
                  </div>
                  {/* Notification Icon */}
                  <div className="notification-wrapper relative flex-shrink-0 pointer-events-auto">
                    <div
                      ref={setBellAnchorRef}
                      className="notification-bell-wrapper relative z-50 pointer-events-auto w-9 h-9"
                      aria-hidden="true"
                    />
                  </div>
                  
                  {/* User Info */}
                  {user && (
                    <div className="profile-wrapper relative flex-shrink-0 pointer-events-auto">
                      <div className="flex items-center gap-3 relative z-40">
                      <div className="text-right hidden sm:block min-w-0">
                        {companySettings?.companyName && (
                          <p 
                            className="text-sm font-medium truncate mb-0 text-[#f9faff]" 
                            data-testid="text-company-name"
                            style={{ fontFamily: "'Aeonik', sans-serif", lineHeight: '1.5' }}
                          >
                            {companySettings.companyName}
                          </p>
                        )}
                        <p className="text-[12px] truncate mb-0 text-[#f9faff]" data-testid="text-user-name" style={{ fontFamily: "'Aeonik', sans-serif", lineHeight: '1.5' }}>
                          {user.firstName} {user.lastName}
                        </p>
                        <p className="text-xs text-muted-foreground capitalize truncate mb-0" data-testid="text-user-role" style={{ fontFamily: "'Aeonik', sans-serif", lineHeight: '1.5' }}>
                          {user.role || "User"}
                        </p>
                      </div>
                      <div className="relative">
                        <Avatar className="relative w-10 h-10 border-2 border-[rgba(47,140,255,0.3)]">
                          {profileImageUrl ? (
                          <AvatarImage
                              src={profileImageUrl.startsWith("data:") || profileImageUrl.startsWith("http") 
                                ? profileImageUrl 
                                : profileImageUrl.startsWith("/uploads/") 
                                  ? profileImageUrl 
                                  : profileImageUrl.startsWith("/") 
                                    ? profileImageUrl 
                                    : `/uploads/${profileImageUrl}`}
                              alt={isSuperAdmin && companyLogoUrl ? "Company logo" : `${user.firstName} ${user.lastName}`}
                            className="object-cover"
                            onError={(e) => {
                              const target = e.target as HTMLImageElement;
                              target.style.display = 'none';
                            }}
                          />
                        ) : (
                            <AvatarFallback className="bg-gradient-to-b from-[#2f8cff] to-[#b24cff] text-white text-xs font-medium" style={{ fontFamily: "'Aeonik'" }}>
                            {user.firstName?.[0]?.toUpperCase() || ""}
                            {user.lastName?.[0]?.toUpperCase() || ""}
                          </AvatarFallback>
                        )}
                      </Avatar>
                      </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
        </header>
        {isFullScreenPage ? (
          <main className="flex-1 overflow-auto lg:overflow-hidden relative min-h-0">
            <Router />
          </main>
        ) : isEmployeePortalPage ? (
          <main
            className={`ess-portal-canvas flex-1 min-h-0 relative ${
              isEmployeeAttendanceFullPage ? "overflow-hidden" : "overflow-auto"
            }`}
          >
            <EssPortalBackground />
            <div
              className={`ess-portal-content ${
                isEmployeeAttendanceFullPage ? "ss-main-content--compact" : "ss-main-content"
              } min-h-full`}
            >
              <Router />
            </div>
          </main>
        ) : (
          <main className={`flex-1 min-h-0 ${isSelfServiceAttendancePage ? "overflow-hidden" : "overflow-auto"}`}>
            <div className={isSelfServiceAttendancePage ? "ss-main-content--compact" : "ss-main-content"}>
              <Router />
            </div>
          </main>
        )}
      </div>
    </div>
  );
}

function AppContent() {
  const { isAuthenticated, isLoading } = useAuth();
  const [isInvitationRoute] = useRoute("/accept-invitation");
  const [isTrialSetupRoute] = useRoute("/trial-setup");
  const isStandaloneAuthRoute = isInvitationRoute || isTrialSetupRoute;

  // Initialize Change Stream event source when authenticated
  useEffect(() => {
    if (isAuthenticated && !isStandaloneAuthRoute) {
      startAttendanceEventSource(queryClient);

      // Cleanup on unmount
      return () => {
        stopAttendanceEventSource();
      };
    }
  }, [isAuthenticated, isStandaloneAuthRoute]);

  useEffect(() => {
    if (!isAuthenticated || isStandaloneAuthRoute) {
      return;
    }

    let isSyncing = false;
    const intervalMs = 60000;

    const syncAttendance = async () => {
      if (isSyncing) return;
      if (document.visibilityState === "hidden") return;

      isSyncing = true;
      let didSync = false;
      try {
        const devicesRes = await apiRequest("GET", "/api/biometric-devices");
        const devices = (await devicesRes.json()) as Array<{
          id: number;
          isActive?: boolean;
          syncAttendanceLogs?: boolean;
        }>;

        const syncTargets = devices.filter(
          (device) => device.isActive && device.syncAttendanceLogs !== false
        );

        for (const device of syncTargets) {
          try {
            await apiRequest("POST", `/api/biometric-devices/${device.id}/sync-attendance`, {});
            didSync = true;
          } catch (error) {
            console.warn("[AutoSync] Failed to sync device", device.id, error);
          }
        }
        if (didSync) {
          await invalidateAttendanceQueries(queryClient);
        }
      } catch (error) {
        console.warn("[AutoSync] Failed to fetch devices", error);
      } finally {
        isSyncing = false;
      }
    };

    syncAttendance();
    const intervalId = setInterval(syncAttendance, intervalMs);

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        syncAttendance();
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [isAuthenticated, isStandaloneAuthRoute]);

  // Invitation + trial card setup are standalone (no app chrome / sidebar)
  if (isStandaloneAuthRoute) {
    return <Router />;
  }

  // Show unauthenticated routes (landing page)
  if (isLoading || !isAuthenticated) {
    return <Router />;
  }

  // Show authenticated app with layout
  return <AuthenticatedLayout />;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider defaultTheme="dark">
        <TooltipProvider>
          <ErrorBoundary>
            <AppContent />
          </ErrorBoundary>
          <Toaster />
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
