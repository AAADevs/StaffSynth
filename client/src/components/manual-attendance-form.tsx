import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import type { Employee } from "@shared/schema";
import { z } from "zod";
import { Clock } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";

const manualAttendanceSchema = z.object({
  employeeId: z.coerce.number().min(1, "Please select an employee"),
  clockIn: z.string().min(1, "Clock-in time is required"),
  clockOut: z.string().optional(),
  biometricStatus: z.enum(["manual", "success", "failed"]).default("manual"),
  notes: z.string().optional(),
});

type ManualAttendanceFormProps = {
  onSuccess?: () => void;
};

export function ManualAttendanceForm({ onSuccess }: ManualAttendanceFormProps) {
  const { toast } = useToast();
  const [showConfirm, setShowConfirm] = useState(false);
  const [pendingData, setPendingData] = useState<z.infer<typeof manualAttendanceSchema> | null>(null);

  const { data: employees } = useQuery<Employee[]>({
    queryKey: ["/api/employees"],
  });

  const form = useForm<z.infer<typeof manualAttendanceSchema>>({
    resolver: zodResolver(manualAttendanceSchema),
    defaultValues: {
      biometricStatus: "manual",
      notes: "",
    },
  });

  const mutation = useMutation({
    mutationFn: async (data: z.infer<typeof manualAttendanceSchema>) => {
      return await apiRequest("POST", "/api/attendance", {
        ...data,
        clockIn: new Date(data.clockIn).toISOString(),
        clockOut: data.clockOut ? new Date(data.clockOut).toISOString() : null,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/attendance"] });
      queryClient.invalidateQueries({ queryKey: ["/api/attendance/recent"] });
      queryClient.invalidateQueries({ queryKey: ["/api/stats"] });
      toast({
        title: "Success",
        description: "Manual attendance record created successfully",
      });
      form.reset();
      onSuccess?.();
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to create attendance record",
        variant: "destructive",
      });
    },
  });

  const onSubmit = (data: z.infer<typeof manualAttendanceSchema>) => {
    setPendingData(data);
    setShowConfirm(true);
  };

  const handleConfirm = () => {
    if (pendingData) {
      mutation.mutate(pendingData);
    }
  };

  const selectedEmployee = employees?.find((emp) => emp.id === pendingData?.employeeId);

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
        <FormField
          control={form.control}
          name="employeeId"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Employee</FormLabel>
              <Select
                onValueChange={(value) => field.onChange(parseInt(value))}
                value={field.value?.toString()}
              >
                <FormControl>
                  <SelectTrigger data-testid="select-employee">
                    <SelectValue placeholder="Select employee" />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  {employees?.map((emp) => (
                    <SelectItem key={emp.id} value={emp.id.toString()}>
                      {emp.firstName} {emp.lastName} - {emp.employeeId}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />

        <div className="grid grid-cols-2 gap-4">
          <FormField
            control={form.control}
            name="clockIn"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Clock In</FormLabel>
                <FormControl>
                  <Input
                    type="datetime-local"
                    {...field}
                    data-testid="input-clock-in"
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="clockOut"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Clock Out (Optional)</FormLabel>
                <FormControl>
                  <Input
                    type="datetime-local"
                    {...field}
                    value={field.value ?? ""}
                    data-testid="input-clock-out"
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        <FormField
          control={form.control}
          name="notes"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Notes (Optional)</FormLabel>
              <FormControl>
                <Input
                  placeholder="e.g., Entered manually - device offline"
                  {...field}
                  value={field.value ?? ""}
                  data-testid="input-notes"
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <div className="flex justify-end gap-3 pt-4 border-t border-border">
          <Button
            type="submit"
            disabled={mutation.isPending}
            data-testid="button-submit-manual-attendance"
          >
            <Clock className="h-4 w-4 mr-2" />
            {mutation.isPending ? "Saving..." : "Create Record"}
          </Button>
        </div>
      </form>
      <ConfirmDialog
        open={showConfirm}
        onOpenChange={setShowConfirm}
        onConfirm={handleConfirm}
        title="Create Manual Attendance"
        description={`Are you sure you want to create a manual attendance record for ${selectedEmployee?.firstName} ${selectedEmployee?.lastName}?`}
        confirmText="Create"
      />
    </Form>
  );
}
