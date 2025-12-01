import { Switch, Route, useLocation, useRoute } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { ThemeProvider } from "@/components/theme-provider";
import { ThemeToggle } from "@/components/theme-toggle";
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
  
  // Never show layout for invitation page
  if (isInvitationRoute) {
    return <Router />;
  }
  
  const { data: companySettings } = useQuery<{ logoUrl?: string; companyName?: string } | null>({
    queryKey: ["/api/settings/company"],
    retry: false,
  });
  const style = {
    "--sidebar-width": "16rem",
    "--sidebar-width-icon": "3rem",
  };

  const companyLogoUrl = companySettings?.logoUrl
    ? (companySettings.logoUrl.startsWith("http") 
        ? companySettings.logoUrl 
        : companySettings.logoUrl.startsWith("/") 
          ? companySettings.logoUrl 
          : `/uploads/${companySettings.logoUrl}`)
    : null;

  return (
    <SidebarProvider style={style as React.CSSProperties}>
      <div className="flex h-screen w-full">
        <AppSidebar />
        <div className="flex flex-col flex-1 overflow-hidden">
          <header className="flex items-center justify-between px-6 py-4 border-b border-border bg-background">
            <div className="flex items-center gap-4">
              <SidebarTrigger data-testid="button-sidebar-toggle" />
              {(companyLogoUrl || companySettings?.companyName) && (
                <div className="flex items-center gap-3">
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
                  {companySettings?.companyName && (
                    <h1 className="text-lg font-semibold text-foreground hidden sm:block" data-testid="text-company-name">
                      {companySettings.companyName}
                    </h1>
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
                          // If image fails to load, hide it and show fallback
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
                    <p className="text-sm font-medium truncate" data-testid="text-user-name">
                      {user.firstName} {user.lastName}
                    </p>
                    <p className="text-xs text-muted-foreground capitalize truncate" data-testid="text-user-role">
                      {user.role || "User"}
                    </p>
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
              <div className="h-6 w-px bg-border" />
              <ThemeToggle />
            </div>
          </header>
          <main className="flex-1 overflow-auto">
            <div className="max-w-7xl mx-auto px-6 py-8">
              <Router />
            </div>
          </main>
        </div>
      </div>
    </SidebarProvider>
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
