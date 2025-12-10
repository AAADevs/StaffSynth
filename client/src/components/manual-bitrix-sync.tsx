import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import type { Employee } from "@shared/schema";
import { Upload, RefreshCw, CheckCircle, UserX, Check } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";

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
    <div className="relative overflow-hidden rounded-[16px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] bg-transparent min-h-[549px]">
      {/* Background layers */}
      <div className="absolute bg-[rgba(8,13,31,0.6)] h-full left-0 top-0 w-full" />
      <div 
        className="absolute h-full left-0 top-0 w-full"
        style={{
          backgroundImage: "linear-gradient(136.76938637078194deg, rgba(178, 76, 255, 0.05) 0%, rgba(0, 0, 0, 0) 50%, rgba(47, 140, 255, 0.05) 100%)"
        }}
      />
      {/* Blur effect */}
      <div className="absolute bg-[rgba(178,76,255,0.1)] blur-[100px] filter left-[200px] rounded-full size-[184px] top-[16px] pointer-events-none" />
      
      {/* Content */}
      <div className="relative flex flex-col gap-[30px] px-6 pt-6 pb-6 z-10">
        {/* Header */}
        <div className="flex items-center w-full">
          <div className="flex gap-[10px] items-center">
            {/* Icon with gradient border */}
            <div className="bg-gradient-to-b from-[rgba(47,140,255,0.2)] to-[rgba(178,76,255,0.2)] p-[2px] rounded-[10px] shadow-[0px_10px_15px_-3px_rgba(47,140,255,0.5),0px_4px_6px_-4px_rgba(47,140,255,0.5)] shrink-0 w-[40px] h-[40px]">
              <div className="bg-[#050814] flex h-[36px] w-[36px] items-center justify-center rounded-[10px]">
                <Upload className="w-5 h-5 text-[#f9faff]" />
              </div>
            </div>
            <h2 className="text-[16px] leading-[24px] text-[#f9faff] m-0" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Manual Bitrix24 Employee Sync
            </h2>
          </div>
        </div>

        {/* Select All and Sync Selected */}
        <div className="flex flex-col gap-[20px] w-full">
          <div className="flex items-center justify-between w-full">
            <div className="flex gap-[10px] items-center">
              <button
                type="button"
                onClick={handleSelectAll}
                className="relative bg-transparent overflow-hidden rounded-[10px] shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] w-[36px] h-[36px] flex-shrink-0 hover:opacity-80 transition-opacity flex items-center justify-center"
                data-testid="checkbox-select-all"
              >
                {/* Liquid-button border effect */}
                <div
                  className="absolute inset-0 z-0"
                  style={{
                    padding: '1px',
                    borderRadius: '10px',
                    background: 'linear-gradient(-45deg, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0.15) 25%, rgba(255,255,255,0.05) 50%, rgba(255,255,255,0.15) 75%, rgba(255,255,255,0.4) 100%)',
                    WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                    WebkitMaskComposite: 'xor',
                    mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                    maskComposite: 'exclude',
                    pointerEvents: 'none'
                  }}
                />
                {/* Background layers */}
                <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] z-0 rounded-[10px]" />
                {employees && employees.length > 0 && selectedEmployeeIds.size === employees.length && (
                  <div className="absolute inset-0 bg-gradient-to-b from-[#b24cff] to-[#ff3fbf] opacity-10 z-0 rounded-[10px]" />
                )}
                {/* Checkmark */}
                {employees && employees.length > 0 && selectedEmployeeIds.size === employees.length && (
                  <Check className="w-5 h-5 text-[#f9faff] relative z-10" />
                )}
              </button>
              <label 
                className="text-[16px] leading-[20px] text-[#f9faff] cursor-pointer m-0" 
                style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                onClick={handleSelectAll}
              >
                Select All
              </label>
            </div>
            <div className="shrink-0">
              <PurpleLiquidButton
                onClick={handleSyncSelected}
                disabled={selectedEmployeeIds.size === 0 || syncMutation.isPending}
                icon={syncMutation.isPending ? RefreshCw : RefreshCw}
                iconSize={16}
                width={165}
                height={36}
                borderRadius={10}
                data-testid="button-sync-selected"
                className={syncMutation.isPending ? "opacity-50" : ""}
              >
                {syncMutation.isPending ? "Syncing..." : "Sync Selected"}
              </PurpleLiquidButton>
            </div>
          </div>
          
          {/* Divider */}
          <div className="flex h-px items-center justify-center w-full">
            <div className="bg-[rgba(38,52,83,0.5)] h-px w-full" />
          </div>
        </div>

        {/* Employee List or Empty State */}
        {employees && employees.length > 0 ? (
          <div className="space-y-2 max-h-[400px] overflow-y-auto">
            {employees.map((employee) => (
              <div
                key={employee.id}
                className="flex items-center justify-between p-3 rounded-md bg-[rgba(14,22,42,0.3)] hover:opacity-80 transition-opacity"
                data-testid={`employee-item-${employee.id}`}
              >
                <div className="flex items-center gap-3 flex-1">
                  <button
                    type="button"
                    onClick={() => handleToggleEmployee(employee.id)}
                    className="relative bg-transparent overflow-hidden rounded-[10px] shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] w-[36px] h-[36px] flex-shrink-0 hover:opacity-80 transition-opacity flex items-center justify-center"
                    data-testid={`checkbox-employee-${employee.id}`}
                  >
                    {/* Liquid-button border effect */}
                    <div
                      className="absolute inset-0 z-0"
                      style={{
                        padding: '1px',
                        borderRadius: '10px',
                        background: 'linear-gradient(-45deg, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0.15) 25%, rgba(255,255,255,0.05) 50%, rgba(255,255,255,0.15) 75%, rgba(255,255,255,0.4) 100%)',
                        WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                        WebkitMaskComposite: 'xor',
                        mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                        maskComposite: 'exclude',
                        pointerEvents: 'none'
                      }}
                    />
                    {/* Background layers */}
                    <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] z-0 rounded-[10px]" />
                    {selectedEmployeeIds.has(employee.id) && (
                      <div className="absolute inset-0 bg-gradient-to-b from-[#b24cff] to-[#ff3fbf] opacity-10 z-0 rounded-[10px]" />
                    )}
                    {/* Checkmark or empty */}
                    {selectedEmployeeIds.has(employee.id) ? (
                      <Check className="w-5 h-5 text-[#f9faff] relative z-10" />
                    ) : null}
                  </button>
                  <div className="flex-1">
                    <div className="font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      {employee.firstName} {employee.lastName}
                    </div>
                    <div className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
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
        ) : (
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-full">
            <div className="flex flex-col items-center">
              <div className="relative size-[64px] mb-4">
                <div className="absolute bg-[rgba(47,140,255,0.2)] blur-xl filter left-0 rounded-full size-[64px] top-0" />
                <div className="absolute left-1/2 size-[32px] top-1/2 -translate-x-1/2 -translate-y-1/2">
                  <UserX className="w-8 h-8 text-[#c3c8d9]" />
                </div>
              </div>
              <p className="text-[16px] leading-[24px] text-[#8a90a3]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                No employees found. Add employees first.
              </p>
            </div>
          </div>
        )}
      </div>
      
      <ConfirmDialog
        open={showSyncConfirm}
        onOpenChange={setShowSyncConfirm}
        onConfirm={() => syncMutation.mutate(Array.from(selectedEmployeeIds))}
        title="Sync Employees to Bitrix24"
        description={`Are you sure you want to sync ${selectedEmployeeIds.size} selected employee${selectedEmployeeIds.size === 1 ? '' : 's'} to Bitrix24 CRM? This will update their records in your CRM system.`}
        confirmText="Sync Now"
      />
    </div>
  );
}
