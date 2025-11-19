import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import type { Employee } from "@shared/schema";
import { Upload, RefreshCw, CheckCircle } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";

export function ManualBitrixSync() {
  const { toast } = useToast();
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<Set<number>>(
    new Set()
  );
  const [showSyncConfirm, setShowSyncConfirm] = useState(false);

  const { data: employees } = useQuery<Employee[]>({
    queryKey: ["/api/employees"],
  });

  const syncMutation = useMutation({
    mutationFn: async (employeeIds: number[]) => {
      if (!employeeIds || employeeIds.length === 0) {
        throw new Error("No employees selected");
      }

      return await apiRequest("POST", "/api/sync/employees/manual", {
        employeeIds,
      });
    },
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ["/api/sync/logs"] });
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      toast({
        title: "Sync Complete",
        description: `Successfully synced ${data.success} employees to Bitrix24`,
      });
      setSelectedEmployeeIds(new Set());
    },
    onError: (error: any) => {
      toast({
        title: "Sync Failed",
        description: error.message || "Failed to sync employees to Bitrix24",
        variant: "destructive",
      });
    },
  });

  const handleToggleEmployee = (employeeId: number) => {
    const newSet = new Set(selectedEmployeeIds);
    if (newSet.has(employeeId)) {
      newSet.delete(employeeId);
    } else {
      newSet.add(employeeId);
    }
    setSelectedEmployeeIds(newSet);
  };

  const handleSelectAll = () => {
    if (selectedEmployeeIds.size === employees?.length) {
      setSelectedEmployeeIds(new Set());
    } else {
      setSelectedEmployeeIds(new Set(employees?.map((e) => e.id) || []));
    }
  };

  const handleSyncSelected = () => {
    if (selectedEmployeeIds.size === 0) {
      toast({
        title: "No Selection",
        description: "Please select at least one employee to sync",
        variant: "destructive",
      });
      return;
    }

    setShowSyncConfirm(true);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-lg">
            <Upload className="h-5 w-5" />
            Manual Bitrix24 Employee Sync
          </span>
          {selectedEmployeeIds.size > 0 && (
            <Badge variant="secondary">
              {selectedEmployeeIds.size} selected
            </Badge>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-border">
          <div className="flex items-center gap-2">
            <Checkbox
              checked={
                employees &&
                employees.length > 0 &&
                selectedEmployeeIds.size === employees.length
              }
              onCheckedChange={handleSelectAll}
              data-testid="checkbox-select-all"
            />
            <label className="text-sm font-medium cursor-pointer">
              Select All
            </label>
          </div>
          <Button
            onClick={handleSyncSelected}
            disabled={
              selectedEmployeeIds.size === 0 || syncMutation.isPending
            }
            size="sm"
            data-testid="button-sync-selected"
          >
            {syncMutation.isPending ? (
              <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
            ) : (
              <Upload className="h-4 w-4 mr-2" />
            )}
            Sync Selected
          </Button>
        </div>

        <div className="space-y-2 max-h-[400px] overflow-y-auto">
          {employees?.map((employee) => (
            <div
              key={employee.id}
              className="flex items-center justify-between p-3 rounded-md bg-muted/30 hover-elevate"
              data-testid={`employee-item-${employee.id}`}
            >
              <div className="flex items-center gap-3 flex-1">
                <Checkbox
                  checked={selectedEmployeeIds.has(employee.id)}
                  onCheckedChange={() => handleToggleEmployee(employee.id)}
                  data-testid={`checkbox-employee-${employee.id}`}
                />
                <div className="flex-1">
                  <div className="font-medium">
                    {employee.firstName} {employee.lastName}
                  </div>
                  <div className="text-sm text-muted-foreground">
                    ID: {employee.employeeId}
                  </div>
                </div>
              </div>
              {employee.bitrix24Id && (
                <Badge variant="outline" className="gap-1">
                  <CheckCircle className="h-3 w-3" />
                  Synced
                </Badge>
              )}
            </div>
          ))}
        </div>

        {employees?.length === 0 && (
          <div className="text-center py-8 text-muted-foreground">
            No employees found. Add employees first.
          </div>
        )}
      </CardContent>
      
      <ConfirmDialog
        open={showSyncConfirm}
        onOpenChange={setShowSyncConfirm}
        onConfirm={() => syncMutation.mutate(Array.from(selectedEmployeeIds))}
        title="Sync Employees to Bitrix24"
        description={`Are you sure you want to sync ${selectedEmployeeIds.size} selected employee${selectedEmployeeIds.size === 1 ? '' : 's'} to Bitrix24 CRM? This will update their records in your CRM system.`}
        confirmText="Sync Now"
      />
    </Card>
  );
}
