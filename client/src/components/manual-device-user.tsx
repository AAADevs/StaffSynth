import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import type { Employee } from "@shared/schema";
import { UserPlus, UserMinus, RefreshCw, CheckCircle2, XCircle, Clock } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { format } from "date-fns";

type EmployeeSyncStatus = {
  id: number;
  employeeId: string;
  firstName: string;
  lastName: string;
  biometricId: string | null;
  isSynced: boolean;
  hasUsedDevice: boolean;
  lastAttendanceDate: string | null;
};

export function ManualDeviceUser() {
  const { toast } = useToast();
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>("");
  const [showAddConfirm, setShowAddConfirm] = useState(false);
  const [showRemoveConfirm, setShowRemoveConfirm] = useState(false);

  const { data: employees } = useQuery<Employee[]>({
    queryKey: ["/api/employees"],
  });

  const { data: syncStatus = [], isLoading: syncStatusLoading, refetch: refetchSyncStatus } = useQuery<EmployeeSyncStatus[]>({
    queryKey: ["/api/device/employee-sync-status"],
    refetchOnWindowFocus: false,
  });

  const addUserMutation = useMutation({
    mutationFn: async (employeeId: number) => {
      const employee = employees?.find((e) => e.id === employeeId);
      if (!employee) throw new Error("Employee not found");

      return await apiRequest("POST", "/api/device/user/add", {
        userId: employee.biometricId || employee.employeeId,
        name: `${employee.firstName} ${employee.lastName}`,
        employeeId: employee.id,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/device/employee-sync-status"] });
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      toast({
        title: "Success",
        description: "User added to device successfully",
      });
      setSelectedEmployeeId("");
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to add user to device",
        variant: "destructive",
      });
    },
  });

  const removeUserMutation = useMutation({
    mutationFn: async (employeeId: number) => {
      const employee = employees?.find((e) => e.id === employeeId);
      if (!employee) throw new Error("Employee not found");

      return await apiRequest("POST", "/api/device/user/remove", {
        userId: employee.biometricId || employee.employeeId,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/device/employee-sync-status"] });
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      toast({
        title: "Success",
        description: "User removed from device successfully",
      });
      setSelectedEmployeeId("");
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to remove user from device",
        variant: "destructive",
      });
    },
  });

  const handleAddUser = () => {
    if (selectedEmployeeId) {
      setShowAddConfirm(true);
    }
  };

  const handleRemoveUser = () => {
    if (selectedEmployeeId) {
      setShowRemoveConfirm(true);
    }
  };

  const selectedEmployee = employees?.find(
    (e) => e.id === parseInt(selectedEmployeeId)
  );

  const syncedEmployees = syncStatus.filter(emp => emp.isSynced);
  const notSyncedEmployees = syncStatus.filter(emp => !emp.isSynced);

  const syncUsersFromDeviceMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/device/sync-users-from-logs");
      if (!res.ok) {
        const error = await res.json().catch(() => ({}));
        throw new Error(error.error || "Failed to sync users from device logs");
      }
      return await res.json();
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["/api/device/employee-sync-status"] });
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      toast({
        title: "Sync Complete",
        description: result.message || `Matched ${result.matched} employees from device logs`,
      });
    },
    onError: (error: any) => {
      toast({
        title: "Sync Failed",
        description: error.message || "Failed to sync users from device",
        variant: "destructive",
      });
    },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <UserPlus className="h-5 w-5" />
          Manual Device User Management
        </CardTitle>
        <CardDescription className="mt-1">
          Manage which employees are synced to the biometric device
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Sync Status List */}
        <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Employee Sync Status</h3>
              <div className="flex items-center gap-3">
                <div className="flex gap-2 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <CheckCircle2 className="h-3 w-3 text-green-600" />
                    Synced ({syncedEmployees.length})
                  </span>
                  <span className="flex items-center gap-1">
                    <XCircle className="h-3 w-3 text-red-600" />
                    Not Synced ({notSyncedEmployees.length})
                  </span>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => syncUsersFromDeviceMutation.mutate()}
                  disabled={syncUsersFromDeviceMutation.isPending}
                >
                  {syncUsersFromDeviceMutation.isPending ? (
                    <RefreshCw className="h-3 w-3 mr-1 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3 w-3 mr-1" />
                  )}
                  Sync from Device
                </Button>
              </div>
            </div>
            
            {syncStatusLoading ? (
              <div className="text-center py-4 text-sm text-muted-foreground">
                Loading sync status...
              </div>
            ) : syncStatus.length === 0 ? (
              <div className="text-center py-4 text-sm text-muted-foreground">
                No employees found
              </div>
            ) : (
              <div className="border rounded-md max-h-96 overflow-y-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Employee</TableHead>
                      <TableHead>Employee ID</TableHead>
                      <TableHead>Biometric ID</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Last Attendance</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {syncStatus.map((emp) => (
                      <TableRow key={emp.id}>
                        <TableCell className="font-medium">
                          {emp.firstName} {emp.lastName}
                        </TableCell>
                        <TableCell className="font-mono text-sm">
                          {emp.employeeId}
                        </TableCell>
                        <TableCell className="font-mono text-sm">
                          {emp.biometricId || (
                            <span className="text-muted-foreground">Not set</span>
                          )}
                        </TableCell>
                        <TableCell>
                          {emp.isSynced ? (
                            <Badge className="bg-green-600">
                              <CheckCircle2 className="h-3 w-3 mr-1" />
                              Synced
                            </Badge>
                          ) : (
                            <Badge variant="destructive">
                              <XCircle className="h-3 w-3 mr-1" />
                              Not Synced
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {emp.lastAttendanceDate ? (
                            <div className="flex items-center gap-1">
                              <Clock className="h-3 w-3" />
                              {format(new Date(emp.lastAttendanceDate), "MMM dd, yyyy")}
                            </div>
                          ) : (
                            <span>Never</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>

        <div>
          <h3 className="text-sm font-semibold mb-3">Add/Remove Employee from Device</h3>
          <label className="text-sm font-medium mb-2 block">
            Select Employee
          </label>
          <Select value={selectedEmployeeId} onValueChange={setSelectedEmployeeId}>
            <SelectTrigger data-testid="select-device-employee">
              <SelectValue placeholder="Choose employee" />
            </SelectTrigger>
            <SelectContent>
              {employees?.map((emp) => (
                <SelectItem key={emp.id} value={emp.id.toString()}>
                  {emp.firstName} {emp.lastName}
                  {emp.biometricId && (
                    <Badge variant="secondary" className="ml-2">
                      ID: {emp.biometricId}
                    </Badge>
                  )}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {selectedEmployee && (
          <div className="p-4 bg-muted/50 rounded-md space-y-2">
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Name:</span>
              <span className="font-medium">
                {selectedEmployee.firstName} {selectedEmployee.lastName}
              </span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Employee ID:</span>
              <span className="font-mono">{selectedEmployee.employeeId}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Biometric ID:</span>
              <span className="font-mono">
                {selectedEmployee.biometricId || "Not set"}
              </span>
            </div>
          </div>
        )}

        <div className="flex gap-3 pt-4 border-t border-border">
          <Button
            onClick={handleAddUser}
            disabled={
              !selectedEmployeeId ||
              addUserMutation.isPending ||
              removeUserMutation.isPending
            }
            className="flex-1"
            data-testid="button-add-device-user"
          >
            {addUserMutation.isPending ? (
              <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
            ) : (
              <UserPlus className="h-4 w-4 mr-2" />
            )}
            Add to Device
          </Button>
          <Button
            onClick={handleRemoveUser}
            disabled={
              !selectedEmployeeId ||
              addUserMutation.isPending ||
              removeUserMutation.isPending
            }
            variant="destructive"
            className="flex-1"
            data-testid="button-remove-device-user"
          >
            {removeUserMutation.isPending ? (
              <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
            ) : (
              <UserMinus className="h-4 w-4 mr-2" />
            )}
            Remove from Device
          </Button>
        </div>
      </CardContent>
      
      <ConfirmDialog
        open={showAddConfirm}
        onOpenChange={setShowAddConfirm}
        onConfirm={() => addUserMutation.mutate(parseInt(selectedEmployeeId))}
        title="Add User to Device"
        description={`Are you sure you want to add ${selectedEmployee?.firstName} ${selectedEmployee?.lastName} to the ZKTeco biometric device? This will register their biometric ID on the device.`}
        confirmText="Add to Device"
      />
      
      <ConfirmDialog
        open={showRemoveConfirm}
        onOpenChange={setShowRemoveConfirm}
        onConfirm={() => removeUserMutation.mutate(parseInt(selectedEmployeeId))}
        title="Remove User from Device"
        description={`Are you sure you want to remove ${selectedEmployee?.firstName} ${selectedEmployee?.lastName} from the ZKTeco biometric device? This will delete their biometric registration from the device.`}
        confirmText="Remove from Device"
        variant="destructive"
      />
    </Card>
  );
}
