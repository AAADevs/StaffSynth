import { Link, useLocation } from "wouter";
import { useState, useEffect } from "react";
import {
  LogOut,
  Bell,
  ChevronLeft,
  ChevronRight,
  Menu,
  X,
  Users,
  Building2,
  Calendar,
  DollarSign,
  FileText,
  UserCog,
  Settings,
  Timer,
  ListChecks,
  Package,
  Share2,
  LayoutDashboard,
  ClipboardList,
  CalendarDays,
  Wallet,
  ScrollText,
  Network,
  UserMinus,
} from "lucide-react";
import { APP_LOGO } from "@/lib/constants";
import { useAuth } from "@/hooks/useAuth";
import { usePermissions } from "@/hooks/usePermissions";
import { HR_APP_PERMISSIONS } from "@/lib/rbac-routes";
import type { PermissionInput } from "@/lib/rbac";
import { useIsBelowLg } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";

// Figma asset URLs (exact from Figma design)
const imgIcon =
  "https://www.figma.com/api/mcp/asset/3024d952-62a0-44f5-8862-d52adbfa784d";
const imgIcon2 =
  "https://www.figma.com/api/mcp/asset/101cdbd6-73e8-498b-bdfb-7f8adab4fd5f";
const imgIcon3 =
  "https://www.figma.com/api/mcp/asset/28a81487-983b-4967-84c5-43cd9902a058";
const imgIcon4 =
  "https://www.figma.com/api/mcp/asset/7fcc4439-63d2-4a0e-b75d-d927c1fa6f08";
const imgIcon5 =
  "https://www.figma.com/api/mcp/asset/ef4e5abb-5592-4f76-8d37-314a3af8e727";
const imgIcon6 =
  "https://www.figma.com/api/mcp/asset/b1a30b40-3c1c-4e2e-8403-deb942789837";
const imgIcon8 =
  "https://www.figma.com/api/mcp/asset/e8bef659-43ee-4a6d-a60a-b4148b47fa21";
const imgIcon9 =
  "https://www.figma.com/api/mcp/asset/ddf41df8-6f75-4ba8-996e-7c96c8a67b98";
const imgIcon10 =
  "https://www.figma.com/api/mcp/asset/4fe89c6f-8aca-4855-abcc-e74d9d80a141"; // Clock icon for Shifts

// Navigation menu items (HR Management - Admin)
const hrMenuItems = [
  {
    title: "Dashboard",
    url: "/",
    icon: "",
    lucideIcon: LayoutDashboard,
    required: ["dashboard:view"],
  },
  {
    title: "Departments",
    url: "/departments",
    icon: imgIcon3,
    lucideIcon: Building2,
    required: ["departments:view"],
  },
  { title: "Shifts", url: "/shifts", icon: imgIcon10, lucideIcon: Timer, required: ["shifts:view"] },

  { title: "Profile", url: "/my-profile", icon: "", lucideIcon: UserCog, required: HR_APP_PERMISSIONS },
  { title: "Team", url: "/my-team", icon: "", lucideIcon: Users, required: HR_APP_PERMISSIONS },
  { title: "Employees", url: "/employees", icon: imgIcon2, lucideIcon: Users, required: ["employees:view"] },
  {
    title: "Disabled Employees",
    url: "/employees/disabled",
    icon: "",
    lucideIcon: UserMinus,
    required: ["employees:view"],
  },
  {
    title: "Attendance",
    url: "/attendance",
    icon: imgIcon4,
    lucideIcon: Calendar,
    required: ["attendance:view"],
  },
  { title: "Organization Chart", url: "/org-chart", icon: "", lucideIcon: Network, required: ["employees:manage"] },


  { title: "Reports", url: "/reports", icon: imgIcon5, lucideIcon: FileText, required: ["reports:view"] },
  { title: "Payroll", url: "/payroll", icon: imgIcon6, lucideIcon: DollarSign, required: ["payroll:view"] },
  // {
  //   title: "New Payroll",
  //   url: "/new-payroll",
  //   icon: imgIcon6,
  //   lucideIcon: DollarSign,
  // },
  {
    title: "Leave Management",
    url: "/leave-management",
    icon: "",
    lucideIcon: ClipboardList,
    required: ["leaves:view", "leaves:edit", "leaves:manage"],
  },
  { title: "Users", url: "/users", icon: imgIcon8, lucideIcon: UserCog, required: ["users:view", "roles:view"] },

];

