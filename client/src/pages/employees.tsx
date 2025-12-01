import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Plus, Search, Edit, Trash2, Mail, Phone, DollarSign, Download, Fingerprint } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { EmployeeForm } from "@/components/employee-form";
import { EmployeeDetailsDialog } from "@/components/employee-details-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import type { EmployeeWithDepartment } from "@shared/schema";

export default function Employees() {
  const [location] = useLocation();
  const [searchTerm, setSearchTerm] = useState("");
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<EmployeeWithDepartment | null>(null);
  const [deletingEmployee, setDeletingEmployee] = useState<EmployeeWithDepartment | null>(null);
  const [viewingEmployee, setViewingEmployee] = useState<EmployeeWithDepartment | null>(null);
  const [addingToDeviceEmployee, setAddingToDeviceEmployee] = useState<EmployeeWithDepartment | null>(null);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>("");
  const { toast } = useToast();
  
  // Check user role and permissions
  const { data: currentUser } = useQuery<any>({
    queryKey: ["/api/auth/user"],
  });
  
  // Fetch user permissions (includes custom role permissions)
  const { data: userPermissions = [] } = useQuery<string[]>({
    queryKey: ["/api/user/permissions"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/user/permissions");
      if (!res.ok) return [];
      return await res.json();
    },
    enabled: !!currentUser,
  });
  
  const normalizedRole = currentUser?.role?.toLowerCase().replace(/[\s-]/g, "_");
  const isAdmin = normalizedRole === "admin" || normalizedRole === "super_admin";
  
  // Check if user has employee management permissions (from custom roles or legacy admin)
  const canCreateEmployee = isAdmin || userPermissions.includes("employees:create");
  const canEditEmployee = isAdmin || userPermissions.includes("employees:edit");
  const canDeleteEmployee = isAdmin || userPermissions.includes("employees:delete");
  
  const { data: employees, isLoading } = useQuery<EmployeeWithDepartment[]>({
    queryKey: ["/api/employees"],
  });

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

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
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
    mutationFn: async ({ employeeId, deviceId }: { employeeId: number; deviceId: number }) => {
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

  const filteredEmployees = employees?.filter((emp) => {
    const searchLower = searchTerm.toLowerCase();
    return (
      emp.firstName.toLowerCase().includes(searchLower) ||
      emp.lastName.toLowerCase().includes(searchLower) ||
      emp.email.toLowerCase().includes(searchLower) ||
      emp.employeeId.toLowerCase().includes(searchLower)
    );
  });

  // Calculate total salary for display
  const calculateTotalSalary = (employee: EmployeeWithDepartment) => {
    return (Number(employee.basicSalary) || 0) + (Number(employee.medicalAllowance) || 0) + (Number(employee.transportationAllowance) || 0);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-semibold text-foreground" data-testid="heading-employees">
            Employees
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Manage your workforce and employee information
          </p>
        </div>
        {canCreateEmployee ? (
          <div className="flex items-center gap-2">
            {isAdmin && (
              <Button
                variant="outline"
                onClick={() => syncFromDeviceMutation.mutate()}
                disabled={syncFromDeviceMutation.isPending || availableDevices.length === 0}
                data-testid="button-sync-from-device"
              >
                <Download className="w-4 h-4 mr-2" />
                {syncFromDeviceMutation.isPending ? "Syncing..." : "Sync from Device"}
              </Button>
            )}
            <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
              <DialogTrigger asChild>
                <Button data-testid="button-add-employee">
                  <Plus className="w-4 h-4 mr-2" />
                  Add Employee
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle>Add New Employee</DialogTitle>
                  <DialogDescription>
                    Create a new employee record in the system
                  </DialogDescription>
                </DialogHeader>
                <EmployeeForm onSuccess={() => setIsCreateOpen(false)} />
              </DialogContent>
            </Dialog>
          </div>
        ) : null}
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-4">
            <CardTitle className="text-lg font-semibold">Employee Directory</CardTitle>
            <div className="relative w-full max-w-sm">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search employees..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-10"
                data-testid="input-search-employees"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-3">
              {[...Array(5)].map((_, i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : filteredEmployees && filteredEmployees.length > 0 ? (
            <div className="rounded-lg border border-border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-xs font-semibold uppercase tracking-wide">Employee</TableHead>
                    <TableHead className="text-xs font-semibold uppercase tracking-wide">ID</TableHead>
                    <TableHead className="text-xs font-semibold uppercase tracking-wide">Contact</TableHead>
                    <TableHead className="text-xs font-semibold uppercase tracking-wide">Department</TableHead>
                    <TableHead className="text-xs font-semibold uppercase tracking-wide">Salary Type</TableHead>
                    <TableHead className="text-xs font-semibold uppercase tracking-wide">Total Salary</TableHead>
                    <TableHead className="text-xs font-semibold uppercase tracking-wide">Status</TableHead>
                    <TableHead className="text-xs font-semibold uppercase tracking-wide text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredEmployees.map((employee) => (
                    <TableRow key={employee.id} data-testid={`row-employee-${employee.id}`}>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <Avatar className="h-10 w-10 flex-shrink-0">
                            {employee.photoUrl ? (
                              <AvatarImage 
                                src={employee.photoUrl.startsWith("data:") || employee.photoUrl.startsWith("http") 
                                  ? employee.photoUrl 
                                  : employee.photoUrl.startsWith("/") 
                                    ? employee.photoUrl 
                                    : `/uploads/${employee.photoUrl}`} 
                                alt={`${employee.firstName} ${employee.lastName}`}
                                className="object-cover"
                              />
                            ) : (
                              <AvatarFallback className="text-xs font-semibold uppercase flex items-center justify-center">
                                {`${employee.firstName?.[0] ?? ""}${employee.lastName?.[0] ?? ""}` || "EE"}
                              </AvatarFallback>
                            )}
                          </Avatar>
                          <div>
                            <button
                              onClick={() => setViewingEmployee(employee)}
                              className="text-sm font-medium text-foreground hover:text-primary transition-colors text-left"
                            >
                              {employee.firstName} {employee.lastName}
                            </button>
                            <p className="text-xs text-muted-foreground">{employee.position || "N/A"}</p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <span className="text-sm font-mono text-foreground">{employee.employeeId}</span>
                      </TableCell>
                      <TableCell>
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 text-xs text-muted-foreground">
                            <Mail className="h-3 w-3" />
                            <span>{employee.email}</span>
                          </div>
                          {employee.phone && (
                            <div className="flex items-center gap-2 text-xs text-muted-foreground">
                              <Phone className="h-3 w-3" />
                              <span>{employee.phone}</span>
                            </div>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <span className="text-sm text-foreground">
                          {employee.department?.name || "N/A"}
                        </span>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-1">
                          <Badge variant="outline" className="text-xs w-fit">
                            {employee.salaryType || "monthly"}
                          </Badge>
                          {employee.salaryType === "hourly" && employee.hourlyRate && (
                            <span className="text-xs text-muted-foreground">
                              {employee.currency} {employee.hourlyRate}/hr
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <DollarSign className="h-3 w-3 text-green-600" />
                          <div className="flex flex-col">
                            <span className="text-sm font-semibold text-foreground">
                              {employee.currency} {calculateTotalSalary(employee).toLocaleString()}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {employee.salaryType === "monthly" ? "monthly" : "estimated"}
                            </span>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            employee.status === "active"
                              ? "default"
                              : employee.status === "on_leave"
                              ? "secondary"
                              : "outline"
                          }
                        >
                          {employee.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        {(canEditEmployee || canDeleteEmployee) && (
                          <div className="flex items-center justify-end gap-2">
                            {canEditEmployee && (
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => setEditingEmployee(employee)}
                                data-testid={`button-edit-${employee.id}`}
                              >
                                <Edit className="h-4 w-4" />
                              </Button>
                            )}
                            {canDeleteEmployee && (
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => setDeletingEmployee(employee)}
                                data-testid={`button-delete-${employee.id}`}
                              >
                                <Trash2 className="h-4 w-4 text-destructive" />
                              </Button>
                            )}
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <div className="text-center py-12">
              <div className="w-16 h-16 rounded-full bg-muted mx-auto mb-4 flex items-center justify-center">
                <Search className="h-8 w-8 text-muted-foreground" />
              </div>
              <p className="text-sm text-muted-foreground">
                {searchTerm ? "No employees found" : "No employees yet"}
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Add Employee to Device Dialog */}
      {addingToDeviceEmployee && (
        <Dialog open={!!addingToDeviceEmployee} onOpenChange={(open) => !open && setAddingToDeviceEmployee(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Add Employee to Device</DialogTitle>
              <DialogDescription>
                Select a device to add {addingToDeviceEmployee.firstName} {addingToDeviceEmployee.lastName} to
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              {availableDevices.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No active devices available for direct connection. Please configure a device first.
                </p>
              ) : (
                <>
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Select Device *</label>
                    <Select value={selectedDeviceId} onValueChange={setSelectedDeviceId}>
                      <SelectTrigger>
                        <SelectValue placeholder="Choose a device" />
                      </SelectTrigger>
                      <SelectContent>
                        {availableDevices.map((device) => (
                          <SelectItem key={device.id} value={device.id.toString()}>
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
                    >
                      Cancel
                    </Button>
                    <Button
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
                    >
                      {addToDeviceMutation.isPending ? "Adding..." : "Add to Device"}
                    </Button>
                  </div>
                </>
              )}
            </div>
          </DialogContent>
        </Dialog>
      )}

      {editingEmployee && (
        <Dialog open={!!editingEmployee} onOpenChange={() => setEditingEmployee(null)}>
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Edit Employee</DialogTitle>
              <DialogDescription>
                Update employee information
              </DialogDescription>
            </DialogHeader>
            <EmployeeForm
              employee={editingEmployee}
              onSuccess={() => setEditingEmployee(null)}
            />
          </DialogContent>
        </Dialog>
      )}

      <AlertDialog open={!!deletingEmployee} onOpenChange={() => setDeletingEmployee(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Are you sure?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete {deletingEmployee?.firstName} {deletingEmployee?.lastName} and all associated attendance records. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deletingEmployee && deleteMutation.mutate(deletingEmployee.id)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              data-testid="button-confirm-delete"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Employee Details Dialog */}
      <EmployeeDetailsDialog
        employee={viewingEmployee}
        open={!!viewingEmployee}
        onOpenChange={(open) => !open && setViewingEmployee(null)}
      />
    </div>
  );
}