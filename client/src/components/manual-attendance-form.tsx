import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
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
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { fromCompanyTimezone } from "@/lib/timezone";
import { useCompanyTimezone } from "@/hooks/useCompanyTimezone";
import type { Employee } from "@shared/schema";
import { z } from "zod";
import { ChevronDown, Calendar } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import DatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import "@/datepicker-custom.css";

const manualAttendanceSchema = z.object({
  employeeId: z.coerce.number().min(1, "Please select an employee"),
  clockIn: z.string().min(1, "Clock-in time is required"),
  clockOut: z.string().optional(),
  biometricStatus: z.enum(["manual", "success", "failed"]).default("manual"),
});

type ManualAttendanceFormProps = {
  onSuccess?: () => void;
};

export function ManualAttendanceForm({ onSuccess }: ManualAttendanceFormProps) {
  const { toast } = useToast();
  const companyTimezone = useCompanyTimezone();
  const [showConfirm, setShowConfirm] = useState(false);
  const [pendingData, setPendingData] = useState<z.infer<typeof manualAttendanceSchema> | null>(null);

  const { data: employees } = useQuery<Employee[]>({
    queryKey: ["/api/employees"],
  });

  const form = useForm<z.infer<typeof manualAttendanceSchema>>({
    resolver: zodResolver(manualAttendanceSchema),
    defaultValues: {
      biometricStatus: "manual",
    },
  });

  const mutation = useMutation({
    mutationFn: async (data: z.infer<typeof manualAttendanceSchema>) => {
      // Convert from company timezone to UTC for storage
      const clockInDate = new Date(data.clockIn);
      const clockOutDate = data.clockOut ? new Date(data.clockOut) : null;
      
      // Convert to UTC if timezone is not UTC
      const clockInUTC = companyTimezone !== "UTC" 
        ? fromCompanyTimezone(clockInDate, companyTimezone)
        : clockInDate;
      const clockOutUTC = clockOutDate && companyTimezone !== "UTC"
        ? fromCompanyTimezone(clockOutDate, companyTimezone)
        : clockOutDate;
      
      return await apiRequest("POST", "/api/attendance", {
        ...data,
        clockIn: clockInUTC.toISOString(),
        clockOut: clockOutUTC ? clockOutUTC.toISOString() : null,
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
      <form onSubmit={form.handleSubmit(onSubmit)} className="relative flex flex-col gap-[8px]">
        {/* Employee Field */}
        <FormField
          control={form.control}
          name="employeeId"
          render={({ field }) => (
            <FormItem className="mb-0">
              <FormLabel 
                className="text-[14px] leading-[20px] text-[#f9faff] mb-2 block"
                style={{ fontFamily: "'Aeonik', sans-serif" }}
              >
                Employee
              </FormLabel>
              <Select
                onValueChange={(value) => field.onChange(parseInt(value))}
                value={field.value?.toString()}
              >
                <FormControl>
                  <SelectTrigger 
                    data-testid="select-employee"
                    className="h-[50px] bg-[rgba(14,22,42,0.6)] border-0 rounded-[10px] text-sm text-[rgba(195,200,217,0.5)] placeholder:text-[rgba(195,200,217,0.5)] focus:ring-0 focus:ring-offset-0 px-[15px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                    <SelectValue placeholder="Select Employee" />
                  </SelectTrigger>
                </FormControl>
                <SelectContent className="bg-[rgba(14,22,42,0.95)] border-[rgba(38,52,83,0.5)]">
                  {employees?.map((emp) => (
                    <SelectItem 
                      key={emp.id} 
                      value={emp.id.toString()}
                      className="text-[#c3c8d9] hover:bg-[rgba(38,52,83,0.5)]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      {emp.firstName} {emp.lastName} - {emp.employeeId}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormMessage className="[&>*]:font-['Aeonik',sans-serif]" />
            </FormItem>
          )}
        />

        {/* Clock In and Clock Out Fields */}
        <div className="grid grid-cols-2 gap-[16px] mt-[16px]">
          <FormField
            control={form.control}
            name="clockIn"
            render={({ field }) => {
              const dateValue = field.value ? new Date(field.value) : null;
              return (
                <FormItem className="mb-0">
                  <FormLabel 
                    className="text-[14px] leading-[20px] text-[#f9faff] mb-2 block"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                    Clock In
                  </FormLabel>
                <FormControl>
                    <div className="relative">
                      <DatePicker
                        selected={dateValue}
                        onChange={(date) => {
                          if (date) {
                            field.onChange(date.toISOString().slice(0, 16));
                          } else {
                            field.onChange("");
                          }
                        }}
                        showTimeSelect
                        timeFormat="HH:mm"
                        timeIntervals={1}
                        dateFormat="MM/dd/yyyy hh:mm aa"
                        placeholderText="MM/DD/YYYY hh:mm AM"
                        wrapperClassName="w-full"
                        withPortal
                        data-testid="input-clock-in"
                      />
                      <Calendar 
                        className="absolute right-[15px] top-1/2 -translate-y-1/2 w-6 h-6 text-white pointer-events-none z-10" 
                      />
                    </div>
                </FormControl>
                  <FormMessage className="[&>*]:font-['Aeonik',sans-serif]" />
              </FormItem>
              );
            }}
          />

          <FormField
            control={form.control}
            name="clockOut"
            render={({ field }) => {
              const dateValue = field.value ? new Date(field.value) : null;
              return (
                <FormItem className="mb-0">
                  <FormLabel 
                    className="text-[14px] leading-[20px] text-[#f9faff] mb-2 block"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                    Clock Out (Optional)
                  </FormLabel>
                <FormControl>
                    <div className="relative">
                      <DatePicker
                        selected={dateValue}
                        onChange={(date) => {
                          if (date) {
                            field.onChange(date.toISOString().slice(0, 16));
                          } else {
                            field.onChange("");
                          }
                        }}
                        showTimeSelect
                        timeFormat="HH:mm"
                        timeIntervals={1}
                        dateFormat="MM/dd/yyyy hh:mm aa"
                        placeholderText="MM/DD/YYYY hh:mm AM"
                        wrapperClassName="w-full"
                        withPortal
                        data-testid="input-clock-out"
                      />
                      <Calendar 
                        className="absolute right-[15px] top-1/2 -translate-y-1/2 w-6 h-6 text-white pointer-events-none z-10" 
                      />
                    </div>
                </FormControl>
                  <FormMessage className="[&>*]:font-['Aeonik',sans-serif]" />
              </FormItem>
              );
            }}
          />
        </div>

        {/* Create Record Button */}
        <div className="flex justify-end mt-[16px]">
          <PurpleLiquidButton
            type="submit"
            disabled={mutation.isPending}
            data-testid="button-submit-manual-attendance"
            width={122}
            height={40}
            borderRadius={14}
          >
            {mutation.isPending ? "Saving..." : "Create Record"}
          </PurpleLiquidButton>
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