// Navigation menu items (Employee Self-Service)
const employeeMenuItems = [
  { title: "Dashboard", url: "/", icon: "", lucideIcon: LayoutDashboard },
  { title: "Profile", url: "/my-profile", icon: "", lucideIcon: UserCog },
  {
    title: "Attendance",
    url: "/my-attendance",
    icon: "",
    lucideIcon: CalendarDays,
  },
  {
    title: "Leaves",
    url: "/my-leaves",
    icon: "",
    lucideIcon: ClipboardList,
  },
  { title: "Payroll", url: "/my-payroll", icon: "", lucideIcon: Wallet },
  { title: "Notifications", url: "/notifications", icon: "", lucideIcon: Bell },
  { title: "Holidays", url: "/holidays", icon: "", lucideIcon: CalendarDays },
  { title: "Announcements", url: "/announcements", icon: "", lucideIcon: ScrollText },
  { title: "Directory", url: "/directory", icon: "", lucideIcon: Building2 },
  { title: "Team", url: "/my-team", icon: "", lucideIcon: Users },
  { title: "Tasks", url: "/my-tasks", icon: "", lucideIcon: ListChecks },
];

const sidebarModes = [
  {
    id: "hr",
    label: "HR Management",
    icon: Users,
    items: hrMenuItems,
    hidden: false, // Always visible
  },
  {
    id: "task",
    label: "Task Management",
    icon: ListChecks,
    items: [],
    hidden: true, // TEMPORARILY HIDDEN - Enable when ready for production
  },
  {
    id: "inventory",
    label: "Inventory Management",
    icon: Package,
    items: [],
    hidden: true, // TEMPORARILY HIDDEN - Enable when ready for production
  },
  {
    id: "sales",
    label: "Sales Management",
    icon: Share2,
    items: [],
    hidden: true, // TEMPORARILY HIDDEN - Enable when ready for production
  },
];

