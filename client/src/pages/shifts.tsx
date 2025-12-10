import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import { Plus, Pencil, Trash2, Clock, X } from "lucide-react";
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
import { insertShiftSchema, type Shift, type InsertShift } from "@shared/schema";
import { useToast } from "@/hooks/use-toast";
import { Checkbox } from "@/components/ui/checkbox";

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

  // Check user role for permissions
  const { data: currentUser } = useQuery<any>({
    queryKey: ["/api/auth/user"],
  });
  const normalizedRole = currentUser?.role?.toLowerCase().replace(/[\s-]/g, "_");
  const isAdmin = normalizedRole === "admin" || normalizedRole === "super_admin";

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
    mutationFn: async ({ id, data }: { id: number; data: Partial<InsertShift> }) => {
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
    onSuccess: () => {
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
    mutationFn: async (id: number) => {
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

  const handleUpdate = async (id: number, data: any) => {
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
    <div className="relative w-full" style={{ fontFamily: "'Aeonik', sans-serif" }}>
      {/* Header Section */}
      <div className="relative flex items-center justify-between mb-6">
        <h2 className="text-[16px] leading-[24px] text-[#f9faff]">All Shifts</h2>
        {isAdmin && (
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
            <Card key={shift.id} className="hover-elevate">
              <CardHeader>
                <div className="flex items-start justify-between">
                  <div className="space-y-1 flex-1">
                    <CardTitle className="text-lg">{shift.name}</CardTitle>
                    <CardDescription className="flex items-center gap-2">
                      <Clock className="w-3 h-3" />
                      {shift.startTime?.substring(0, 5)} - {shift.endTime?.substring(0, 5)}
                    </CardDescription>
                  </div>
                  {isAdmin && (
                    <div className="flex gap-1">
                      <button
                        onClick={() => setEditingShift(shift)}
                        className="w-[30px] h-[30px] rounded-full bg-[rgba(255,255,255,0.06)] border border-[rgba(255,255,255,0.1)] flex items-center justify-center hover:opacity-80 transition-opacity"
                      >
                        <Pencil className="w-4 h-4 text-[#c3c8d9]" />
                      </button>
                      <button
                        onClick={() => setDeletingShift(shift)}
                        className="w-[30px] h-[30px] rounded-full bg-[rgba(255,62,122,0.06)] border border-[rgba(255,62,122,0.1)] flex items-center justify-center hover:opacity-80 transition-opacity"
                      >
                        <Trash2 className="w-4 h-4 text-[#ff3e7a]" />
                      </button>
                    </div>
                  )}
                </div>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground mb-2">Working Days</p>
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
                            <Badge key={day} variant="secondary" className="text-xs">
                              {dayLabels[day.toLowerCase()] || day.charAt(0).toUpperCase() + day.slice(1, 3)}
                            </Badge>
                          );
                        })
                      ) : (
                        <span className="text-xs text-muted-foreground">No days selected</span>
                      )}
                    </div>
                  </div>
                  {shift.description && (
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground mb-1">Description</p>
                      <p className="text-sm text-foreground">{shift.description}</p>
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-3 pt-2 border-t border-border">
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground mb-1">Clock In Late Margin</p>
                      <p className="text-sm text-foreground">
                        {(() => {
                          const margin = (shift as any).clockInLateMargin;
                          const num = typeof margin === 'number' ? margin : (typeof margin === 'string' ? Number(margin) : 0);
                          return isNaN(num) ? 0 : num;
                        })()} minutes
                      </p>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground mb-1">Clock Out Early Margin</p>
                      <p className="text-sm text-foreground">
                        {(() => {
                          const margin = (shift as any).clockOutEarlyMargin;
                          const num = typeof margin === 'number' ? margin : (typeof margin === 'string' ? Number(margin) : 0);
                          return isNaN(num) ? 0 : num;
                        })()} minutes
                      </p>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16">
            <Clock className="w-16 h-16 text-muted-foreground mb-4" />
            <h3 className="text-lg font-semibold text-foreground mb-2">No shifts configured</h3>
            <p className="text-muted-foreground text-center max-w-md mb-6">
              Create your first shift schedule to organize employee work hours and improve attendance management.
            </p>
            {isAdmin && (
              <PurpleLiquidButton onClick={() => setIsCreateDialogOpen(true)} icon={Plus}>
                Create First Shift
              </PurpleLiquidButton>
            )}
          </CardContent>
        </Card>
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
              workingDays:
                (shift as any).workingDays ||
                (shift as any).daysOfWeek ||
                [],
            }
          : {
              name: "",
              startTime: "09:00:00",
              endTime: "17:00:00",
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
      <DialogContent className="max-w-[524px] p-0 bg-transparent border-0 shadow-none [&>button]:hidden overflow-hidden">
        <DialogHeader className="sr-only">
          <DialogTitle>{shift ? "Edit Shift" : "Add New Shift"}</DialogTitle>
          <DialogDescription>
            {shift ? "Update shift information" : "Create a new shift schedule for employees"}
          </DialogDescription>
        </DialogHeader>
        <div className="relative bg-gradient-to-b from-[rgba(5,8,20,0)] to-[#050814] to-[59.679%] w-[524px] min-h-[454px] rounded-[14px] overflow-hidden flex flex-col">
          <div className="absolute bg-[rgba(8,13,31,0.6)] h-full w-full rounded-[14px]" />
          <div className="absolute bg-[rgba(47,140,255,0.1)] blur-[100px] filter left-[488px] rounded-full w-[256px] h-[256px] top-[580px] pointer-events-none" />
          <div className="relative w-full min-h-[454px] flex flex-col">
            <div className="relative px-[32px] pt-[16px]">
              <div className="flex flex-col gap-1">
                <h2 className="text-[24px] leading-[32px] text-[#f9faff]" style={{ fontWeight: 500 }}>
                  {shift ? "Edit Shift" : "Add New Shift"}
                </h2>
                <p className="text-[14px] leading-[24px] text-[#c3c8d9]">
                  {shift ? "Update shift information" : "Create a new shift schedule for employees"}
                </p>
              </div>
              <DialogClose className="absolute right-[20px] top-[20px] w-6 h-6 flex items-center justify-center text-[#c3c8d9] hover:text-[#f9faff] transition-colors z-10">
                <X className="w-6 h-6" />
              </DialogClose>
            </div>

            <div className="absolute left-1/2 top-[92px] -translate-x-1/2 w-[460px]">
              <div className="bg-[rgba(38,52,83,0.5)] h-px w-full" />
            </div>

            <Form {...form}>
              <form 
                onSubmit={form.handleSubmit(handleSubmit)} 
                className="relative flex-1 flex flex-col px-[32px] pt-[21px] pb-[23px]"
              >
                {/* Name */}
                <FormField control={form.control} name="name" render={({ field }) => (
                  <FormItem className="mb-[15px]">
                    <FormLabel className="text-[12px] leading-[20px] text-[#f9faff] mb-2 block">Shift Name</FormLabel>
                    <FormControl>
                      <Input placeholder="e.g., Morning Shift" {...field} className="h-[50px]" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />

                {/* Times */}
                <div className="grid grid-cols-2 gap-4 mb-[15px]">
                  <FormField control={form.control} name="startTime" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-[12px] leading-[20px] text-[#f9faff] mb-2 block">Start Time</FormLabel>
                      <FormControl>
                        <Input type="time" {...field} value={field.value ? field.value.substring(0,5) : ""} onChange={(e) => {
                          const t = e.target.value;
                          field.onChange(t ? `${t}:00` : "");
                        }} className="h-[50px]" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="endTime" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-[12px] leading-[20px] text-[#f9faff] mb-2 block">End Time</FormLabel>
                      <FormControl>
                        <Input type="time" {...field} value={field.value ? field.value.substring(0,5) : ""} onChange={(e) => {
                          const t = e.target.value;
                          field.onChange(t ? `${t}:00` : "");
                        }} className="h-[50px]" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                </div>

                {/* Working Days */}
                <FormField control={form.control} name={"workingDays" as any} render={({ field }) => (
                  <FormItem className="mb-[15px]">
                    <FormLabel className="text-[12px] leading-[20px] text-[#f9faff] mb-2 block">Working Days</FormLabel>
                    <div className="grid grid-cols-2 gap-2">
                      {daysOfWeek.map((day) => {
                        const isChecked = Array.isArray(field.value) && field.value.includes(day.value);
                        return (
                          <FormItem key={day.value} className="flex flex-row items-center space-x-2 space-y-0">
                            <FormControl>
                              <Checkbox checked={isChecked} onCheckedChange={(checked) => {
                                const currentValue = Array.isArray(field.value) ? [...field.value] : [];
                                if (checked) {
                                  if (!currentValue.includes(day.value)) field.onChange([...currentValue, day.value]);
                                } else {
                                  field.onChange(currentValue.filter((v) => v !== day.value));
                                }
                              }} />
                            </FormControl>
                            <FormLabel className="text-sm font-normal text-[#c3c8d9]">{day.label}</FormLabel>
                          </FormItem>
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
                      <FormLabel className="text-[12px] leading-[20px] text-[#f9faff] mb-2 block">Clock In Late Margin (minutes)</FormLabel>
                      <FormControl>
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
                          className="h-[50px]" 
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="clockOutEarlyMargin" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-[12px] leading-[20px] text-[#f9faff] mb-2 block">Clock Out Early Margin (minutes)</FormLabel>
                      <FormControl>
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
                          className="h-[50px]" 
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                </div>

                {/* Description */}
                <FormField control={form.control} name="description" render={({ field }) => (
                  <FormItem className="mb-6">
                    <FormLabel className="text-[12px] leading-[20px] text-[#f9faff] mb-2 block">Description (optional)</FormLabel>
                    <FormControl>
                      <Textarea rows={4} {...field} value={field.value || ""} className="min-h-[110px]" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />

                <div className="mb-6"><div className="bg-[rgba(38,52,83,0.5)] h-px w-full" /></div>

                <div className="flex gap-[10px] items-center justify-center">
                  <button 
                    type="button" 
                    onClick={() => onOpenChange(false)} 
                    className="relative h-[46px] w-[163px] bg-[rgba(14,22,42,0.8)] border-0 rounded-[14px] text-xs text-[#ff3e7a] hover:opacity-80 transition-opacity overflow-hidden shadow-[inset_0_0_10px_rgba(255,255,255,0.1)]"
                    style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                  >
                    <div 
                      className="absolute inset-0 rounded-[14px] z-0"
                      style={{
                        padding: '1px',
                        background: 'linear-gradient(-45deg, rgba(255,62,122,0.4) 0%, rgba(255,62,122,0.15) 25%, rgba(255,62,122,0.05) 50%, rgba(255,62,122,0.15) 75%, rgba(255,62,122,0.4) 100%)',
                        WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                        WebkitMaskComposite: 'xor',
                        mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                        maskComposite: 'exclude',
                        pointerEvents: 'none'
                      }}
                    />
                    <span className="relative z-10">Cancel</span>
                  </button>
                  <PurpleLiquidButton 
                    type="submit" 
                    disabled={isPending} 
                    icon={Plus} 
                    iconSize={20} 
                    width={163} 
                    height={46} 
                    borderRadius={14} 
                    className="text-xs disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {shift ? "Update" : "Add"} Shift
                  </PurpleLiquidButton>
                </div>
              </form>
            </Form>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
