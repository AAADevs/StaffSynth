import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import type { Employee } from "@shared/schema";
import { UserPlus, UserMinus, RefreshCw } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";

export function ManualDeviceUser() {
  const { toast } = useToast();
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>("");
  const [showAddConfirm, setShowAddConfirm] = useState(false);
  const [showRemoveConfirm, setShowRemoveConfirm] = useState(false);

  const { data: employees } = useQuery<Employee[]>({
    queryKey: ["/api/employees"],
  });

  const addUserMutation = useMutation({
    mutationFn: async (employeeId: number) => {
      const employee = employees?.find((e) => e.id === employeeId);
      if (!employee) throw new Error("Employee not found");

      return await apiRequest("POST", "/api/device/user/add", {
        userId: employee.biometricId || employee.employeeId,
        name: `${employee.firstName} ${employee.lastName}`,
      });
    },
    onSuccess: () => {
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

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <UserPlus className="h-5 w-5" />
          Manual Device User Management
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div>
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