export function NewSidebar() {
  const [location, setLocation] = useLocation();
  const { user } = useAuth();
  const { hasAnyPermission, isLoading: permissionsLoading, canViewHrDashboard } = usePermissions();
  const [isCollapsed, setIsCollapsed] = useState(() => {
    try {
      const saved = localStorage.getItem("sidebarCollapsed");
      return saved ? JSON.parse(saved) : false;
    } catch {
      return false;
    }
  });
  const [activeMode, setActiveMode] = useState(() => {
    return localStorage.getItem("sidebarMode") || "hr";
  });
  const [collapseIconError, setCollapseIconError] = useState(false);
  const [iconErrors, setIconErrors] = useState<Record<string, boolean>>({});
  const isMobileViewport = useIsBelowLg();
  const [mobileOpen, setMobileOpen] = useState(false);

  const hasHrAccess = !permissionsLoading && hasAnyPermission(HR_APP_PERMISSIONS);
  const hasLinkedEmployee = Boolean(user?.employeeId);
  const canOpenSettings = !permissionsLoading && hasAnyPermission([
    "settings:view",
    "settings:edit",
    "biometric_devices:view",
  ]);

  useEffect(() => {
    localStorage.setItem("sidebarCollapsed", JSON.stringify(isCollapsed));
  }, [isCollapsed]);

  useEffect(() => {
    localStorage.setItem("sidebarMode", activeMode);
  }, [activeMode]);

  useEffect(() => {
    if (isMobileViewport) {
      setMobileOpen(false);
    }
  }, [location, isMobileViewport]);

  useEffect(() => {
    if (isMobileViewport && mobileOpen) {
      const previousOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => {
        document.body.style.overflow = previousOverflow;
      };
    }
  }, [isMobileViewport, mobileOpen]);

  const toggleCollapse = () => {
    setIsCollapsed(!isCollapsed);
  };

  const displayCollapsed = isMobileViewport ? false : isCollapsed;
  const sidebarWidth = displayCollapsed ? 80 : 256;

  const closeMobileDrawer = () => setMobileOpen(false);

  const isNavItemActive = (url: string) => {
    if (url === "/") return location === "/";
    // Exact match only for nested paths so /employees does not steal
    // /employees/disabled (and similar parent/child nav pairs).
    if (url === "/employees") return location === "/employees";
    return location === url || location.startsWith(`${url}/`);
  };
  const activeModeConfig =
    sidebarModes.find((mode) => mode.id === activeMode) || sidebarModes[0];
  const isEmployeeSelfServiceHrItem = (url: string) =>
    (url === "/attendance" ||
      url === "/payroll" ||
      url === "/leave-management" ||
      url === "/my-team") &&
    hasLinkedEmployee;
  const modeItems = hasHrAccess
    ? (activeModeConfig?.items || []).filter((item) =>
        (item.url !== "/my-profile" || hasLinkedEmployee) &&
        (item.url !== "/my-team" || hasLinkedEmployee) &&
        (hasAnyPermission((item.required ?? []) as PermissionInput[]) ||
          isEmployeeSelfServiceHrItem(item.url)),
      )
    : employeeMenuItems.filter((item) => item.url !== "/my-profile" || hasLinkedEmployee);

  return (
    <>
      {isMobileViewport && !mobileOpen && (
        <button
          type="button"
          className="ss-sidebar-menu-toggle fixed left-3 z-40 h-10 w-10 items-center justify-center rounded-[10px] border border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.92)] text-[#f9faff] shadow-lg"
          onClick={() => setMobileOpen(true)}
          aria-label="Open navigation menu"
        >
          <Menu className="h-5 w-5" />
        </button>
      )}

      {isMobileViewport && mobileOpen && (
        <div
          className="ss-sidebar-backdrop"
          onClick={closeMobileDrawer}
          onKeyDown={(event) => {
            if (event.key === "Escape") closeMobileDrawer();
          }}
          role="presentation"
        />
      )}

      <div
        className={cn(
          "ss-sidebar-mobile-host relative h-screen flex-shrink-0 transition-all duration-300 overflow-hidden",
          isMobileViewport && mobileOpen && "ss-sidebar-mobile-host--open",
          !isMobileViewport && "z-30",
        )}
        style={{ width: isMobileViewport ? 0 : `${sidebarWidth}px` }}
      >
        <div
          className={cn(
            "relative h-screen flex-shrink-0 transition-all duration-300 overflow-hidden",
            isMobileViewport && "ss-sidebar-drawer",
            isMobileViewport && mobileOpen && "ss-sidebar-drawer--open",
          )}
          style={{ width: `${sidebarWidth}px` }}
        >
      <div
        className="absolute bg-[rgba(8,13,31,0.8)] h-full left-0 top-0 transition-all duration-300"
        style={{ width: `${sidebarWidth}px` }}
      />
      <div
        className="absolute bg-gradient-to-b from-[rgba(47,140,255,0.05)] h-full left-0 to-transparent top-0 transition-all duration-300"
        style={{ width: `${sidebarWidth}px` }}
      />
      <div
        className="absolute bg-[rgba(38,52,83,0.5)] h-full top-0 w-px transition-all duration-300"
        style={{ left: `${sidebarWidth - 1}px` }}
      />

      <div
        className="absolute h-full left-0 top-0 transition-all duration-300"
        style={{ width: `${sidebarWidth}px` }}
      >
        {/* Logo Section */}
        <div
          className="absolute border-b border-[rgba(38,52,83,0.3)] border-l-0 border-r-0 border-solid border-t-0 left-0 pb-px pt-8 top-0 transition-all duration-300"
          style={{
            paddingLeft: displayCollapsed ? "20px" : "16px",
            paddingRight: displayCollapsed ? "20px" : "16px",
          }}
        >
          <div
            className="relative h-[69px] transition-all duration-300"
            style={{ width: displayCollapsed ? "40px" : "224px" }}
          >
            {!displayCollapsed && (
              <div className="absolute left-3 w-24 h-24 top-[-30px]">
                <img
                  src={APP_LOGO}
                  alt="StaffSynth Logo"
                  className="w-full h-full object-contain drop-shadow-[0px_0px_16px_rgba(47,140,255,0.3)]"
                  onError={(e) => {
                    // Hide broken image, the rest of layout still works
                    (e.target as HTMLImageElement).style.display = "none";
                  }}
                />
              </div>
            )}
            {isMobileViewport && mobileOpen ? (
              <button
                type="button"
                onClick={closeMobileDrawer}
                className="absolute right-0 top-0 flex h-10 w-10 items-center justify-center rounded-[10px] border border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.9)] text-[#c3c8d9] hover:text-[#f9faff]"
                aria-label="Close navigation menu"
              >
                <X className="h-5 w-5" />
              </button>
            ) : !isMobileViewport ? (
            <button
              onClick={toggleCollapse}
              className={`absolute bg-transparent rounded-[10px] transition-all duration-300 hover:opacity-80 cursor-pointer overflow-hidden shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] flex items-center justify-center ${displayCollapsed ? "h-10 w-10" : "w-8 h-8"} top-0`}
              style={{ left: displayCollapsed ? "0px" : "192px" }}
            >
              {/* -45 degree static light sweep on border only */}
              <div
                className="absolute inset-0 rounded-[10px]"
                style={{
                  padding: "1px",
                  background:
                    "linear-gradient(-45deg, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0.15) 25%, rgba(255,255,255,0.05) 50%, rgba(255,255,255,0.15) 75%, rgba(255,255,255,0.4) 100%)",
                  WebkitMask:
                    "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
                  WebkitMaskComposite: "xor",
                  mask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
                  maskComposite: "exclude",
                  pointerEvents: "none",
                }}
              />
              <div className="relative z-10 w-4 h-4 flex items-center justify-center">
                {!collapseIconError ? (
                  <div className="absolute inset-[-79.17%_-66.67%]">
                    <img
                      src={imgIcon}
                      alt=""
                      className="block w-full h-full"
                      onError={() => setCollapseIconError(true)}
                    />
                  </div>
                ) : displayCollapsed ? (
                  <ChevronRight className="w-4 h-4 text-[#76b4ff]" />
                ) : (
                  <ChevronLeft className="w-4 h-4 text-[#76b4ff]" />
                )}
              </div>
            </button>
            ) : null}
          </div>
        </div>

        {/* Navigation */}
        <div
          className="absolute left-0 pb-20 top-[94px] bottom-0 flex flex-col gap-3 transition-all duration-300 overflow-y-auto"
          style={{
            width: `${sidebarWidth}px`,
            paddingLeft: displayCollapsed ? "20px" : "16px",
            paddingRight: displayCollapsed ? "20px" : "16px",
            paddingTop: "16px",
          }}
        >
          {!displayCollapsed && hasHrAccess && (
            <div className="h-4 relative w-full">
              <p className="absolute font-['Aeonik',sans-serif] leading-4 left-3 not-italic text-[#8a90a3] text-xs top-0 tracking-[0.6px] uppercase">
                MODE
              </p>
            </div>
          )}
          {hasHrAccess && (
            <div className="flex flex-col gap-1 w-full">
              {sidebarModes
                .filter((mode) => !mode.hidden)
                .map((mode) => {
                  const ModeIcon = mode.icon;
                  const isActiveMode = activeMode === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => {
                        setActiveMode(mode.id);
                        if (mode.id === "hr") {
                          setLocation(canViewHrDashboard ? "/" : "/my-attendance");
                        }
                      }}
                      className={`relative rounded-[10px] transition-all duration-300 ${displayCollapsed ? "h-10 w-10 mx-auto" : "h-10 w-full"}`}
                    >
                      {isActiveMode ? (
                        <div
                          className={`absolute rounded-[10px] top-0 bg-transparent shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] relative transition-all duration-300 ${displayCollapsed ? "h-10 w-10" : "h-10 left-0"}`}
                          style={{ width: displayCollapsed ? "40px" : "224px" }}
                        >
                          <div
                            className="absolute inset-0 rounded-[10px]"
                            style={{
                              padding: "1px",
                              background:
                                "linear-gradient(-45deg, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0.15) 25%, rgba(255,255,255,0.05) 50%, rgba(255,255,255,0.15) 75%, rgba(255,255,255,0.4) 100%)",
                              WebkitMask:
                                "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
                              WebkitMaskComposite: "xor",
                              mask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
                              maskComposite: "exclude",
                              pointerEvents: "none",
                            }}
                          />
                        </div>
                      ) : (
                        <div
                          className={`absolute bg-transparent rounded-[10px] top-0 transition-all duration-300 ${displayCollapsed ? "h-10 w-10" : "h-10 left-0"}`}
                          style={{ width: displayCollapsed ? "40px" : "224px" }}
                        />
                      )}
                      <div
                        className={`absolute flex items-center justify-center shrink-0 ${displayCollapsed ? "inset-0" : "left-3 top-3 w-4 h-4"}`}
                      >
                        <ModeIcon
                          className="w-4 h-4"
                          style={{
                            color: isActiveMode ? "#b24cff" : "#c3c8d9",
                            opacity: isActiveMode ? 1 : 0.75,
                            filter: isActiveMode
                              ? "drop-shadow(0px 0px 4px rgba(178, 76, 255, 0.8))"
                              : "none",
                          }}
                        />
                      </div>
                      {!displayCollapsed && (
                        <div className="absolute h-5 left-10 top-2.5 w-[160px]">
                          <p
                            className={`absolute font-['Aeonik',sans-serif] leading-5 left-0 not-italic ${isActiveMode ? "text-[#f9faff]" : "text-[#c3c8d9]"} text-sm top-[-1px] truncate whitespace-nowrap overflow-hidden`}
                          >
                            {mode.label}
                          </p>
                        </div>
                      )}
                    </button>
                  );
                })}
            </div>
          )}

          {!displayCollapsed && (
            <div className="h-4 relative w-full">
              <p className="absolute font-['Aeonik',sans-serif] leading-4 left-3 not-italic text-[#8a90a3] text-xs top-0 tracking-[0.6px] uppercase">
                NAVIGATION
              </p>
            </div>
          )}
          <div className="flex flex-col gap-1 w-full">
            {modeItems.map((item) => {
              const isActive = isNavItemActive(item.url);
              const Icon = item.lucideIcon;
              const useLucideIcon =
                !item.icon ||
                iconErrors[item.title] ||
                item.title === "Shifts" ||
                item.title === "Payroll" ||
                item.title === "New Payroll" ||
                item.title === "Disabled Employees";

              return (
                <Link
                  key={item.title}
                  href={item.url}
                  onClick={() => {
                    if (isMobileViewport) closeMobileDrawer();
                  }}
                >
                  <div
                    className={cn(
                      "relative flex items-center rounded-[10px] transition-all duration-300",
                      displayCollapsed ? "h-10 w-10 mx-auto justify-center" : "h-10 w-full gap-3 px-3",
                      isActive && "shadow-[inset_0_0_10px_rgba(255,255,255,0.1)]",
                    )}
                  >
                    {isActive && (
                      <div
                        className="pointer-events-none absolute inset-0 rounded-[10px]"
                        style={{
                          padding: "1px",
                          background:
                            "linear-gradient(-45deg, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0.15) 25%, rgba(255,255,255,0.05) 50%, rgba(255,255,255,0.15) 75%, rgba(255,255,255,0.4) 100%)",
                          WebkitMask:
                            "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
                          WebkitMaskComposite: "xor",
                          mask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
                          maskComposite: "exclude",
                        }}
                      />
                    )}
                    <div className="relative z-10 flex h-4 w-4 shrink-0 items-center justify-center">
                      {useLucideIcon ? (
                        <Icon
                          className="h-4 w-4 shrink-0"
                          style={{
                            color: isActive ? "#76b4ff" : "#c3c8d9",
                            opacity: isActive ? 1 : 0.75,
                          }}
                        />
                      ) : (
                        <img
                          src={item.icon}
                          alt=""
                          className="h-4 w-4"
                          style={{
                            filter: isActive
                              ? "brightness(0) saturate(100%) invert(67%) sepia(99%) saturate(1352%) hue-rotate(189deg) brightness(101%) contrast(101%) drop-shadow(0px 0px 4px rgba(47, 140, 255, 0.8))"
                              : "brightness(0) saturate(100%) invert(100%)",
                            opacity: isActive ? 1 : 0.75,
                          }}
                          onError={() =>
                            setIconErrors((prev) => ({
                              ...prev,
                              [item.title]: true,
                            }))
                          }
                        />
                      )}
                    </div>
                    {!displayCollapsed && (
                      <p
                        className={cn(
                          "relative z-10 truncate font-['Aeonik',sans-serif] text-sm leading-5 not-italic",
                          isActive ? "text-[#f9faff]" : "text-[#c3c8d9]",
                        )}
                      >
                        {item.title}
                      </p>
                    )}
                  </div>
                </Link>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div
          className={`absolute left-0 py-4 bottom-0 transition-all duration-300 flex flex-col gap-3`}
          style={{
            width: `${sidebarWidth}px`,
            paddingLeft: displayCollapsed ? "0px" : "16px",
            paddingRight: displayCollapsed ? "0px" : "16px",
          }}
        >
          {canOpenSettings && (
            <Link
              href="/settings"
              onClick={() => {
                if (isMobileViewport) closeMobileDrawer();
              }}
            >
              <div
                className={`relative rounded-[10px] transition-all duration-300 ${displayCollapsed ? "h-10 w-10 mx-auto" : "h-10 w-full"}`}
              >
                <div
                  className={`absolute bg-transparent rounded-[10px] top-0 transition-all duration-300 ${displayCollapsed ? "h-10 w-10" : "h-10 left-0"}`}
                  style={{ width: displayCollapsed ? "40px" : "224px" }}
                />
                <div
                  className={`absolute flex items-center justify-center ${displayCollapsed ? "inset-0" : "left-3 top-3 w-4 h-4"}`}
                >
                  <Settings
                    className="w-4 h-4"
                    style={{
                      color: isNavItemActive("/settings") ? "#76b4ff" : "#c3c8d9",
                      opacity: isNavItemActive("/settings") ? 1 : 0.75,
                    }}
                  />
                </div>
                {!displayCollapsed && (
                  <div className="absolute h-5 left-10 top-2.5 w-[50.625px]">
                    <p
                      className={`absolute font-['Aeonik',sans-serif] leading-5 left-[25.5px] not-italic ${isNavItemActive("/settings") ? "text-[#f9faff]" : "text-[#c3c8d9]"} text-sm text-center top-[-1px] translate-x-[-50%]`}
                    >
                      Settings
                    </p>
                  </div>
                )}
              </div>
            </Link>
          )}
          <button
            onClick={async () => {
              try {
                await fetch("/api/logout", {
                  method: "POST",
                  credentials: "include",
                });
              } finally {
                window.location.href = "/";
              }
            }}
            className={`relative rounded-[10px] h-10 transition-all duration-300 hover:opacity-80 ${displayCollapsed ? "w-10 mx-auto" : "w-full"}`}
            data-testid="button-logout"
          >
            <div
              className={`absolute bg-transparent rounded-[10px] top-0 h-10 ${displayCollapsed ? "left-0 w-10" : "left-0 w-full"}`}
            />
            <div
              className={`absolute flex items-center justify-center ${displayCollapsed ? "inset-0" : "left-3 top-3 w-4 h-4"}`}
            >
              <LogOut
                className="w-4 h-4"
                style={{
                  filter: "brightness(0) saturate(100%) invert(100%)",
                  opacity: 0.75,
                }}
              />
            </div>
            {!displayCollapsed && (
              <div className="absolute h-5 left-10 top-2.5 w-[48px]">
                <p className="absolute font-['Aeonik',sans-serif] leading-5 left-[24px] not-italic text-[#c3c8d9] text-sm text-center top-[-1px] translate-x-[-50%]">
                  Logout
                </p>
              </div>
            )}
          </button>
          {displayCollapsed ? (
            <div className="relative w-12 h-12 mx-auto">
              <img
                src={APP_LOGO}
                alt="StaffSynth Logo"
                className="w-full h-full object-contain drop-shadow-[0px_0px_16px_rgba(47,140,255,0.3)]"
                onError={(e) => {
                  (e.target as HTMLImageElement).style.display = "none";
                }}
              />
            </div>
          ) : (
            <div className="h-6 relative w-full">
              <p className="absolute font-['Aeonik',sans-serif] leading-4 left-0 not-italic text-[#8a90a3] text-[12px] top-0">
                © 2025 StaffSynth
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
    </div>
    </>
  );
}
