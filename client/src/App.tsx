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

import Landing from "@/pages/landing";
import Dashboard from "@/pages/dashboard";
import Employees from "@/pages/employees";
import Departments from "@/pages/departments";
import Attendance from "@/pages/attendance";
import BulkCalendar from "@/pages/bulk-calendar";
import Shifts from "@/pages/shifts";
import Payroll from "@/pages/payroll";
import Reports from "@/pages/reports";
import Integrations from "@/pages/integrations";
import Settings from "@/pages/settings";
import Users from "@/pages/users";
import AcceptInvitation from "@/pages/accept-invitation";
import NotFound from "@/pages/not-found";

function Router() {
  const { isAuthenticated, isLoading } = useAuth();

  // Always handle accept-invitation first, regardless of auth status
  // This ensures it shows as a standalone page (no sidebar/header)
  // wouter matches routes in order, so this must be first
  return (
    <Switch>
      <Route path="/accept-invitation">
        <AcceptInvitation />
      </Route>
      {isLoading || !isAuthenticated ? (
        <>
          <Route path="/" component={Landing} />
          <Route component={Landing} />
        </>
      ) : (
        <>
          <Route path="/" component={Dashboard} />
          <Route path="/employees" component={Employees} />
          <Route path="/departments" component={Departments} />
          <Route path="/attendance" component={Attendance} />
          <Route path="/bulk-calendar" component={BulkCalendar} />
          <Route path="/shifts" component={Shifts} />
          <Route path="/payroll" component={Payroll} />
          <Route path="/reports" component={Reports} />
          <Route path="/integrations" component={Integrations} />
          <Route path="/users" component={Users} />
          <Route path="/settings" component={Settings} />
          <Route component={NotFound} />
        </>
      )}
    </Switch>
  );
}

function AuthenticatedLayout() {
  const { user } = useAuth();
  const [isInvitationRoute] = useRoute("/accept-invitation");
  const [location] = useLocation();
  
  // Never show layout for invitation page
  if (isInvitationRoute) {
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

  const isDashboard = location === "/";

  // Route to page title and description mapping
  const pageInfo: Record<string, { title: string; description: string }> = {
    "/employees": {
      title: "Employees",
      description: "Manage your workforce and employee information"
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
    "/payroll": {
      title: "Payroll Management",
      description: "Calculate and manage employee salaries based on hours worked"
    },
    "/reports": {
      title: "Reports & Analytics",
      description: "Comprehensive attendance and performance insights"
    },
    "/integrations": {
      title: "Integrations",
      description: "Manage connections with Bitrix24 CRM"
    },
    "/users": {
      title: "Users & Roles",
      description: "Manage system users, roles, and permissions"
    },
    "/settings": {
      title: "Settings",
      description: "Configure your application preferences"
    }
  };

  const currentPageInfo = pageInfo[location] || { title: "", description: "" };

  return (
    <div className="flex h-screen w-full bg-[#050814] overflow-hidden">
      {/* New Figma Sidebar - Always visible for all pages */}
      <NewSidebar />
      
      {/* Main Content Area */}
      <div className="flex-1 overflow-hidden flex flex-col min-w-0">
        {isDashboard ? (
          <main className="flex-1 overflow-hidden relative min-h-0">
            <Router />
          </main>
        ) : (
          <>
            <header className="relative h-[88px] border-b border-[rgba(38,52,83,0.3)] bg-[rgba(8,13,31,0.9)] backdrop-blur-sm flex-shrink-0">
              <div className="absolute inset-0 bg-gradient-to-r from-[rgba(47,140,255,0.05)] to-[rgba(178,76,255,0.05)]" />
              <div className="absolute bottom-0 left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-[#2f8cff] to-transparent opacity-60" />
              <div className="relative flex items-center justify-between h-full px-8">
                <div className="flex items-center gap-4">
                  {companyLogoUrl && (
                    <div className="h-8 w-8 flex items-center justify-center flex-shrink-0">
                      <img
                        src={companyLogoUrl}
                        alt="Company logo"
                        className="h-full w-full object-contain"
                        data-testid="img-company-logo-header"
                        onError={(e) => {
                          const target = e.target as HTMLImageElement;
                          target.style.display = 'none';
                        }}
                      />
                    </div>
                  )}
                  {currentPageInfo.title && (
                    <div className="flex flex-col gap-1">
                      <h1 className="text-2xl font-medium text-[#f9faff] tracking-tight" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        {currentPageInfo.title}
                      </h1>
                      {currentPageInfo.description && (
                        <p className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          {currentPageInfo.description}
                        </p>
                      )}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  {user && (
                    <>
                      <Avatar className="h-9 w-9 flex-shrink-0">
                        {user.profileImageUrl ? (
                          <AvatarImage
                            src={user.profileImageUrl.startsWith("data:") || user.profileImageUrl.startsWith("http") 
                              ? user.profileImageUrl 
                              : user.profileImageUrl.startsWith("/uploads/") 
                                ? user.profileImageUrl 
                                : user.profileImageUrl.startsWith("/") 
                                  ? user.profileImageUrl 
                                  : `/uploads/${user.profileImageUrl}`}
                            alt={`${user.firstName} ${user.lastName}`}
                            className="object-cover"
                            onError={(e) => {
                              const target = e.target as HTMLImageElement;
                              target.style.display = 'none';
                            }}
                          />
                        ) : (
                          <AvatarFallback className="text-xs font-medium flex items-center justify-center">
                            {user.firstName?.[0]?.toUpperCase() || ""}
                            {user.lastName?.[0]?.toUpperCase() || ""}
                          </AvatarFallback>
                        )}
                      </Avatar>
                      <div className="hidden sm:block min-w-0">
                        <p className="text-sm font-medium truncate text-[#f9faff]" data-testid="text-user-name">
                          {user.firstName} {user.lastName}
                        </p>
                        <p className="text-xs text-muted-foreground capitalize truncate" data-testid="text-user-role">
                          {user.role || "User"}
                        </p>
                        {companySettings?.companyName && (
                          <p 
                            className="text-[12px] text-muted-foreground truncate" 
                            data-testid="text-company-name"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          >
                            {companySettings.companyName}
                          </p>
                        )}
                      </div>
                      <button
                        onClick={() => {
                          window.location.href = "/api/logout";
                        }}
                        className="text-sm text-muted-foreground hover:text-foreground transition-colors px-2 py-1 rounded-md hover:bg-muted/50"
                        data-testid="button-logout"
                      >
                        Logout
                      </button>
                    </>
                  )}
                </div>
              </div>
            </header>
            <main className="flex-1 overflow-auto min-h-0">
              <div className="max-w-7xl mx-auto px-6 py-8">
                <Router />
              </div>
            </main>
          </>
        )}
      </div>
    </div>
  );
}

function AppContent() {
  const { isAuthenticated, isLoading } = useAuth();
  const [isInvitationRoute] = useRoute("/accept-invitation");

  // Always show accept-invitation as standalone page (no layout)
  // Router now handles this route first, so it will render without layout
  if (isInvitationRoute) {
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
      <ThemeProvider defaultTheme="light">
        <TooltipProvider>
          <AppContent />
          <Toaster />
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
