import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import { Plus, Building, Pencil, Power, RotateCcw, X } from "lucide-react";
import { DialogClose } from "@/components/ui/dialog";
import { DeleteConfirmDialog } from "@/components/delete-confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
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
import { Skeleton } from "@/components/ui/skeleton";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { insertDepartmentSchema, type InsertDepartment } from "@/lib/validations";
import type { Department, EntityId } from "@/types";
import { useToast } from "@/hooks/use-toast";

export default function Departments() {
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [editingDepartment, setEditingDepartment] = useState<Department | null>(null);
  const [disablingDepartment, setDisablingDepartment] = useState<Department | null>(null);

  const isDepartmentActive = (department: Department) =>
    (department as Department & { isActive?: boolean }).isActive !== false;

  const { data: departments, isLoading } = useQuery<Department[]>({
    queryKey: ["/api/departments"],
  });

  const createMutation = useMutation({
    mutationFn: async (data: InsertDepartment) => {
      const res = await apiRequest("POST", "/api/departments", data);
      return await res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/departments"] });
      setIsCreateDialogOpen(false);
      toast({ title: "Department created successfully" });
    },
    onError: (error: Error) => {
      toast({
        title: "Failed to create department",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: EntityId; data: Partial<InsertDepartment> }) => {
      const res = await apiRequest("PATCH", `/api/departments/${id}`, data);
      return await res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/departments"] });
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      setEditingDepartment(null);
      toast({ title: "Department updated successfully" });
    },
    onError: (error: Error) => {
      toast({
        title: "Failed to update department",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const disableMutation = useMutation({
    mutationFn: async (id: EntityId) => {
      await apiRequest("DELETE", `/api/departments/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/departments"] });
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      toast({ title: "Department disabled successfully" });
      setDisablingDepartment(null);
    },
    onError: (error: Error) => {
      toast({
        title: "Failed to disable department",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const enableMutation = useMutation({
    mutationFn: async (id: EntityId) => {
      const res = await apiRequest("PATCH", `/api/departments/${id}`, {
        isActive: true,
      });
      return await res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/departments"] });
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      toast({ title: "Department enabled successfully" });
    },
    onError: (error: Error) => {
      toast({
        title: "Failed to enable department",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  function DepartmentFormDialog({
    department,
    open,
    onOpenChange,
    onSubmit,
  }: {
    department?: Department;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onSubmit: (data: InsertDepartment) => void;
  }) {
    const form = useForm<InsertDepartment>({
      resolver: zodResolver(insertDepartmentSchema),
      defaultValues: department || {
        name: "",
        description: "",
      },
    });

    // Reset form when dialog opens/closes or department changes
    useEffect(() => {
      if (open) {
        form.reset(
          department || {
            name: "",
            description: "",
          }
        );
      }
    }, [open, department?.id]); // Only reset when dialog opens or department ID changes

    const handleSubmit = (data: InsertDepartment) => {
      onSubmit(data);
      if (!department) {
        form.reset();
      }
    };

    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-[524px] p-0 bg-transparent border-0 shadow-none [&>button]:hidden overflow-hidden">
          <div className="relative bg-gradient-to-b from-[rgba(5,8,20,0)] to-[#050814] to-[59.679%] w-[524px] min-h-[454px] rounded-[14px] overflow-hidden flex flex-col">
            {/* Background layers */}
            <div className="absolute bg-[rgba(8,13,31,0.6)] h-full w-full rounded-[14px]" />
            
            {/* Blue blur effect */}
            <div className="absolute bg-[rgba(47,140,255,0.1)] blur-[100px] filter left-[488px] rounded-full w-[256px] h-[256px] top-[580px] pointer-events-none" />
            
            {/* Content */}
            <div className="relative w-full min-h-[454px] flex flex-col">
              {/* Header */}
              <div className="relative px-[32px] pt-[16px]">
                <div className="flex flex-col gap-1">
                  <h2 
                    className="text-[24px] leading-[32px] text-[#f9faff]"
                    style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                  >
                    {department ? "Edit Department" : "Add New Department"}
                  </h2>
                  <p 
                    className="text-[14px] leading-[24px] text-[#c3c8d9]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  >
                    {department
                      ? "Update department information"
                      : "Create a new department in your organization"}
                  </p>
                </div>
                
                {/* Close Button */}
                <DialogClose className="absolute right-[20px] top-[20px] w-6 h-6 flex items-center justify-center text-[#c3c8d9] hover:text-[#f9faff] transition-colors z-10">
                  <X className="w-6 h-6" />
                </DialogClose>
              </div>
              
              {/* Divider */}
              <div className="absolute left-1/2 top-[92px] -translate-x-1/2 w-[460px]">
                <div className="bg-[rgba(38,52,83,0.5)] h-px w-full" />
              </div>
              
              {/* Form */}
              <Form {...form}>
                <form onSubmit={form.handleSubmit(handleSubmit)} className="relative flex-1 flex flex-col px-[32px] pt-[21px] pb-[23px]">
                  {/* Department Name Field */}
                  <FormField
                    control={form.control}
                    name="name"
                    render={({ field }) => (
                      <FormItem className="mb-[15px]">
                        <FormLabel 
                          className="text-[12px] leading-[20px] text-[#f9faff] mb-2 block"
                          style={{ fontFamily: "'Aeonik', sans-serif" }}
                        >
                          Department Name
                        </FormLabel>
                        <FormControl>
                          <Input 
                            placeholder="e.g., Software Engineer" 
                            {...field}
                            className="h-[50px] bg-[rgba(14,22,42,0.6)] border-0 rounded-[10px] text-sm text-[rgba(195,200,217,0.5)] placeholder:text-[rgba(195,200,217,0.5)] focus-visible:ring-0 focus-visible:ring-offset-0 px-[15px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)]"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          />
                        </FormControl>
                        <FormMessage className="[&>*]:font-['Aeonik',sans-serif]" />
                      </FormItem>
                    )}
                  />
                  
                  {/* Description Field */}
                  <FormField
                    control={form.control}
                    name="description"
                    render={({ field }) => (
                      <FormItem className="mb-6">
                        <FormLabel 
                          className="text-[12px] leading-[20px] text-[#f9faff] mb-2 block"
                          style={{ fontFamily: "'Aeonik', sans-serif" }}
                        >
                          Description (optional)
                        </FormLabel>
                        <FormControl>
                          <Textarea
                            placeholder="Write here..."
                            rows={4}
                            {...field}
                            value={field.value || ""}
                            className="min-h-[110px] bg-[rgba(14,22,42,0.6)] border-0 rounded-[10px] text-sm text-[rgba(195,200,217,0.5)] placeholder:text-[rgba(195,200,217,0.5)] focus-visible:ring-0 focus-visible:ring-offset-0 px-[15px] py-[15px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] resize-none"
                            style={{ fontFamily: "'Aeonik', sans-serif" }}
                          />
                        </FormControl>
                        <FormMessage className="[&>*]:font-['Aeonik',sans-serif]" />
                      </FormItem>
                    )}
                  />
                  
                  {/* Divider */}
                  <div className="mb-6">
                    <div className="bg-[rgba(38,52,83,0.5)] h-px w-full" />
                  </div>
                  
                  {/* Action Buttons */}
                  <div className="flex gap-[10px] items-center justify-center">
                    <button
                      type="button"
                      onClick={() => {
                        form.reset();
                        onOpenChange(false);
                      }}
                      className="relative h-[46px] w-[163px] bg-[rgba(14,22,42,0.8)] border-0 rounded-[14px] text-xs text-[#ff3e7a] hover:opacity-80 transition-opacity overflow-hidden shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] disabled:opacity-50 disabled:cursor-not-allowed"
                      style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
                    >
                      {/* Liquid-button border effect */}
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
                      disabled={createMutation.isPending || updateMutation.isPending}
                      icon={Plus}
                      iconSize={20}
                      width={163}
                      height={46}
                      borderRadius={14}
                      className="text-xs disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {department ? "Update" : "Add"} Department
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

  return (
    <div className="relative w-full max-w-none" style={{ fontFamily: "'Aeonik', sans-serif" }}>
      {/* Header Section */}
      <div className="relative flex items-center justify-between mb-6">
        {/* Title */}
        <h2 className="text-[16px] leading-[24px] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
          All Departments
        </h2>
        
        {/* Add Departments Button */}
        <PurpleLiquidButton
          onClick={() => setIsCreateDialogOpen(true)}
          icon={Plus}
          iconSize={20}
          width={171}
        >
          Add Departments
        </PurpleLiquidButton>
        <DepartmentFormDialog
          department={undefined}
          open={isCreateDialogOpen}
          onOpenChange={setIsCreateDialogOpen}
          onSubmit={(data) => createMutation.mutate(data)}
        />
      </div>

      {/* Departments List */}
      {isLoading ? (
        <div className="space-y-3">
          {[...Array(3)].map((_, i) => (
            <Skeleton key={i} className="h-20 w-full" />
          ))}
        </div>
      ) : departments && departments.length > 0 ? (
        <div className="space-y-3">
          {departments.map((dept, index) => (
            <div
              key={dept.id}
              role="button"
              tabIndex={0}
              onClick={() => setLocation(`/departments/${dept.id}`)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setLocation(`/departments/${dept.id}`);
                }
              }}
              className={`relative min-h-[100px] py-4 overflow-hidden rounded-[14px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] cursor-pointer hover:opacity-95 transition-opacity ${!isDepartmentActive(dept) ? "opacity-60" : ""}`}
              style={{ backgroundColor: 'rgba(8,13,31,0.2)' }}
            >
              {/* Background blur effects */}
              <div className="absolute bg-[rgba(178,76,255,0.4)] blur-[100px] filter left-[-19px] rounded-[10px] w-[137px] h-[137px] top-[-34.5px]" />
              <div className="absolute bg-[rgba(47,140,255,0.4)] blur-[100px] filter h-[92px] left-[806px] rounded-[10px] top-[34px] w-[376px]" />
              
              {/* Inner container */}
              <div className="absolute inset-0 bg-[rgba(14,22,42,0.6)] rounded-[14px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)]" />
              
              {/* Content */}
              <div className="relative h-full flex items-center py-2">
                {/* Left side - Department Info */}
                <div className="flex-1 pl-[50px]">
                  {/* Department Name */}
                  <p 
                    className="text-[20px] text-[#c3c8d9] mb-0"
                    style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500, fontSize: '20px', lineHeight: '24px' }}
                  >
                    {dept.name}
                    {!isDepartmentActive(dept) && (
                      <span className="ml-3 rounded-full bg-[rgba(255,62,122,0.12)] px-3 py-1 text-xs text-[#ff3e7a]">
                        Disabled
                      </span>
                    )}
                  </p>
                  
                  {/* Description */}
                  {dept.description && (
                    <p 
                      className="text-[#c3c8d9] mt-1 mb-1"
                      style={{ fontFamily: "'Aeonik', sans-serif", fontSize: '14px', lineHeight: '20px' }}
                    >
                      {dept.description}
                    </p>
                  )}
                  
                  {/* Created Date */}
                  <p 
                    className="text-[#c3c8d9] mt-0"
                    style={{ fontFamily: "'Aeonik', sans-serif", fontSize: '12px', lineHeight: '16px' }}
                  >
                    Created at {dept.createdAt ? new Date(dept.createdAt).toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' }) : "—"}
                  </p>
                </div>
                
                {/* Right side - Actions */}
                <div className="flex items-center gap-[40px] pr-[20px]">
                  {/* Divider Line */}
                  <div className="w-px h-[60px] bg-[rgba(38,52,83,0.5)]" />
                  
                  {/* Edit Button */}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditingDepartment(dept);
                    }}
                    className="w-[30px] h-[30px] rounded-full bg-[rgba(255,255,255,0.06)] border border-[rgba(255,255,255,0.1)] flex items-center justify-center hover:opacity-80 transition-opacity z-10"
                  >
                    <Pencil className="w-4 h-4 text-[#c3c8d9]" />
                  </button>
                  
                  {isDepartmentActive(dept) ? (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setDisablingDepartment(dept);
                      }}
                      className="w-[30px] h-[30px] rounded-full bg-[rgba(255,62,122,0.06)] border border-[rgba(255,62,122,0.1)] flex items-center justify-center hover:opacity-80 transition-opacity z-10"
                      title="Disable department"
                    >
                      <Power className="w-4 h-4 text-[#ff3e7a]" />
                    </button>
                  ) : (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        enableMutation.mutate(dept.id);
                      }}
                      className="w-[30px] h-[30px] rounded-full bg-[rgba(74,222,128,0.08)] border border-[rgba(74,222,128,0.16)] flex items-center justify-center hover:opacity-80 transition-opacity z-10"
                      title="Enable department"
                    >
                      <RotateCcw className="w-4 h-4 text-[#4ade80]" />
                    </button>
                  )}
                  
                  {/* Vertical Bar Indicator */}
                  <div className="w-[5px] h-[71px] bg-[#263453] rounded-[10px]" />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="text-center py-12">
          <Building className="h-12 w-12 text-[#c3c8d9] mx-auto mb-3" />
          <p className="text-[#c3c8d9] mb-2" style={{ fontFamily: "'Aeonik', sans-serif" }}>No departments found</p>
          <button
            onClick={() => setIsCreateDialogOpen(true)}
            className="relative h-[36px] px-4 bg-transparent rounded-[10px] overflow-hidden hover:opacity-80 transition-opacity shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] border border-[rgba(38,52,83,0.3)]"
          >
            <span className="text-[14px] text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Create First Department
            </span>
          </button>
        </div>
      )}

      {/* Edit Dialog */}
      {editingDepartment && (
        <DepartmentFormDialog
          department={editingDepartment}
          open={!!editingDepartment}
          onOpenChange={(open) => !open && setEditingDepartment(null)}
          onSubmit={(data) =>
            updateMutation.mutate({ id: editingDepartment.id, data })
          }
        />
      )}

      {/* Disable Confirmation */}
      <DeleteConfirmDialog
        open={!!disablingDepartment}
        onOpenChange={(open) => !open && setDisablingDepartment(null)}
        onConfirm={() => {
          if (disablingDepartment) {
            disableMutation.mutate(disablingDepartment.id);
          }
        }}
        title="Disable Department"
        description={disablingDepartment ? `Before disabling "${disablingDepartment.name}", all active employees must be deleted or reassigned to another department. Historical records will remain available.` : ""}
        itemName={disablingDepartment?.name}
        confirmLabel="Disable"
      />
    </div>
  );
}