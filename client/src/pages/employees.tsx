import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Plus, Search, Edit, Trash2, Mail, Phone, RefreshCw, X, UserRoundCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogClose,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DeleteConfirmDialog } from "@/components/delete-confirm-dialog";
import { EmployeeForm } from "@/components/employee-form";
import { EmployeeDetailsDialog } from "@/components/employee-details-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import type { EmployeeWithDepartment, EntityId } from "@/types";
import { usePermissions } from "@/hooks/usePermissions";
import {
  assignReportingManager,
  employeeDisplayName,
  type ReportingEmployee,
} from "@/lib/reporting-hierarchy";
import {
  getEmployeeStatusBadgeStyles,
  getEmployeeStatusLabel,
} from "@/lib/employee-status-styles";

type EmployeeRow = EmployeeWithDepartment & {
  reportingManagerId?: string | null;
  reportingManager?: ReportingEmployee | null;
};

export default function Employees() {
  const [location] = useLocation();
  const [searchTerm, setSearchTerm] = useState("");
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<EmployeeWithDepartment | null>(null);
  const [deletingEmployee, setDeletingEmployee] = useState<EmployeeWithDepartment | null>(null);
  const [viewingEmployee, setViewingEmployee] = useState<EmployeeWithDepartment | null>(null);
  const [addingToDeviceEmployee, setAddingToDeviceEmployee] = useState<EmployeeWithDepartment | null>(null);
  const [managingEmployee, setManagingEmployee] = useState<EmployeeRow | null>(null);
  const [selectedReportingManagerId, setSelectedReportingManagerId] = useState("__none");
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>("");
  const { toast } = useToast();
  
  const { hasPermission, hasAnyPermission } = usePermissions();
  const canCreateEmployee = hasPermission("employees", "create");
  const canEditEmployee = hasPermission("employees", "edit");
  const canDeleteEmployee = hasPermission("employees", "delete");
  const canSyncEmployees = hasPermission("employees", "edit");
  const canManageDeviceUsers = hasAnyPermission(["biometric_devices:edit", "biometric_devices:manage"]);
  
  const { data: employees, isLoading } = useQuery<EmployeeWithDepartment[]>({
    queryKey: ["/api/employees"],
  });
  const employeeRows = (employees ?? []) as unknown as EmployeeRow[];

  // Fetch biometric devices
  const { data: devices = [] } = useQuery<any[]>({
    queryKey: ["/api/biometric-devices"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/biometric-devices");
      if (!res.ok) return [];
      return await res.json();
    },
  });

  // Filter devices that support direct connection (not push mode)
  const availableDevices = devices.filter(d => d.isActive && (d.pushMode === 'none' || !d.pushMode));

  // Check if we should open employee details from URL parameter
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const viewEmployeeId = params.get("view");
    
    if (viewEmployeeId && employees) {
      const employee = employees.find(emp => emp.id === parseInt(viewEmployeeId));
      if (employee) {
        setViewingEmployee(employee);
      }
    }
  }, [location, employees]);

  useEffect(() => {
    if (!managingEmployee) {
      setSelectedReportingManagerId("__none");
      return;
    }
    setSelectedReportingManagerId(managingEmployee.reportingManagerId || "__none");
  }, [managingEmployee]);

  const deleteMutation = useMutation({
    mutationFn: async (id: EntityId) => {
      await apiRequest("DELETE", `/api/employees/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      queryClient.invalidateQueries({ queryKey: ["/api/stats"] });
      toast({
        title: "Success",
        description: "Employee deleted successfully",
      });
      setDeletingEmployee(null);
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to delete employee",
        variant: "destructive",
      });
    },
  });

  const assignManagerMutation = useMutation({
    mutationFn: async ({
      employeeId,
      reportingManagerId,
    }: {
      employeeId: string;
      reportingManagerId: string | null;
    }) => assignReportingManager(employeeId, reportingManagerId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      queryClient.invalidateQueries({ queryKey: ["/api/employees/org-tree"] });
      queryClient.invalidateQueries({ queryKey: ["/api/employees/me/direct-reports"] });
      toast({
        title: "Success",
        description: "Reporting manager updated successfully",
      });
      setManagingEmployee(null);
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to update reporting manager",
        variant: "destructive",
      });
    },
  });

  // Sync employees from device
  const syncFromDeviceMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/employees/sync-from-device");
      if (!res.ok) throw new Error("Sync failed");
      return await res.json();
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      toast({
        title: "Sync Completed",
        description: result.message || `Created: ${result.created}, Updated: ${result.updated}, Skipped: ${result.skipped}`,
      });
    },
    onError: (error: any) => {
      toast({
        title: "Sync Failed",
        description: error.message || "Failed to sync employees from device",
        variant: "destructive",
      });
    },
  });

  // Add employee to device
  const addToDeviceMutation = useMutation({
    mutationFn: async ({ employeeId, deviceId }: { employeeId: EntityId; deviceId: number }) => {
      const employee = employees?.find(e => e.id === employeeId);
      if (!employee) throw new Error("Employee not found");

      // Use employeeId as biometric ID if no biometricId exists
      const biometricId = employee.biometricId || employee.employeeId.replace(/\D/g, '');
      const name = `${employee.firstName} ${employee.lastName}`.trim();

      const res = await apiRequest("POST", "/api/device/user/add", {
        userId: biometricId,
        name,
        employeeId: employee.id,
        deviceId,
      });
      
      if (!res.ok) {
        const errorData = await res.json();
        throw new Error(errorData.error || errorData.message || "Failed to add employee to device");
      }
      
      return await res.json();
    },
    onSuccess: (result, variables) => {
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      if (result.alreadyExists) {
        toast({
          title: "Already in Device",
          description: result.message,
          variant: "default",
        });
      } else {
        toast({
          title: "Success",
          description: "Employee added to device successfully",
        });
      }
      setAddingToDeviceEmployee(null);
      setSelectedDeviceId("");
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to add employee to device",
        variant: "destructive",
      });
    },
  });

  const filteredEmployees = employeeRows.filter((emp) => {
    const searchLower = searchTerm.toLowerCase();
    return (
      emp.firstName.toLowerCase().includes(searchLower) ||
      emp.lastName.toLowerCase().includes(searchLower) ||
      (emp.email || "").toLowerCase().includes(searchLower) ||
      emp.employeeId.toLowerCase().includes(searchLower)
    );
  });

  // Calculate total salary for display
  const calculateTotalSalary = (employee: EmployeeWithDepartment) => {
    return (Number(employee.basicSalary) || 0) + (Number(employee.medicalAllowance) || 0) + (Number(employee.transportationAllowance) || 0);
  };

  return (
    <div className="relative w-full" style={{ fontFamily: "'Aeonik', sans-serif" }}>
      {/* Main Container */}
      <div className="relative bg-[rgba(8,13,31,0.6)] rounded-[16px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] overflow-hidden px-[25px]">
        {/* Background blur effects */}
        <div className="absolute bg-[rgba(178,76,255,0.1)] blur-[100px] filter left-[-179px] rounded-full w-[461px] h-[461px] top-[116px]" />
        
        {/* Header Section */}
        <div className="relative px-2 pt-4 pb-4">
          {/* Title */}
          <h2 className="text-[16px] leading-[24px] text-[#f9faff] mb-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            Employee Directory
          </h2>
          
          {/* Search and Buttons Row */}
          <div className="flex items-center justify-between gap-4">
            {/* Search Bar */}
            <div className="relative bg-[rgba(14,22,42,0.6)] h-[36px] rounded-[10px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] flex-1 max-w-[827px]">
              <div className="absolute left-[15px] top-1/2 -translate-y-1/2 w-5 h-5">
                <Search className="w-5 h-5 text-[rgba(195,200,217,0.5)]" />
              </div>
              <Input
                placeholder="Search Employees..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="absolute inset-0 bg-transparent border-0 pl-[45px] pr-4 text-[14px] text-[rgba(195,200,217,0.5)] placeholder:text-[rgba(195,200,217,0.5)] focus-visible:ring-0 focus-visible:ring-offset-0"
                data-testid="input-search-employees"
                style={{ fontFamily: "'Aeonik', sans-serif" }}
              />
            </div>
            
            {/* Action Buttons */}
            {(canCreateEmployee || canSyncEmployees) && (
              <div className="flex items-center gap-2 h-[36px]">
                {canSyncEmployees && (
                  <PurpleLiquidButton
                    onClick={() => syncFromDeviceMutation.mutate()}
                    disabled={syncFromDeviceMutation.isPending || availableDevices.length === 0}
                    data-testid="button-sync-from-device"
                    icon={RefreshCw}
                    iconSize={16}
                  >
                    {syncFromDeviceMutation.isPending ? "Syncing..." : "Sync from Device"}
                  </PurpleLiquidButton>
                )}
                {canCreateEmployee && (
                <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
                  <DialogTrigger asChild>
                    <PurpleLiquidButton
                      data-testid="button-add-employee"
                      icon={Plus}
                      iconSize={20}
                    >
                      Add Employee
                    </PurpleLiquidButton>
                  </DialogTrigger>
                  <DialogContent className="max-w-[720px] h-[90vh] p-0 bg-transparent border-0 shadow-none [&>button]:hidden overflow-hidden">
                    <div className="relative bg-gradient-to-b from-[rgba(5,8,20,0)] to-[#050814] to-[59.679%] w-[720px] h-[90vh] rounded-[14px] overflow-hidden flex flex-col">
                      <div className="absolute bg-[rgba(8,13,31,0.6)] h-full w-full rounded-[14px]" />
                      <DialogClose className="absolute right-5 top-5 w-6 h-6 flex items-center justify-center text-[#c3c8d9] hover:text-[#f9faff] transition-colors z-10">
                        <X className="w-6 h-6" />
                      </DialogClose>
                      <div className="relative flex-1 w-full overflow-y-auto min-h-0">
                        <div className="relative w-[720px] min-h-[1224px] pb-4">
                          <div className="absolute flex flex-col gap-1 left-[32px] top-[24px] w-[656px]">
                            <h2 className="text-2xl font-medium text-[#f9faff] leading-8" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                              {editingEmployee ? "Edit Employee" : "Add New Employees"}
                            </h2>
                            <p className="text-sm text-[#c3c8d9] leading-6" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                              Create a new employee record in the system
                            </p>
                          </div>
                          <EmployeeForm 
                            employee={editingEmployee || undefined} 
                            onSuccess={() => {
                              setIsCreateOpen(false);
                              setEditingEmployee(null);
                            }} 
                          />
                        </div>
                      </div>
                      <div className="absolute bg-[rgba(47,140,255,0.1)] blur-[100px] filter right-[-24px] rounded-[33554400px] size-[256px] top-[580px] pointer-events-none" />
                    </div>
                  </DialogContent>
                </Dialog>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Table Container */}
        <div className="relative px-2 pb-6">
          <div className="relative rounded-[14px] overflow-hidden min-h-[693px]">
            {isLoading ? (
              <div className="space-y-3 p-6">
                {[...Array(5)].map((_, i) => (
                  <Skeleton key={i} className="h-11 w-full" />
                ))}
              </div>
            ) : filteredEmployees && filteredEmployees.length > 0 ? (
              <>
                {/* Table Header */}
                <div className="relative bg-[#080d1f] h-[64px] overflow-hidden rounded-t-[14px]">
                  <div className="absolute inset-0 bg-[rgba(14,22,42,0.6)]" />
                  <div className="absolute bg-[rgba(178,76,255,0.4)] blur-[100px] filter left-[-19px] rounded-[10px] w-[137px] h-[137px] top-[55.5px]" />
                  <div className="absolute bg-[rgba(47,140,255,0.4)] blur-[100px] filter h-[92px] left-[806px] rounded-[10px] top-[-74px] w-[376px]" />
                  <div className="relative flex items-center h-full px-[20px] gap-4">
                    <p className="text-[16px] leading-[24px] text-[#c3c8d9] font-medium flex-[1] min-w-0" style={{ fontFamily: "'Aeonik', sans-serif" }}>ID</p>
                    <p className="text-[16px] leading-[24px] text-[#c3c8d9] font-medium flex-[2] min-w-0" style={{ fontFamily: "'Aeonik', sans-serif" }}>Employee</p>
                    <p className="text-[16px] leading-[24px] text-[#c3c8d9] font-medium flex-[1.5] min-w-0" style={{ fontFamily: "'Aeonik', sans-serif" }}>Contact</p>
                    <p className="text-[16px] leading-[24px] text-[#c3c8d9] font-medium flex-[1.5] min-w-0" style={{ fontFamily: "'Aeonik', sans-serif" }}>Department</p>
                    <p className="text-[16px] leading-[24px] text-[#c3c8d9] font-medium flex-[1.2] min-w-0" style={{ fontFamily: "'Aeonik', sans-serif" }}>Shift</p>
                    <p className="text-[16px] leading-[24px] text-[#c3c8d9] font-medium flex-[1] min-w-0" style={{ fontFamily: "'Aeonik', sans-serif" }}>Salary Type</p>
                    <p className="text-[16px] leading-[24px] text-[#c3c8d9] font-medium flex-[1.5] min-w-0" style={{ fontFamily: "'Aeonik', sans-serif" }}>Total salary</p>
                    <p className="text-[16px] leading-[24px] text-[#c3c8d9] font-medium flex-[1.4] min-w-0" style={{ fontFamily: "'Aeonik', sans-serif" }}>Manager</p>
                    <p className="text-[16px] leading-[24px] text-[#c3c8d9] font-medium flex-[1] min-w-0" style={{ fontFamily: "'Aeonik', sans-serif" }}>Status</p>
                    <p className="text-[16px] leading-[24px] text-[#c3c8d9] font-medium flex-[0.8] min-w-0 text-right" style={{ fontFamily: "'Aeonik', sans-serif" }}>Actions</p>
                  </div>
                </div>

                {/* Table Body */}
                <div className="relative max-h-[600px] overflow-y-auto">
                  {filteredEmployees.map((employee, index) => {
                    const isAlternate = index % 2 === 1;
                    return (
                      <div
                        key={employee.id}
                        className={`relative h-[44px] overflow-hidden flex items-center px-[20px] gap-4 ${isAlternate ? 'bg-[rgba(20,27,43,0.7)]' : 'bg-[rgba(38,52,83,0.7)]'}`}
                        data-testid={`row-employee-${employee.id}`}
                      >

                         {/* ID Column */}
                        <p className="text-[14px] leading-[24px] text-[#f9faff] truncate flex-[1] min-w-0" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          {employee.employeeId}
                        </p>

                        
                        {/* Employee Column */}
                        <div className="flex items-center gap-3 flex-[2] min-w-0">
                          <div className="w-[30px] h-[30px] rounded-full bg-white overflow-hidden flex-shrink-0">
                            {employee.photoUrl ? (
                              <img
                                src={employee.photoUrl.startsWith("data:") || employee.photoUrl.startsWith("http")
                                  ? employee.photoUrl
                                  : employee.photoUrl.startsWith("/")
                                    ? employee.photoUrl
                                    : `/uploads/${employee.photoUrl}`}
                                alt={`${employee.firstName} ${employee.lastName}`}
                                className="w-full h-full object-cover"
                                onError={(e) => {
                                  const target = e.target as HTMLImageElement;
                                  target.style.display = 'none';
                                }}
                              />
                            ) : null}
                            {!employee.photoUrl && (
                              <div className="w-full h-full bg-gradient-to-br from-[#2f8cff] to-[#b24cff] flex items-center justify-center text-white text-xs font-semibold" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                                {`${employee.firstName?.[0] ?? ""}${employee.lastName?.[0] ?? ""}` || "EE"}
                              </div>
                            )}
                          </div>
                          <button
                            onClick={() => setViewingEmployee(employee)}
                            className="text-[14px] leading-[24px] text-[#f9faff] hover:text-[#c3c8d9] transition-colors text-left truncate flex-1 min-w-0"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          >
                            {employee.firstName} {employee.lastName}
                          </button>
                        </div>

                        {/* Contact Column */}
                        <div className="flex-[1.5] min-w-0" style={{ lineHeight: '1.6' }}>
                          <div className="flex items-center gap-2 mb-1">
                            <Mail className="w-3 h-3 text-[#c3c8d9] flex-shrink-0" />
                            <p className="text-[10px] text-[#c3c8d9] truncate flex-1 min-w-0" style={{ fontFamily: "'Aeonik', sans-serif", lineHeight: '1.6' }}>
                              {employee.email}
                            </p>
                          </div>
                          {employee.phone && (
                            <div className="flex items-center gap-2">
                              <Phone className="w-3 h-3 text-[#c3c8d9] flex-shrink-0" />
                              <p className="text-[10px] text-[#c3c8d9] truncate flex-1 min-w-0" style={{ fontFamily: "'Aeonik', sans-serif", lineHeight: '1.6' }}>
                                {employee.phone}
                              </p>
                            </div>
                          )}
                        </div>

                        {/* Department Column */}
                        <p className="text-[14px] leading-[24px] text-[#f9faff] truncate flex-[1.5] min-w-0" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          {employee.department?.name || "N/A"}
                        </p>

                        {/* Shift Column */}
                        <p className="text-[14px] leading-[24px] text-[#f9faff] truncate flex-[1.2] min-w-0" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          {employee.shift?.name || "N/A"}
                        </p>

                        {/* Salary Type Column */}
                        <p className="text-[14px] leading-[24px] text-[#f9faff] truncate flex-[1] min-w-0" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          {employee.salaryType === "monthly" ? "Monthly" : employee.salaryType === "hourly" ? "Hourly" : "Monthly"}
                        </p>

                        {/* Total Salary Column */}
                        <div className="flex-[1.5] min-w-0" style={{ lineHeight: '1.6' }}>
                          <div className="flex flex-col" style={{ lineHeight: '1.6' }}>
                            <span className="text-[14px] text-[#f9faff] font-semibold truncate" style={{ fontFamily: "'Aeonik', sans-serif", lineHeight: '1.6' }}>
                              {employee.currency} {calculateTotalSalary(employee).toLocaleString()}
                            </span>
                            <span className="text-[10px] text-[#c3c8d9] truncate" style={{ fontFamily: "'Aeonik', sans-serif", lineHeight: '1.6' }}>
                              {employee.salaryType === "monthly" ? "monthly" : "estimated"}
                            </span>
                          </div>
                        </div>

                        {/* Manager Column */}
                        <div className="flex-[1.4] min-w-0">
                          <p className="text-[14px] leading-[20px] text-[#f9faff] truncate" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                            {employee.reportingManager ? employeeDisplayName(employee.reportingManager) : "Unassigned"}
                          </p>
                          {employee.reportingManager?.employeeId && (
                            <p className="text-[10px] leading-[16px] text-[#8a90a3] truncate" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                              {employee.reportingManager.employeeId}
                            </p>
                          )}
                        </div>

                        {/* Status Column */}
                        <div className="flex-[1] min-w-0 flex items-center">
                          {(() => {
                            const statusStyles = getEmployeeStatusBadgeStyles(employee.status);
                            return (
                          <div className="relative h-[30px] overflow-hidden rounded-full bg-transparent shadow-[inset_0_0_10px_rgba(255,255,255,0.1)]">
                            {/* 45-degree static light sweep on border only */}
                            <div 
                              className="absolute inset-0 rounded-full"
                              style={{
                                padding: '1px',
                                background: 'linear-gradient(-45deg, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0.15) 25%, rgba(255,255,255,0.05) 50%, rgba(255,255,255,0.15) 75%, rgba(255,255,255,0.4) 100%)',
                                WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                                WebkitMaskComposite: 'xor',
                                mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                                maskComposite: 'exclude',
                                pointerEvents: 'none'
                              }}
                            />
                            <div className={`absolute inset-0 ${statusStyles.blur} blur-lg opacity-[0.857] rounded-full`} />
                            <div className={`relative ${statusStyles.bg} flex items-center justify-center px-[15px] h-full rounded-full whitespace-nowrap z-10`}>
                              <p className={`text-[12px] leading-[16px] ${statusStyles.text}`} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                                {getEmployeeStatusLabel(employee.status)}
                              </p>
                            </div>
                          </div>
                            );
                          })()}
                        </div>

                        {/* Actions Column */}
                        <div className="flex-[0.8] min-w-0 flex items-center justify-end gap-2">
                          {canEditEmployee && (
                            <button
                              onClick={() => setEditingEmployee(employee)}
                              data-testid={`button-edit-${employee.id}`}
                              className="relative w-[30px] h-[30px] rounded-full bg-transparent overflow-hidden shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] transition hover:opacity-90"
                            >
                              {/* 45-degree static light sweep on border only */}
                              <div 
                                className="absolute inset-0 rounded-full"
                                style={{
                                  padding: '1px',
                                  background: 'linear-gradient(-45deg, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0.15) 25%, rgba(255,255,255,0.05) 50%, rgba(255,255,255,0.15) 75%, rgba(255,255,255,0.4) 100%)',
                                  WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                                  WebkitMaskComposite: 'xor',
                                  mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                                  maskComposite: 'exclude',
                                  pointerEvents: 'none'
                                }}
                              />
                              <Edit className="relative z-10 h-4 w-4 text-[#c3c8d9] m-auto" />
                            </button>
                          )}
                          {canEditEmployee && (
                            <button
                              onClick={() => setManagingEmployee(employee)}
                              data-testid={`button-assign-manager-${employee.id}`}
                              className="relative w-[30px] h-[30px] rounded-full bg-transparent overflow-hidden shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] transition hover:opacity-90"
                              title="Assign reporting manager"
                            >
                              <div 
                                className="absolute inset-0 rounded-full"
                                style={{
                                  padding: '1px',
                                  background: 'linear-gradient(-45deg, rgba(47,140,255,0.55) 0%, rgba(47,140,255,0.15) 35%, rgba(178,76,255,0.15) 65%, rgba(178,76,255,0.55) 100%)',
                                  WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                                  WebkitMaskComposite: 'xor',
                                  mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                                  maskComposite: 'exclude',
                                  pointerEvents: 'none'
                                }}
                              />
                              <UserRoundCheck className="relative z-10 h-4 w-4 text-[#8fc4ff] m-auto" />
                            </button>
                          )}
                          {canDeleteEmployee && (
                            <button
                              onClick={() => setDeletingEmployee(employee)}
                              data-testid={`button-delete-${employee.id}`}
                              className="relative w-[30px] h-[30px] rounded-full bg-transparent overflow-hidden shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] transition hover:opacity-90"
                            >
                              {/* 45-degree static light sweep on border only */}
                              <div 
                                className="absolute inset-0 rounded-full"
                                style={{
                                  padding: '1px',
                                  background: 'linear-gradient(-45deg, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0.15) 25%, rgba(255,255,255,0.05) 50%, rgba(255,255,255,0.15) 75%, rgba(255,255,255,0.4) 100%)',
                                  WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                                  WebkitMaskComposite: 'xor',
                                  mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                                  maskComposite: 'exclude',
                                  pointerEvents: 'none'
                                }}
                              />
                              <Trash2 className="relative z-10 h-4 w-4 text-[#ff3e7a] m-auto" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="text-center py-12">
                <div className="w-16 h-16 rounded-full bg-muted mx-auto mb-4 flex items-center justify-center">
                  <Search className="h-8 w-8 text-muted-foreground" />
                </div>
                <p className="text-sm text-muted-foreground" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {searchTerm ? "No employees found" : "No employees yet"}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Reporting Manager Dialog */}
      {managingEmployee && (
        <Dialog open={!!managingEmployee} onOpenChange={(open) => !open && setManagingEmployee(null)}>
          <DialogContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
            <DialogHeader>
              <DialogTitle className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Assign Reporting Manager
              </DialogTitle>
              <DialogDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Choose the manager for {managingEmployee.firstName} {managingEmployee.lastName}.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="rounded-[12px] border border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.55)] p-4">
                <p className="text-sm text-[#8a90a3]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Current manager
                </p>
                <p className="mt-1 text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {managingEmployee.reportingManager
                    ? employeeDisplayName(managingEmployee.reportingManager)
                    : "Unassigned"}
                </p>
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Reporting Manager
                </label>
                <Select value={selectedReportingManagerId} onValueChange={setSelectedReportingManagerId}>
                  <SelectTrigger className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]">
                    <SelectValue placeholder="Select a reporting manager" />
                  </SelectTrigger>
                  <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                    <SelectItem value="__none" className="text-[#f9faff] hover:bg-[rgba(38,52,83,0.3)]">
                      No manager
                    </SelectItem>
                    {employeeRows
                      .filter((employee) => employee.id !== managingEmployee.id && employee.status === "active")
                      .map((employee) => (
                        <SelectItem
                          key={employee.id}
                          value={String(employee.id)}
                          className="text-[#f9faff] hover:bg-[rgba(38,52,83,0.3)]"
                        >
                          {employee.firstName} {employee.lastName} · {employee.employeeId}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-[#8a90a3]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  Circular and cross-tenant assignments are validated by the backend.
                </p>
              </div>

              <div className="flex justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={() => setManagingEmployee(null)}
                  className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)] h-[36px]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                >
                  Cancel
                </Button>
                <PurpleLiquidButton
                  onClick={() => {
                    assignManagerMutation.mutate({
                      employeeId: String(managingEmployee.id),
                      reportingManagerId:
                        selectedReportingManagerId === "__none"
                          ? null
                          : selectedReportingManagerId,
                    });
                  }}
                  disabled={assignManagerMutation.isPending}
                  height={36}
                >
                  {assignManagerMutation.isPending ? "Saving..." : "Save Manager"}
                </PurpleLiquidButton>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* Add Employee to Device Dialog */}
      {addingToDeviceEmployee && (
        <Dialog open={!!addingToDeviceEmployee} onOpenChange={(open) => !open && setAddingToDeviceEmployee(null)}>
          <DialogContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
            <DialogHeader>
              <DialogTitle className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Add Employee to Device</DialogTitle>
              <DialogDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Select a device to add {addingToDeviceEmployee.firstName} {addingToDeviceEmployee.lastName} to
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              {availableDevices.length === 0 ? (
                <p className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  No active devices available for direct connection. Please configure a device first.
                </p>
              ) : (
                <>
                  <div className="space-y-2">
                    <label className="text-sm font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Select Device *</label>
                    <Select value={selectedDeviceId} onValueChange={setSelectedDeviceId}>
                      <SelectTrigger className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff]">
                        <SelectValue placeholder="Choose a device" />
                      </SelectTrigger>
                      <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
                        {availableDevices.map((device) => (
                          <SelectItem key={device.id} value={device.id.toString()} className="text-[#f9faff] hover:bg-[rgba(38,52,83,0.3)]">
                            {device.deviceName} ({device.ipAddress}:{device.port})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button
                      variant="outline"
                      onClick={() => {
                        setAddingToDeviceEmployee(null);
                        setSelectedDeviceId("");
                      }}
                      className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)] h-[36px]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      Cancel
                    </Button>
                    <PurpleLiquidButton
                      onClick={() => {
                        if (!selectedDeviceId) {
                          toast({
                            title: "Error",
                            description: "Please select a device",
                            variant: "destructive",
                          });
                          return;
                        }
                        addToDeviceMutation.mutate({
                          employeeId: addingToDeviceEmployee.id,
                          deviceId: parseInt(selectedDeviceId, 10),
                        });
                      }}
                      disabled={addToDeviceMutation.isPending || !selectedDeviceId}
                      height={36}
                    >
                      {addToDeviceMutation.isPending ? "Adding..." : "Add to Device"}
                    </PurpleLiquidButton>
                  </div>
                </>
              )}
            </div>
          </DialogContent>
        </Dialog>
      )}

      {editingEmployee && (
        <Dialog open={!!editingEmployee} onOpenChange={() => setEditingEmployee(null)}>
          <DialogContent className="max-w-[720px] h-[90vh] p-0 bg-transparent border-0 shadow-none [&>button]:hidden overflow-hidden">
            <div className="relative bg-gradient-to-b from-[rgba(5,8,20,0)] to-[#050814] to-[59.679%] w-[720px] h-[90vh] rounded-[14px] overflow-hidden flex flex-col">
              <div className="absolute bg-[rgba(8,13,31,0.6)] h-full w-full rounded-[14px]" />
              <DialogClose className="absolute right-5 top-5 w-6 h-6 flex items-center justify-center text-[#c3c8d9] hover:text-[#f9faff] transition-colors z-10">
                <X className="w-6 h-6" />
              </DialogClose>
              <div className="relative flex-1 w-full overflow-y-auto min-h-0">
                <div className="relative w-[720px] min-h-[1224px] pb-4">
                  <div className="absolute flex flex-col gap-1 left-[32px] top-[24px] w-[656px]">
                    <h2 className="text-2xl font-medium text-[#f9faff] leading-8" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      Edit Employee
                    </h2>
                    <p className="text-sm text-[#c3c8d9] leading-6" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      Update employee information
                    </p>
                  </div>
                  <EmployeeForm
                    employee={editingEmployee}
                    onSuccess={() => setEditingEmployee(null)}
                  />
                </div>
              </div>
              <div className="absolute bg-[rgba(47,140,255,0.1)] blur-[100px] filter right-[-24px] rounded-[33554400px] size-[256px] top-[580px] pointer-events-none" />
            </div>
          </DialogContent>
        </Dialog>
      )}

      <DeleteConfirmDialog
        open={!!deletingEmployee}
        onOpenChange={(open) => !open && setDeletingEmployee(null)}
        onConfirm={() => {
          if (deletingEmployee) {
            deleteMutation.mutate(deletingEmployee.id);
          }
        }}
        title="Delete Employee"
        description={deletingEmployee ? `Are you sure you want to delete "${deletingEmployee.firstName} ${deletingEmployee.lastName}"? This will permanently delete the employee and all associated attendance records. This action cannot be undone.` : ""}
        itemName={deletingEmployee ? `${deletingEmployee.firstName} ${deletingEmployee.lastName}` : undefined}
      />

      {/* Employee Details Dialog */}
      <EmployeeDetailsDialog
        employee={viewingEmployee}
        open={!!viewingEmployee}
        onOpenChange={(open) => !open && setViewingEmployee(null)}
      />
    </div>
  );
}