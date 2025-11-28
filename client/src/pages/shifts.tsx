import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Plus, Pencil, Trash2, Clock, Calendar, LayoutGrid } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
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

const weekDays = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const weekDayLabels: { [key: string]: string } = {
  monday: "Monday",
  tuesday: "Tuesday",
  wednesday: "Wednesday",
  thursday: "Thursday",
  friday: "Friday",
  saturday: "Saturday",
  sunday: "Sunday",
};

export default function Shifts() {
  const { toast } = useToast();
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [editingShift, setEditingShift] = useState<Shift | null>(null);
  const [viewMode, setViewMode] = useState<"calendar" | "grid">("calendar");
  const [deletingShift, setDeletingShift] = useState<Shift | null>(null);

  // Check user role for permissions
  const { data: currentUser } = useQuery<any>({
    queryKey: ["/api/auth/user"],
  });
  const normalizedRole = currentUser?.role?.toLowerCase().replace(/[\s-]/g, "_");
  const isAdmin = normalizedRole === "admin" || normalizedRole === "super_admin";

  const { data: shifts, isLoading } = useQuery<Shift[]>({
    queryKey: ["/api/shifts"],
  });

  const createMutation = useMutation({
    mutationFn: async (data: InsertShift) => {
      const res = await apiRequest("POST", "/api/shifts", data);
      return await res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/shifts"] });
      setIsCreateDialogOpen(false);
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
      // Convert time format if needed
      const formattedData = { ...data };
      if (data.startTime && data.startTime.includes(':') && data.startTime.split(':').length === 2) {
        formattedData.startTime = `${data.startTime}:00`;
      }
      if (data.endTime && data.endTime.includes(':') && data.endTime.split(':').length === 2) {
        formattedData.endTime = `${data.endTime}:00`;
      }
      
      const res = await apiRequest("PATCH", `/api/shifts/${id}`, formattedData);
      return await res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/shifts"] });
      setEditingShift(null);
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

  function ShiftFormDialog({
    shift,
    open,
    onOpenChange,
    onSubmit,
  }: {
    shift?: Shift;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onSubmit: (data: InsertShift) => void;
  }) {
    const { toast: formToast } = useToast();
    const [showConfirm, setShowConfirm] = useState(false);
    const [pendingData, setPendingData] = useState<InsertShift | null>(null);
    
    const form = useForm<InsertShift>({
      resolver: zodResolver(insertShiftSchema),
      defaultValues: shift || {
        name: "",
        startTime: "09:00:00",
        endTime: "17:00:00",
        daysOfWeek: [],
        description: "",
        clockInLateMargin: 0,
        clockOutEarlyMargin: 0,
      },
    });

    // Reset form when dialog opens/closes or shift changes
    useEffect(() => {
      if (!open) return;
      
      const defaultValues = shift ? {
        name: shift.name || "",
        startTime: shift.startTime || "09:00:00",
        endTime: shift.endTime || "17:00:00",
        daysOfWeek: Array.isArray(shift.daysOfWeek) ? shift.daysOfWeek : [],
        description: shift.description || "",
        clockInLateMargin: (shift as any).clockInLateMargin || 0,
        clockOutEarlyMargin: (shift as any).clockOutEarlyMargin || 0,
      } : {
        name: "",
        startTime: "09:00:00",
        endTime: "17:00:00",
        daysOfWeek: [],
        description: "",
        clockInLateMargin: 0,
        clockOutEarlyMargin: 0,
      };
      
      form.reset(defaultValues);
      setShowConfirm(false);
      setPendingData(null);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, shift?.id]); // Only depend on shift.id to avoid infinite loops with form object

    const handleSubmit = (data: InsertShift) => {
      // Validate that at least one day is selected
      if (!data.daysOfWeek || data.daysOfWeek.length === 0) {
        formToast({
          title: "Validation Error",
          description: "Please select at least one working day",
          variant: "destructive",
        });
        return;
      }

      // Convert time format from "HH:mm" to "HH:mm:ss" if needed
      const formattedData: InsertShift = {
        ...data,
        startTime: data.startTime.includes(':') && data.startTime.split(':').length === 2 
          ? `${data.startTime}:00` 
          : data.startTime,
        endTime: data.endTime.includes(':') && data.endTime.split(':').length === 2 
          ? `${data.endTime}:00` 
          : data.endTime,
        daysOfWeek: data.daysOfWeek, // Ensure it's an array
      };
      
      setPendingData(formattedData);
      setShowConfirm(true);
    };
    
    const handleConfirm = () => {
      if (pendingData) {
        setShowConfirm(false);
        onSubmit(pendingData);
        setPendingData(null);
      }
    };

    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{shift ? "Edit Shift" : "Create New Shift"}</DialogTitle>
            <DialogDescription>
              {shift
                ? "Update the shift details below."
                : "Add a new shift schedule for employees."}
            </DialogDescription>
          </DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Shift Name</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="e.g., Morning Shift"
                        data-testid="input-shift-name"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <div className="grid grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="startTime"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Start Time</FormLabel>
                      <FormControl>
                        <Input
                          type="time"
                          data-testid="input-shift-start"
                          {...field}
                          value={field.value ? field.value.substring(0, 5) : ""}
                          onChange={(e) => {
                            // Convert "HH:mm" to "HH:mm:ss"
                            const timeValue = e.target.value;
                            field.onChange(timeValue ? `${timeValue}:00` : "");
                          }}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="endTime"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>End Time</FormLabel>
                      <FormControl>
                        <Input
                          type="time"
                          data-testid="input-shift-end"
                          {...field}
                          value={field.value ? field.value.substring(0, 5) : ""}
                          onChange={(e) => {
                            // Convert "HH:mm" to "HH:mm:ss"
                            const timeValue = e.target.value;
                            field.onChange(timeValue ? `${timeValue}:00` : "");
                          }}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              <FormField
                control={form.control}
                name="daysOfWeek"
                render={() => (
                  <FormItem>
                    <FormLabel>Working Days</FormLabel>
                    <div className="grid grid-cols-2 gap-2">
                      {daysOfWeek.map((day) => (
                        <FormField
                          key={day.value}
                          control={form.control}
                          name="daysOfWeek"
                          render={({ field }) => {
                            return (
                              <FormItem
                                key={day.value}
                                className="flex flex-row items-center space-x-2 space-y-0"
                              >
                                <FormControl>
                                  <Checkbox
                                    data-testid={`checkbox-${day.value}`}
                                    checked={field.value?.includes(day.value)}
                                    onCheckedChange={(checked) => {
                                      return checked
                                        ? field.onChange([...(field.value || []), day.value])
                                        : field.onChange(
                                            field.value?.filter(
                                              (value) => value !== day.value
                                            )
                                          );
                                    }}
                                  />
                                </FormControl>
                                <FormLabel className="text-sm font-normal">
                                  {day.label}
                                </FormLabel>
                              </FormItem>
                            );
                          }}
                        />
                      ))}
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="description"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Description (Optional)</FormLabel>
                    <FormControl>
                      <Textarea
                        placeholder="Additional details about this shift..."
                        data-testid="input-shift-description"
                        {...field}
                        value={field.value || ""}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <div className="grid grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="clockInLateMargin"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Clock In Late Margin (minutes)</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          min="0"
                          placeholder="0"
                          data-testid="input-clock-in-late-margin"
                          {...field}
                          value={field.value || 0}
                          onChange={(e) => field.onChange(parseInt(e.target.value) || 0)}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="clockOutEarlyMargin"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Clock Out Early Margin (minutes)</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          min="0"
                          placeholder="0"
                          data-testid="input-clock-out-early-margin"
                          {...field}
                          value={field.value || 0}
                          onChange={(e) => field.onChange(parseInt(e.target.value) || 0)}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onOpenChange(false)}
                  data-testid="button-cancel"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  data-testid="button-submit"
                  disabled={createMutation.isPending || updateMutation.isPending}
                >
                  {createMutation.isPending || updateMutation.isPending
                    ? "Saving..."
                    : shift
                    ? "Update Shift"
                    : "Create Shift"}
                </Button>
              </DialogFooter>
            </form>
          </Form>
          <ConfirmDialog
            open={showConfirm}
            onOpenChange={(open) => {
              setShowConfirm(open);
              if (!open) {
                setPendingData(null);
              }
            }}
            onConfirm={handleConfirm}
            title={shift ? "Update Shift" : "Create Shift"}
            description={
              shift
                ? `Are you sure you want to update the shift "${pendingData?.name}"? This will affect all employees assigned to this shift.`
                : `Are you sure you want to create a new shift "${pendingData?.name}"?`
            }
            confirmText={shift ? "Update" : "Create"}
          />
        </DialogContent>
      </Dialog>
    );
  }

  function CalendarView() {
    if (!shifts || shifts.length === 0) {
      return (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16">
            <Clock className="w-16 h-16 text-muted-foreground mb-4" />
            <p className="text-muted-foreground">No shifts to display</p>
          </CardContent>
        </Card>
      );
    }

    return (
      <Card>
        <CardHeader>
          <CardTitle>Weekly Schedule</CardTitle>
          <CardDescription>
            View all shifts organized by day of the week
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-7 gap-2">
            {weekDays.map((day) => {
              const dayShifts = shifts.filter((shift) =>
                Array.isArray(shift.daysOfWeek) && shift.daysOfWeek.includes(day)
              );

              return (
                <div key={day} className="space-y-2">
                  <div className="p-3 bg-muted rounded-lg text-center">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {weekDayLabels[day].substring(0, 3)}
                    </p>
                  </div>
                  <div className="space-y-2 min-h-[200px]" data-testid={`calendar-day-${day}`}>
                    {dayShifts.length === 0 ? (
                      <div className="p-3 bg-muted/30 rounded-lg text-center">
                        <p className="text-xs text-muted-foreground">No shifts</p>
                      </div>
                    ) : (
                      dayShifts.map((shift) => (
                        <Card
                          key={shift.id}
                          className="p-3 hover-elevate cursor-pointer"
                          onClick={() => setEditingShift(shift)}
                          data-testid={`calendar-shift-${shift.id}-${day}`}
                        >
                          <div className="space-y-1">
                            <p className="text-xs font-semibold text-foreground truncate">
                              {shift.name}
                            </p>
                            <div className="flex items-center gap-1 text-xs text-muted-foreground">
                              <Clock className="w-3 h-3" />
                              <span>
                                {shift.startTime.substring(0, 5)} - {shift.endTime.substring(0, 5)}
                              </span>
                            </div>
                          </div>
                        </Card>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>
    );
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="text-muted-foreground">Loading shifts...</div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-foreground">Shift Management</h1>
          <p className="text-muted-foreground mt-1">
            Manage work schedules and assign employees to shifts
          </p>
        </div>
        <div className="flex gap-3">
          <Tabs value={viewMode} onValueChange={(v) => setViewMode(v as "calendar" | "grid")}>
            <TabsList>
              <TabsTrigger value="calendar" data-testid="tab-calendar">
                <Calendar className="w-4 h-4 mr-2" />
                Calendar
              </TabsTrigger>
              <TabsTrigger value="grid" data-testid="tab-grid">
                <LayoutGrid className="w-4 h-4 mr-2" />
                Grid
              </TabsTrigger>
            </TabsList>
          </Tabs>
          {isAdmin && (
            <Button
              onClick={() => setIsCreateDialogOpen(true)}
              data-testid="button-create-shift"
            >
              <Plus className="w-4 h-4 mr-2" />
              Create Shift
            </Button>
          )}
        </div>
      </div>

      {shifts && shifts.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16">
            <Clock className="w-16 h-16 text-muted-foreground mb-4" />
            <h3 className="text-lg font-semibold text-foreground mb-2">
              No shifts configured
            </h3>
            <p className="text-muted-foreground text-center max-w-md mb-6">
              Create your first shift schedule to organize employee work hours and improve
              attendance management.
            </p>
            <Button onClick={() => setIsCreateDialogOpen(true)} data-testid="button-create-first-shift">
              <Plus className="w-4 h-4 mr-2" />
              Create First Shift
            </Button>
          </CardContent>
        </Card>
      ) : viewMode === "calendar" ? (
        <CalendarView />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {shifts?.map((shift) => (
            <Card key={shift.id} className="hover-elevate" data-testid={`card-shift-${shift.id}`}>
              <CardHeader>
                <div className="flex items-start justify-between">
                  <div className="space-y-1 flex-1">
                    <CardTitle className="text-lg">{shift.name}</CardTitle>
                    <CardDescription className="flex items-center gap-2">
                      <Clock className="w-3 h-3" />
                      {shift.startTime.substring(0, 5)} - {shift.endTime.substring(0, 5)}
                    </CardDescription>
                  </div>
                  {isAdmin && (
                    <div className="flex gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => setEditingShift(shift)}
                        data-testid={`button-edit-${shift.id}`}
                      >
                        <Pencil className="w-4 h-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => setDeletingShift(shift)}
                        data-testid={`button-delete-${shift.id}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  )}
                </div>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground mb-2">
                      Working Days
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {Array.isArray(shift.daysOfWeek) && shift.daysOfWeek.map((day) => (
                        <Badge key={day} variant="secondary" className="text-xs" data-testid={`badge-day-${day}`}>
                          {day.charAt(0).toUpperCase() + day.slice(1, 3)}
                        </Badge>
                      ))}
                    </div>
                  </div>
                  {shift.description && (
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground mb-1">
                        Description
                      </p>
                      <p className="text-sm text-foreground">{shift.description}</p>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <ShiftFormDialog
        open={isCreateDialogOpen}
        onOpenChange={(open) => {
          setIsCreateDialogOpen(open);
          if (!open) {
            // Reset form state when dialog closes
            queryClient.invalidateQueries({ queryKey: ["/api/shifts"] });
          }
        }}
        onSubmit={(data) => {
          createMutation.mutate(data, {
            onSuccess: () => {
              setIsCreateDialogOpen(false);
            }
          });
        }}
      />

      {editingShift && (
        <ShiftFormDialog
          shift={editingShift}
          open={!!editingShift}
          onOpenChange={(open) => {
            if (!open) {
              setEditingShift(null);
            }
          }}
          onSubmit={(data) => {
            updateMutation.mutate(
              { id: editingShift.id, data },
              {
                onSuccess: () => {
                  setEditingShift(null);
                }
              }
            );
          }}
        />
      )}
      
      <ConfirmDialog
        open={!!deletingShift}
        onOpenChange={(open) => !open && setDeletingShift(null)}
        onConfirm={() => {
          if (deletingShift) {
            deleteMutation.mutate(deletingShift.id);
            setDeletingShift(null);
          }
        }}
        title="Delete Shift"
        description={`Are you sure you want to delete the shift "${deletingShift?.name}"? This will remove the shift assignment from all employees. This action cannot be undone.`}
        confirmText="Delete"
        variant="destructive"
      />
    </div>
  );
}
