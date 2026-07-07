import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import { Plus, Pencil, Trash2, Clock, X, Check } from "lucide-react";
import { DialogClose } from "@/components/ui/dialog";
import { DeleteConfirmDialog } from "@/components/delete-confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { insertShiftSchema, type InsertShift } from "@/lib/validations";
import type { Shift, EntityId } from "@/types";
import { useToast } from "@/hooks/use-toast";
import { Checkbox } from "@/components/ui/checkbox";
import { usePermissions } from "@/hooks/usePermissions";

const daysOfWeek = [
  { value: "monday", label: "Monday" },
  { value: "tuesday", label: "Tuesday" },
  { value: "wednesday", label: "Wednesday" },
  { value: "thursday", label: "Thursday" },
  { value: "friday", label: "Friday" },
  { value: "saturday", label: "Saturday" },
  { value: "sunday", label: "Sunday" },
];

export default function Shifts() {
  const { toast } = useToast();
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [editingShift, setEditingShift] = useState<Shift | null>(null);
  const [deletingShift, setDeletingShift] = useState<Shift | null>(null);

  const { hasPermission } = usePermissions();
  const canCreateShift = hasPermission("shifts", "create");
  const canEditShift = hasPermission("shifts", "edit");
  const canDeleteShift = hasPermission("shifts", "delete");

  const { data: shifts = [], isLoading } = useQuery<Shift[]>({
    queryKey: ["/api/shifts"],
    refetchOnWindowFocus: false,
    refetchOnMount: false,
    select: (data) => {
      const transformed = (data || []).map((shift: any) => {
        const result = {
          ...shift,
          // normalize API daysOfWeek -> frontend workingDays
          workingDays: Array.isArray(shift.daysOfWeek) ? [...shift.daysOfWeek] : (Array.isArray(shift.workingDays) ? [...shift.workingDays] : []),
          // Ensure margins are numbers
          clockInLateMargin: typeof shift.clockInLateMargin === 'number' ? shift.clockInLateMargin : (shift.clockInLateMargin ? Number(shift.clockInLateMargin) : 0),
          clockOutEarlyMargin: typeof shift.clockOutEarlyMargin === 'number' ? shift.clockOutEarlyMargin : (shift.clockOutEarlyMargin ? Number(shift.clockOutEarlyMargin) : 0),
        };
        // Debug log for first shift
        if (shift.id === 1 || (data || []).indexOf(shift) === 0) {
          console.log("Shift data transformed:", result);
          console.log("Original shift:", shift);
        }
        return result;
      });
      return transformed;
    },
  });

  const createMutation = useMutation({
    mutationFn: async (data: InsertShift) => {
      const formattedData: any = { ...data };
      // Map workingDays -> daysOfWeek for API
      if (Array.isArray((data as any).workingDays)) {
        formattedData.daysOfWeek = [...(data as any).workingDays];
        delete formattedData.workingDays;
      }
      // ensure numeric margins
      formattedData.clockInLateMargin = Number(data.clockInLateMargin ?? 0);
      formattedData.clockOutEarlyMargin = Number(data.clockOutEarlyMargin ?? 0);

      const res = await apiRequest("POST", "/api/shifts", formattedData);
      if (!res.ok) {
        const error = await res.json().catch(() => ({ error: "Failed to create shift" }));
        throw new Error(error.error || "Failed to create shift");
      }
      return await res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/shifts"] });
      toast({ title: "Shift created successfully" });
    },
    onError: (error: Error) => {
      toast({
        title: "Failed to create shift",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: EntityId; data: Partial<InsertShift> }) => {
      const formattedData: any = { ...data };

      // Normalize times if user provided HH:mm
      if (typeof formattedData.startTime === "string" && formattedData.startTime.length === 5 && formattedData.startTime.includes(":")) {
        formattedData.startTime = `${formattedData.startTime}:00`;
      }
      if (typeof formattedData.endTime === "string" && formattedData.endTime.length === 5 && formattedData.endTime.includes(":")) {
        formattedData.endTime = `${formattedData.endTime}:00`;
      }

      // Map workingDays -> daysOfWeek for API
      if (Array.isArray((data as any).workingDays)) {
        formattedData.daysOfWeek = [...(data as any).workingDays];
        delete formattedData.workingDays;
      }

      // ensure numeric margins
      formattedData.clockInLateMargin = Number(data.clockInLateMargin ?? 0);
      formattedData.clockOutEarlyMargin = Number(data.clockOutEarlyMargin ?? 0);

      const res = await apiRequest("PATCH", `/api/shifts/${id}`, formattedData);
      if (!res.ok) {
        const error = await res.json().catch(() => ({ error: "Failed to update shift" }));
        throw new Error(error.error || "Failed to update shift");
      }
      return await res.json();
    },
    onSuccess: (updatedShift: any) => {
      // Immediately update the cache with the returned shift so the checkbox
      // state is correct if the user reopens the dialog before the refetch finishes
      queryClient.setQueryData<any[]>(["/api/shifts"], (old) => {
        if (!old) return old;
        return old.map((s: any) => s.id === updatedShift.id ? updatedShift : s);
      });
      queryClient.invalidateQueries({ queryKey: ["/api/shifts"] });
      toast({ title: "Shift updated successfully" });
    },
    onError: (error: Error) => {
      toast({
        title: "Failed to update shift",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: EntityId) => {
      return await apiRequest("DELETE", `/api/shifts/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/shifts"] });
      toast({ title: "Shift deleted successfully" });
    },
    onError: (error: Error) => {
      toast({
        title: "Failed to delete shift",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  // Parent onSubmit handlers: close the dialog only after successful mutation.
  const handleCreate = async (data: any) => {
    try {
      await createMutation.mutateAsync(data);
      // close only after success
      setIsCreateDialogOpen(false);
    } catch (err) {
      // rethrow so the child can handle if needed (or just leave dialog open)
      console.error("Create shift error:", err);
      throw err;
    }
  };

  const handleUpdate = async (id: EntityId, data: any) => {
    try {
      await updateMutation.mutateAsync({ id, data });
      // close only after success
      setEditingShift(null);
    } catch (err) {
      console.error("Update shift error:", err);
      throw err;
    }
  };

  return (
    <div className="relative w-full max-w-none" style={{ fontFamily: "'Aeonik', sans-serif" }}>
      {/* Header Section */}
      <div className="relative flex items-center justify-between mb-6">
        <h2 className="text-[16px] leading-[24px] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>All Shifts</h2>
        {canCreateShift && (
          <PurpleLiquidButton
            onClick={() => setIsCreateDialogOpen(true)}
            icon={Plus}
            iconSize={20}
            width={171}
          >
            Create Shift
          </PurpleLiquidButton>
        )}
      </div>

      {/* Shifts Grid */}
      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[...Array(6)].map((_, i) => (
            <Skeleton key={i} className="h-64 w-full" />
          ))}
        </div>
      ) : shifts && shifts.length > 0 ? (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {shifts.map((shift) => (
            <div
              key={shift.id}
              className="relative overflow-hidden rounded-[14px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] bg-transparent hover:opacity-90 transition-opacity"
            >
              {/* Liquid-button border effect */}
              <div
                className="absolute inset-0 rounded-[14px] z-0"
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
              {/* Background blur effects */}
              <div className="absolute bg-[rgba(178,76,255,0.1)] blur-[100px] filter left-[-50px] rounded-full w-[137px] h-[137px] top-[-50px] pointer-events-none" />
              <div className="absolute bg-[rgba(47,140,255,0.1)] blur-[100px] filter right-[-50px] rounded-full w-[93px] h-[93px] bottom-[-30px] pointer-events-none" />
              
              {/* Inner container */}
              <div className="absolute inset-0 bg-[rgba(14,22,42,0.6)] rounded-[14px] z-0" />
              
              {/* Content */}
              <div className="relative p-6 flex flex-col gap-4 z-10">
                {/* Header */}
                <div className="flex items-start justify-between">
                  <div className="space-y-1 flex-1">
                    <h3 className="text-lg text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>{shift.name}</h3>
                    <div className="flex items-center gap-2 text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      <Clock className="w-3 h-3" />
                      <span className="text-sm">{shift.startTime?.substring(0, 5)} - {shift.endTime?.substring(0, 5)}</span>
                      {(shift as any).crossesMidnight && (
                        <span className="text-xs text-[#b24cff] font-medium">+1 day</span>
                      )}
                    </div>
                  </div>
                  {(canEditShift || canDeleteShift) && (
                    <div className="flex gap-1">
                      {canEditShift && (
                      <button
                        onClick={() => setEditingShift(shift)}
                        className="relative w-[30px] h-[30px] rounded-full bg-transparent overflow-hidden hover:opacity-80 transition-opacity shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] flex items-center justify-center"
                      >
                        {/* Liquid-button border effect */}
                        <div
                          className="absolute inset-0 z-0"
                          style={{
                            padding: '1px',
                            borderRadius: '50%',
                            background: 'linear-gradient(-45deg, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0.15) 25%, rgba(255,255,255,0.05) 50%, rgba(255,255,255,0.15) 75%, rgba(255,255,255,0.4) 100%)',
                            WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                            WebkitMaskComposite: 'xor',
                            mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                            maskComposite: 'exclude',
                            pointerEvents: 'none'
                          }}
                        />
                        {/* Background layer */}
                        <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] z-0 rounded-full" />
                        <Pencil className="w-4 h-4 text-[#c3c8d9] relative z-10" />
                      </button>
                      )}
                      {canDeleteShift && (
                      <button
                        onClick={() => setDeletingShift(shift)}
                        className="relative w-[30px] h-[30px] rounded-full bg-transparent overflow-hidden hover:opacity-80 transition-opacity shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] flex items-center justify-center"
                      >
                        {/* Liquid-button border effect */}
                        <div
                          className="absolute inset-0 z-0"
                          style={{
                            padding: '1px',
                            borderRadius: '50%',
                            background: 'linear-gradient(-45deg, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0.15) 25%, rgba(255,255,255,0.05) 50%, rgba(255,255,255,0.15) 75%, rgba(255,255,255,0.4) 100%)',
                            WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                            WebkitMaskComposite: 'xor',
                            mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                            maskComposite: 'exclude',
                            pointerEvents: 'none'
                          }}
                        />
                        {/* Background layer */}
                        <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] z-0 rounded-full" />
                        <div className="absolute inset-0 bg-[rgba(255,62,122,0.1)] z-0 rounded-full" />
                        <Trash2 className="w-4 h-4 text-[#ff3e7a] relative z-10" />
                      </button>
                      )}
                    </div>
                  )}
                </div>
                
                {/* Content */}
                <div className="space-y-3">
                  <div>
                    <p className="text-xs font-semibold text-[#c3c8d9] mb-2" style={{ fontFamily: "'Aeonik', sans-serif" }}>Working Days</p>
                    <div className="flex flex-wrap gap-1">
                      {Array.isArray((shift as any).workingDays) && (shift as any).workingDays.length > 0 ? (
                        (shift as any).workingDays.map((day: string) => {
                          const dayLabels: Record<string, string> = {
                            monday: "Mon",
                            tuesday: "Tue",
                            wednesday: "Wed",
                            thursday: "Thu",
                            friday: "Fri",
                            saturday: "Sat",
                            sunday: "Sun",
                          };
                          return (
                            <div
                              key={day}
                              className="relative bg-transparent overflow-hidden rounded-[6px] shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] px-2.5 py-0.5 inline-flex items-center"
                            >
                              {/* Liquid-button border effect */}
                              <div
                                className="absolute inset-0 z-0"
                                style={{
                                  padding: '1px',
                                  borderRadius: '6px',
                                  background: 'linear-gradient(-45deg, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0.15) 25%, rgba(255,255,255,0.05) 50%, rgba(255,255,255,0.15) 75%, rgba(255,255,255,0.4) 100%)',
                                  WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                                  WebkitMaskComposite: 'xor',
                                  mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                                  maskComposite: 'exclude',
                                  pointerEvents: 'none'
                                }}
                              />
                              {/* Background layer */}
                              <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] z-0 rounded-[6px]" />
                              <span className="text-xs text-[#f9faff] relative z-10 whitespace-nowrap" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                                {dayLabels[day.toLowerCase()] || day.charAt(0).toUpperCase() + day.slice(1, 3)}
                              </span>
                            </div>
                          );
                        })
                      ) : (
                        <span className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>No days selected</span>
                      )}
                    </div>
                  </div>
                  {shift.description && (
                    <div>
                      <p className="text-xs font-semibold text-[#c3c8d9] mb-1" style={{ fontFamily: "'Aeonik', sans-serif" }}>Description</p>
                      <p className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>{shift.description}</p>
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[rgba(38,52,83,0.5)]">
                    <div>
                      <p className="text-xs font-semibold text-[#c3c8d9] mb-1" style={{ fontFamily: "'Aeonik', sans-serif" }}>Clock In Late Margin</p>
                      <p className="text-sm text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        {(() => {
                          const margin = (shift as any).clockInLateMargin;
                          const num = typeof margin === 'number' ? margin : (typeof margin === 'string' ? Number(margin) : 0);
                          return isNaN(num) ? 0 : num;
                        })()} minutes
                      </p>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-[#c3c8d9] mb-1" style={{ fontFamily: "'Aeonik', sans-serif" }}>Clock Out Early Margin</p>
                      <p className="text-sm text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        {(() => {
                          const margin = (shift as any).clockOutEarlyMargin;
                          const num = typeof margin === 'number' ? margin : (typeof margin === 'string' ? Number(margin) : 0);
                          return isNaN(num) ? 0 : num;
                        })()} minutes
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="relative overflow-hidden rounded-[14px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] bg-transparent">
          {/* Liquid-button border effect */}
          <div
            className="absolute inset-0 rounded-[14px] z-0"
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
          {/* Background blur effects */}
          <div className="absolute bg-[rgba(178,76,255,0.1)] blur-[100px] filter left-[-50px] rounded-full w-[137px] h-[137px] top-[-50px] pointer-events-none" />
          <div className="absolute bg-[rgba(47,140,255,0.1)] blur-[100px] filter right-[-50px] rounded-full w-[93px] h-[93px] bottom-[-30px] pointer-events-none" />
          
          {/* Inner container */}
          <div className="absolute inset-0 bg-[rgba(14,22,42,0.6)] rounded-[14px] z-0" />
          
          {/* Content */}
          <div className="relative flex flex-col items-center justify-center py-16 z-10">
            <Clock className="w-16 h-16 text-[#c3c8d9] mb-4" />
            <h3 className="text-lg font-semibold text-[#f9faff] mb-2" style={{ fontFamily: "'Aeonik', sans-serif" }}>No shifts configured</h3>
            <p className="text-[#c3c8d9] text-center max-w-md mb-6" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Create your first shift schedule to organize employee work hours and improve attendance management.
            </p>
            {canCreateShift && (
              <PurpleLiquidButton onClick={() => setIsCreateDialogOpen(true)} icon={Plus}>
                Create First Shift
              </PurpleLiquidButton>
            )}
          </div>
        </div>
      )}

      {/* Create Dialog - Always mounted */}
      <ShiftFormDialog
        open={isCreateDialogOpen}
        onOpenChange={setIsCreateDialogOpen}
        onSubmit={async (data) => handleCreate(data)}
        isPending={createMutation.isPending || updateMutation.isPending}
      />

      {/* Edit Dialog - Always mounted */}
      <ShiftFormDialog
        shift={editingShift ?? undefined}
        open={!!editingShift}
        onOpenChange={(open) => {
          if (!open) setEditingShift(null);
        }}
        onSubmit={async (data) => {
          if (!editingShift) return;
          await handleUpdate(editingShift.id, data);
        }}
        isPending={createMutation.isPending || updateMutation.isPending}
      />

      {/* Delete Confirmation */}
      <DeleteConfirmDialog
        open={!!deletingShift}
        onOpenChange={(open) => !open && setDeletingShift(null)}
        onConfirm={() => {
          if (deletingShift) {
            deleteMutation.mutate(deletingShift.id);
            setDeletingShift(null);
          }
        }}
        title="Delete Shift"
        description={deletingShift ? `Are you sure you want to delete "${deletingShift.name}"? This will remove the shift assignment from all employees. This action cannot be undone.` : ""}
        itemName={deletingShift?.name}
      />
    </div>
  );
}

// ShiftFormDialog component - moved outside Shifts component
function ShiftFormDialog({
  shift,
  open,
  onOpenChange,
  onSubmit,
  isPending = false,
}: {
  shift?: Shift;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (data: any) => Promise<void>;
  isPending?: boolean;
}) {
  const { toast } = useToast();

  const form = useForm<any>({
    defaultValues: {
      name: "",
      startTime: "09:00:00",
      endTime: "17:00:00",
      crossesMidnight: false,
      workingDays: [],
      description: "",
      clockInLateMargin: 0,
      clockOutEarlyMargin: 0,
    },
  });

  useEffect(() => {
    if (open) {
      form.reset(
        (shift
          ? {
              ...shift,
              crossesMidnight: (shift as any).crossesMidnight ?? false,
              workingDays:
                (shift as any).workingDays ||
                (shift as any).daysOfWeek ||
                [],
            }
          : {
              name: "",
              startTime: "09:00:00",
              endTime: "17:00:00",
              crossesMidnight: false,
              workingDays: [],
              description: "",
              clockInLateMargin: 0,
              clockOutEarlyMargin: 0,
            }) as any
      );
    }
  }, [open, shift?.id]);

  const handleSubmit = async (data: any) => {
    console.log("Form submitted with data:", data);
    
    // Validate name
    if (!data.name || typeof data.name !== "string" || data.name.trim() === "") {
      toast({
        title: "Validation Error",
        description: "Please enter a shift name",
        variant: "destructive",
      });
      return;
    }

    // Validate working days
    const workingDays = data.workingDays || [];
    if (!Array.isArray(workingDays) || workingDays.length === 0) {
      toast({
        title: "Validation Error",
        description: "Please select at least one working day",
        variant: "destructive",
      });
      return;
    }

    // Format the data
    const formattedData: any = {
      name: data.name || "",
      startTime:
        typeof data.startTime === "string" && data.startTime.length === 5
          ? `${data.startTime}:00`
          : (data.startTime || "09:00:00"),
      endTime:
        typeof data.endTime === "string" && data.endTime.length === 5
          ? `${data.endTime}:00`
          : (data.endTime || "17:00:00"),
      crossesMidnight: Boolean(data.crossesMidnight),
      workingDays: [...workingDays],
      description: data.description || "",
      clockInLateMargin: Number(data.clockInLateMargin || 0),
      clockOutEarlyMargin: Number(data.clockOutEarlyMargin || 0),
    };

    try {
      // Call the parent's onSubmit handler
      await onSubmit(formattedData);
      // Parent handlers (handleCreate/handleUpdate) will close the dialog on success
      // Only reset form for new shifts after successful submission
      if (!shift) {
        form.reset({
          name: "",
          startTime: "09:00:00",
          endTime: "17:00:00",
          crossesMidnight: false,
          workingDays: [],
          description: "",
          clockInLateMargin: 0,
          clockOutEarlyMargin: 0,
        } as any);
      }
    } catch (error: any) {
      // Error is already handled by mutation's onError callback
      // Don't close dialog on error - let user fix and retry
      console.error("Error submitting shift:", error);
      // The mutation's onError will show the toast, so we don't need to show another one
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[720px] h-[90vh] p-0 bg-transparent border-0 shadow-none [&>button]:hidden overflow-hidden">
        <DialogHeader className="sr-only">
          <DialogTitle>{shift ? "Edit Shift" : "Add New Shift"}</DialogTitle>
          <DialogDescription>
            {shift ? "Update shift information" : "Create a new shift schedule for employees"}
          </DialogDescription>
        </DialogHeader>
        <div className="relative bg-gradient-to-b from-[rgba(5,8,20,0)] to-[#050814] to-[59.679%] w-[720px] h-[90vh] rounded-[14px] overflow-hidden flex flex-col">
          <div className="absolute bg-[rgba(8,13,31,0.6)] h-full w-full rounded-[14px]" />
          <div className="absolute bg-[rgba(47,140,255,0.1)] blur-[100px] filter right-[-24px] rounded-full w-[256px] h-[256px] top-[580px] pointer-events-none" />
          <div className="relative flex min-h-0 flex-1 flex-col">
            <div className="relative px-[32px] pt-[16px]">
              <div className="flex flex-col gap-1">
                <h2 className="text-[24px] leading-[32px] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
                  {shift ? "Edit Shift" : "Add New Shift"}
                </h2>
                <p className="text-[14px] leading-[24px] text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {shift ? "Update shift information" : "Create a new shift schedule for employees"}
                </p>
              </div>
              <DialogClose className="absolute right-[20px] top-[20px] w-6 h-6 flex items-center justify-center text-[#c3c8d9] hover:text-[#f9faff] transition-colors z-10">
                <X className="w-6 h-6" />
              </DialogClose>
            </div>

            <div className="mt-[21px] px-[32px]">
              <div className="bg-[rgba(38,52,83,0.5)] h-px w-full" />
            </div>

            <Form {...form}>
              <form
                onSubmit={form.handleSubmit(handleSubmit)}
                className="relative flex-1 overflow-y-auto px-[32px] pt-[21px] pb-[23px]"
              >
                {/* Name */}
                <FormField control={form.control} name="name" render={({ field }) => (
                  <FormItem className="mb-[15px]">
                    <FormLabel className="text-[12px] leading-[20px] text-[#f9faff] mb-2 block" style={{ fontFamily: "'Aeonik', sans-serif" }}>Shift Name</FormLabel>
                    <FormControl>
                      <div className="relative overflow-hidden rounded-[10px] shadow-[inset_0_0_10px_rgba(255,255,255,0.1)]">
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
                        {/* Background layer */}
                        <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] z-0 rounded-[10px]" />
                        <Input placeholder="e.g., Morning Shift" {...field} className="h-[50px] relative z-10 bg-transparent border-0 text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }} />
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />

                {/* Times */}
                <div className="grid grid-cols-2 gap-4 mb-[15px]">
                  <FormField control={form.control} name="startTime" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-[12px] leading-[20px] text-[#f9faff] mb-2 block" style={{ fontFamily: "'Aeonik', sans-serif" }}>Start Time</FormLabel>
                      <FormControl>
                        <div className="relative overflow-hidden rounded-[10px] shadow-[inset_0_0_10px_rgba(255,255,255,0.1)]">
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
                          {/* Background layer */}
                          <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] z-0 rounded-[10px]" />
                          <Input type="time" {...field} value={field.value ? field.value.substring(0,5) : ""} onChange={(e) => {
                            const t = e.target.value;
                            field.onChange(t ? `${t}:00` : "");
                          }} className="h-[50px] relative z-10 bg-transparent border-0 text-[#f9faff]" />
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="endTime" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-[12px] leading-[20px] text-[#f9faff] mb-2 block" style={{ fontFamily: "'Aeonik', sans-serif" }}>End Time</FormLabel>
                      <FormControl>
                        <div className="relative overflow-hidden rounded-[10px] shadow-[inset_0_0_10px_rgba(255,255,255,0.1)]">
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
                          {/* Background layer */}
                          <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] z-0 rounded-[10px]" />
                          <Input type="time" {...field} value={field.value ? field.value.substring(0,5) : ""} onChange={(e) => {
                            const t = e.target.value;
                            field.onChange(t ? `${t}:00` : "");
                          }} className="h-[50px] relative z-10 bg-transparent border-0 text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }} />
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                </div>

                {/* Cross-Day Shift Toggle */}
                <FormField control={form.control} name={"crossesMidnight" as any} render={({ field }) => (
                  <FormItem className="mb-[15px]">
                    <div className="flex gap-[10px] items-center">
                      <button
                        type="button"
                        onClick={() => field.onChange(!field.value)}
                        className="relative bg-transparent overflow-hidden rounded-[10px] shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] w-[36px] h-[36px] flex-shrink-0 hover:opacity-80 transition-opacity"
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
                        <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] z-0 rounded-[10px]" />
                        {field.value && (
                          <div className="absolute inset-0 bg-gradient-to-b from-[#b24cff] to-[#ff3fbf] opacity-10 z-0 rounded-[10px]" />
                        )}
                        {field.value && (
                          <div className="absolute flex items-center justify-center h-[24px] left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10">
                            <Check className="w-5 h-5 text-[#f9faff]" />
                          </div>
                        )}
                      </button>
                      <div className="flex flex-col">
                        <label
                          className="text-[16px] leading-[20px] text-[#f9faff] cursor-pointer"
                          style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                          onClick={() => field.onChange(!field.value)}
                        >
                          Cross-Day Shift
                        </label>
                        <span className="text-[11px] leading-[16px] text-[#8a90a3]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                          Enable if shift spans two calendar days (e.g., 7 PM – 4 AM)
                        </span>
                      </div>
                    </div>
                  </FormItem>
                )} />

                {/* Working Days */}
                <FormField control={form.control} name={"workingDays" as any} render={({ field }) => (
                  <FormItem className="mb-[15px]">
                    <FormLabel className="text-[12px] leading-[20px] text-[#f9faff] mb-2 block" style={{ fontFamily: "'Aeonik', sans-serif" }}>Working Days</FormLabel>
                    <div className="grid grid-cols-2 gap-[10px]">
                      {daysOfWeek.map((day) => {
                        const isChecked = Array.isArray(field.value) && field.value.includes(day.value);
                        return (
                          <div key={day.value} className="flex gap-[10px] items-center">
                            <button
                              type="button"
                              onClick={() => {
                                const currentValue = Array.isArray(field.value) ? [...field.value] : [];
                                if (isChecked) {
                                  field.onChange(currentValue.filter((v) => v !== day.value));
                                } else {
                                  field.onChange([...currentValue, day.value]);
                                }
                              }}
                              className="relative bg-transparent overflow-hidden rounded-[10px] shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] w-[36px] h-[36px] flex-shrink-0 hover:opacity-80 transition-opacity"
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
                              <div className={`absolute inset-0 rounded-[10px] z-0 ${isChecked ? 'bg-[rgba(8,13,31,0.6)]' : 'bg-[rgba(8,13,31,0.6)]'}`} />
                              {isChecked && (
                                <div className="absolute inset-0 bg-gradient-to-b from-[#b24cff] to-[#ff3fbf] opacity-10 z-0 rounded-[10px]" />
                              )}
                              {/* Checkmark icon */}
                              {isChecked && (
                                <div className="absolute flex items-center justify-center h-[24px] left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10">
                                  <Check className="w-5 h-5 text-[#f9faff]" />
                                </div>
                              )}
                            </button>
                            <label 
                              className="text-[16px] leading-[20px] text-[#f9faff] cursor-pointer" 
                              style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                              onClick={() => {
                                const currentValue = Array.isArray(field.value) ? [...field.value] : [];
                                if (isChecked) {
                                  field.onChange(currentValue.filter((v) => v !== day.value));
                                } else {
                                  field.onChange([...currentValue, day.value]);
                                }
                              }}
                            >
                              {day.label}
                            </label>
                          </div>
                        );
                      })}
                    </div>
                    <FormMessage />
                  </FormItem>
                )} />

                {/* Margins */}
                <div className="grid grid-cols-2 gap-4 mb-[15px]">
                  <FormField control={form.control} name="clockInLateMargin" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-[12px] leading-[20px] text-[#f9faff] mb-2 block" style={{ fontFamily: "'Aeonik', sans-serif" }}>Clock In Late Margin (minutes)</FormLabel>
                      <FormControl>
                        <div className="relative overflow-hidden rounded-[10px] shadow-[inset_0_0_10px_rgba(255,255,255,0.1)]">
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
                          {/* Background layer */}
                          <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] z-0 rounded-[10px]" />
                          <Input 
                            type="number" 
                            min="0" 
                            placeholder="0" 
                            {...field} 
                            value={field.value ?? 0} 
                            onChange={(e) => {
                              const val = e.target.value;
                              field.onChange(val === "" ? 0 : Number(val) || 0);
                            }} 
                            className="h-[50px] relative z-10 bg-transparent border-0 text-[#f9faff]"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          />
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="clockOutEarlyMargin" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-[12px] leading-[20px] text-[#f9faff] mb-2 block" style={{ fontFamily: "'Aeonik', sans-serif" }}>Clock Out Early Margin (minutes)</FormLabel>
                      <FormControl>
                        <div className="relative overflow-hidden rounded-[10px] shadow-[inset_0_0_10px_rgba(255,255,255,0.1)]">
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
                          {/* Background layer */}
                          <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] z-0 rounded-[10px]" />
                          <Input 
                            type="number" 
                            min="0" 
                            placeholder="0" 
                            {...field} 
                            value={field.value ?? 0} 
                            onChange={(e) => {
                              const val = e.target.value;
                              field.onChange(val === "" ? 0 : Number(val) || 0);
                            }} 
                            className="h-[50px] relative z-10 bg-transparent border-0 text-[#f9faff]"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          />
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                </div>

                {/* Description */}
                <FormField control={form.control} name="description" render={({ field }) => (
                  <FormItem className="mb-6">
                    <FormLabel className="text-[12px] leading-[20px] text-[#f9faff] mb-2 block" style={{ fontFamily: "'Aeonik', sans-serif" }}>Description (optional)</FormLabel>
                    <FormControl>
                      <div className="relative overflow-hidden rounded-[10px] shadow-[inset_0_0_10px_rgba(255,255,255,0.1)]">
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
                        {/* Background layer */}
                        <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] z-0 rounded-[10px]" />
                        <Textarea rows={4} {...field} value={field.value || ""} className="min-h-[110px] relative z-10 bg-transparent border-0 text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }} />
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />

                <div className="mb-6"><div className="bg-[rgba(38,52,83,0.5)] h-px w-full" /></div>

                <div className="flex gap-[10px] items-center justify-center">
                  <button 
                    type="button" 
                    onClick={() => onOpenChange(false)} 
                    className="relative bg-transparent h-[46px] w-[163px] border-0 rounded-[14px] hover:opacity-80 transition-opacity overflow-hidden shadow-[inset_0_0_10px_rgba(255,255,255,0.1)]"
                    style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                  >
                    {/* Liquid-button border effect */}
                    <div 
                      className="absolute inset-0 z-0"
                      style={{
                        padding: '1px',
                        borderRadius: '14px',
                        background: 'linear-gradient(-45deg, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0.15) 25%, rgba(255,255,255,0.05) 50%, rgba(255,255,255,0.15) 75%, rgba(255,255,255,0.4) 100%)',
                        WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                        WebkitMaskComposite: 'xor',
                        mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                        maskComposite: 'exclude',
                        pointerEvents: 'none'
                      }}
                    />
                    {/* Background layers */}
                    <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] z-0 rounded-[14px]" />
                    <div className="absolute inset-0 bg-[rgba(255,62,122,0.1)] z-0 rounded-[14px]" />
                    <div className="absolute flex items-center justify-center h-[24px] left-[calc(50%+0.5px)] top-1/2 -translate-x-1/2 -translate-y-1/2 z-10">
                      <span className="text-[#ff3e7a] text-[12px] leading-[24px]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>Cancel</span>
                    </div>
                  </button>
                  <button 
                    type="submit" 
                    disabled={isPending}
                    className="relative bg-transparent h-[46px] w-[163px] border-0 rounded-[14px] hover:opacity-80 transition-opacity overflow-hidden shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] disabled:opacity-50 disabled:cursor-not-allowed"
                    style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                  >
                    {/* Liquid-button border effect */}
                    <div 
                      className="absolute inset-0 z-0"
                      style={{
                        padding: '1px',
                        borderRadius: '14px',
                        background: 'linear-gradient(-45deg, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0.15) 25%, rgba(255,255,255,0.05) 50%, rgba(255,255,255,0.15) 75%, rgba(255,255,255,0.4) 100%)',
                        WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                        WebkitMaskComposite: 'xor',
                        mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                        maskComposite: 'exclude',
                        pointerEvents: 'none'
                      }}
                    />
                    {/* Background layers */}
                    <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] z-0 rounded-[14px]" />
                    <div 
                      className="absolute inset-0 z-0 rounded-[14px]"
                      style={{
                        backgroundImage: "linear-gradient(164.24047783310715deg, rgba(178, 76, 255, 0.1) 0%, rgba(255, 63, 191, 0.1) 50%, rgba(47, 140, 255, 0.1) 100%)"
                      }}
                    />
                    <div className="absolute flex gap-[8px] items-center justify-center h-[24px] left-[calc(50%+0.5px)] top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 whitespace-nowrap">
                      <Plus className="w-5 h-5 text-[#f9faff] shrink-0" />
                      <span className="text-[#f9faff] text-[12px] leading-[24px] text-center whitespace-nowrap" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>{shift ? "Update Shift" : "Create Shift"}</span>
                    </div>
                  </button>
                </div>
              </form>
            </Form>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
