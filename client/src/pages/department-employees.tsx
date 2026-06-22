import { useState, useEffect } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useRoute, useLocation } from "wouter";
import { ArrowLeft, ArrowRight, Mail, MoveRight, Phone, UserPlus, Users } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { Department, EmployeeWithDepartment } from "@shared/schema";

const PAGE_SIZE = 10;

function PageHeader({
  departmentName,
  onBack,
}: {
  departmentName?: string;
  onBack: () => void;
}) {
  return (
    <div className="relative flex items-center justify-between mb-6 w-full">
      {departmentName ? (
        <h2
          className="text-[20px] leading-[28px] text-[#f9faff]"
          style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
        >
          {departmentName}
        </h2>
      ) : (
        <span />
      )}
      <button
        onClick={onBack}
        className="flex items-center gap-2 text-[#c3c8d9] hover:text-[#f9faff] transition-colors flex-shrink-0"
      >
        <ArrowLeft className="w-4 h-4" />
        <span className="text-[14px]">Back to Departments</span>
      </button>
    </div>
  );
}

export default function DepartmentEmployees() {
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const [, params] = useRoute("/departments/:id");
  const departmentId = params?.id ?? null;
  const [currentPage, setCurrentPage] = useState(1);
  const [targetDepartmentId, setTargetDepartmentId] = useState<string>("");
  const [assignEmployeeId, setAssignEmployeeId] = useState<string>("");

  const { data: departments, isLoading: isLoadingDepartment } = useQuery<Department[]>({
    queryKey: ["/api/departments"],
  });

  const { data: employees, isLoading: isLoadingEmployees } = useQuery<EmployeeWithDepartment[]>({
    queryKey: ["/api/employees"],
  });

  const department = departments?.find((d) => String(d.id) === String(departmentId));
  const isCurrentDepartmentActive =
    (department as (Department & { isActive?: boolean }) | undefined)?.isActive !== false;
  const activeTargetDepartments =
    departments?.filter(
      (dept) =>
        String(dept.id) !== String(departmentId) &&
        (dept as Department & { isActive?: boolean }).isActive !== false,
    ) ?? [];
  const departmentEmployees =
    employees?.filter((emp) => String(emp.departmentId) === String(departmentId)) ?? [];
  const assignableEmployees =
    employees?.filter(
      (emp) =>
        String(emp.departmentId) !== String(departmentId) &&
        String(emp.status ?? "active").toLowerCase() === "active",
    ) ?? [];

  const totalPages = Math.max(1, Math.ceil(departmentEmployees.length / PAGE_SIZE));
  const paginatedEmployees = departmentEmployees.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE,
  );
  const hasPrevPage = currentPage > 1;
  const hasNextPage = currentPage < totalPages;

  useEffect(() => {
    setCurrentPage(1);
  }, [departmentId]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const isLoading = isLoadingDepartment || isLoadingEmployees;
  const goBack = () => setLocation("/departments");

  const buildMovePayload = (
    employee: EmployeeWithDepartment,
    nextDepartmentId: string,
  ) => ({
    employeeId: employee.employeeId,
    firstName: employee.firstName,
    lastName: employee.lastName,
    email: employee.email,
    phone: employee.phone ?? "",
    departmentId: nextDepartmentId,
    shiftId: employee.shiftId,
    position: employee.position ?? "",
    status: employee.status ?? "active",
    biometricId: employee.biometricId ?? undefined,
    salaryType: employee.salaryType ?? "MONTHLY",
    basicSalary: employee.basicSalary ?? 0,
    medicalAllowance: employee.medicalAllowance ?? 0,
    transportationAllowance: employee.transportationAllowance ?? 0,
    overtimeRate: employee.overtimeRate ?? 1.5,
    overtimeEligible:
      (employee as EmployeeWithDepartment & { overtimeEligible?: boolean })
        .overtimeEligible ?? false,
    currency: employee.currency ?? "PKR",
    isExemptEmployee:
      (employee as EmployeeWithDepartment & { isExemptEmployee?: boolean })
        .isExemptEmployee ?? false,
    hourlyRate: employee.hourlyRate ?? undefined,
    overtimeHourlyRate:
      (employee as EmployeeWithDepartment & { overtimeHourlyRate?: unknown })
        .overtimeHourlyRate ?? undefined,
    monthlyTaxDeduction: employee.monthlyTaxDeduction ?? undefined,
  });

  const moveEmployeeMutation = useMutation({
    mutationFn: async ({
      employee,
      nextDepartmentId,
    }: {
      employee: EmployeeWithDepartment;
      nextDepartmentId: string;
    }) => {
      const res = await apiRequest(
        "PATCH",
        `/api/employees/${employee.id}`,
        buildMovePayload(employee, nextDepartmentId),
      );
      return await res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      queryClient.invalidateQueries({ queryKey: ["/api/departments"] });
      setAssignEmployeeId("");
      toast({ title: "Employee moved successfully" });
    },
    onError: (error: Error) => {
      toast({
        title: "Failed to move employee",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const moveAllMutation = useMutation({
    mutationFn: async (nextDepartmentId: string) => {
      await Promise.all(
        departmentEmployees.map((employee) =>
          apiRequest(
            "PATCH",
            `/api/employees/${employee.id}`,
            buildMovePayload(employee, nextDepartmentId),
          ),
        ),
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      queryClient.invalidateQueries({ queryKey: ["/api/departments"] });
      toast({ title: "Employees moved successfully" });
    },
    onError: (error: Error) => {
      toast({
        title: "Failed to move employees",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const canMoveEmployees =
    !!targetDepartmentId &&
    departmentEmployees.length > 0 &&
    !moveEmployeeMutation.isPending &&
    !moveAllMutation.isPending;
  const selectedAssignableEmployee = assignableEmployees.find(
    (employee) => String(employee.id) === assignEmployeeId,
  );
  const canAssignEmployee =
    isCurrentDepartmentActive &&
    !!selectedAssignableEmployee &&
    !moveEmployeeMutation.isPending &&
    !moveAllMutation.isPending;

  if (!departmentId) {
    return (
      <div
        className="relative w-full max-w-none"
        style={{ fontFamily: "'Aeonik', sans-serif" }}
      >
        <PageHeader onBack={goBack} />
        <div className="text-center py-12">
          <p className="text-[#c3c8d9]">Department not found</p>
        </div>
      </div>
    );
  }

  if (isLoadingDepartment) {
    return (
      <div
        className="relative w-full max-w-none"
        style={{ fontFamily: "'Aeonik', sans-serif" }}
      >
        <PageHeader onBack={goBack} />
        <div className="space-y-3">
          {[...Array(3)].map((_, i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </div>
      </div>
    );
  }

  if (!department) {
    return (
      <div
        className="relative w-full max-w-none"
        style={{ fontFamily: "'Aeonik', sans-serif" }}
      >
        <PageHeader onBack={goBack} />
        <div className="text-center py-12">
          <p className="text-[#c3c8d9]">Department not found</p>
        </div>
      </div>
    );
  }

  return (
    <div
      className="relative w-full max-w-none"
      style={{ fontFamily: "'Aeonik', sans-serif" }}
    >
      <PageHeader departmentName={department.name} onBack={goBack} />

      <div className="mb-5 overflow-hidden rounded-[16px] border border-[rgba(38,52,83,0.55)] bg-[linear-gradient(180deg,rgba(8,13,31,0.88)_0%,rgba(5,8,20,0.92)_100%)] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.16),0px_8px_10px_-6px_rgba(0,0,0,0.12)]">
        <div className="flex flex-col gap-2 border-b border-[rgba(38,52,83,0.45)] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[15px] font-medium leading-6 text-[#f9faff]">
              Department assignment tools
            </p>
            <p className="text-[12px] leading-5 text-[#8a90a3]">
              Move employees out before disabling, or assign employees back after enabling.
            </p>
          </div>
          <span
            className={`w-fit rounded-full px-3 py-1 text-[11px] ${
              isCurrentDepartmentActive
                ? "bg-[rgba(92,255,113,0.12)] text-[#c4ffd0]"
                : "bg-[rgba(255,62,122,0.12)] text-[#ff8fab]"
            }`}
          >
            {isCurrentDepartmentActive ? "Active department" : "Disabled department"}
          </span>
        </div>

        <div className="grid gap-4 p-5 xl:grid-cols-2">
          <div className="rounded-[14px] border border-[rgba(38,52,83,0.45)] bg-[rgba(14,22,42,0.48)] p-4">
            <div className="mb-3 flex items-start justify-between gap-4">
              <div>
                <p className="text-[13px] font-medium text-[#f9faff]">
                  Move from this department
                </p>
                <p className="text-[11px] leading-5 text-[#8a90a3]">
                  Choose an active target department for current employees.
                </p>
              </div>
              <MoveRight className="mt-1 h-4 w-4 text-[#2f8cff]" />
            </div>
            <div className="grid gap-3 md:grid-cols-[1fr_auto]">
              <Select value={targetDepartmentId} onValueChange={setTargetDepartmentId}>
                <SelectTrigger className="h-[42px] w-full border-[rgba(38,52,83,0.7)] bg-[rgba(5,8,20,0.72)] text-[#f9faff]">
                  <SelectValue placeholder="Select target department" />
                </SelectTrigger>
                <SelectContent className="border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.95)]">
                  {activeTargetDepartments.map((dept) => (
                    <SelectItem
                      key={dept.id}
                      value={dept.id.toString()}
                      className="text-[#f9faff]"
                    >
                      {dept.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <button
                type="button"
                disabled={!canMoveEmployees}
                onClick={() => targetDepartmentId && moveAllMutation.mutate(targetDepartmentId)}
                className="h-[42px] rounded-[10px] bg-[rgba(47,140,255,0.2)] px-4 text-[12px] font-medium text-[#f9faff] transition-opacity hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Move all
              </button>
            </div>
          </div>

          <div className="rounded-[14px] border border-[rgba(38,52,83,0.45)] bg-[rgba(14,22,42,0.48)] p-4">
            <div className="mb-3 flex items-start justify-between gap-4">
              <div>
                <p className="text-[13px] font-medium text-[#f9faff]">
                  Assign employee to this department
                </p>
                <p className="text-[11px] leading-5 text-[#8a90a3]">
                  Available after this department is enabled.
                </p>
              </div>
              <UserPlus className="mt-1 h-4 w-4 text-[#b24cff]" />
            </div>
            <div className="grid gap-3 md:grid-cols-[1fr_auto]">
              <Select
                value={assignEmployeeId}
                onValueChange={setAssignEmployeeId}
                disabled={!isCurrentDepartmentActive}
              >
                <SelectTrigger className="h-[42px] w-full border-[rgba(38,52,83,0.7)] bg-[rgba(5,8,20,0.72)] text-[#f9faff]">
                  <SelectValue
                    placeholder={
                      isCurrentDepartmentActive
                        ? "Select employee to assign"
                        : "Enable department first"
                    }
                  />
                </SelectTrigger>
                <SelectContent className="border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.95)]">
                  {assignableEmployees.map((employee) => (
                    <SelectItem
                      key={employee.id}
                      value={employee.id.toString()}
                      className="text-[#f9faff]"
                    >
                      {employee.firstName} {employee.lastName} · {employee.employeeId}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <button
                type="button"
                disabled={!canAssignEmployee}
                onClick={() =>
                  selectedAssignableEmployee &&
                  departmentId &&
                  moveEmployeeMutation.mutate({
                    employee: selectedAssignableEmployee,
                    nextDepartmentId: departmentId,
                  })
                }
                className="h-[42px] rounded-[10px] bg-[rgba(178,76,255,0.2)] px-4 text-[12px] font-medium text-[#f9faff] transition-opacity hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Assign here
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="relative w-full bg-[rgba(8,13,31,0.6)] rounded-[16px] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] overflow-hidden">
        {isLoading ? (
          <div className="space-y-3 p-6">
            {[...Array(5)].map((_, i) => (
              <Skeleton key={i} className="h-11 w-full" />
            ))}
          </div>
        ) : departmentEmployees.length > 0 ? (
          <>
            <div className="relative bg-[#080d1f] h-[64px] overflow-hidden rounded-t-[14px]">
              <div className="absolute inset-0 bg-[rgba(14,22,42,0.6)]" />
              <div className="relative flex items-center h-full px-[20px] gap-4 w-full">
                <p className="text-[16px] leading-[24px] text-[#c3c8d9] font-medium flex-[2] min-w-0">Employee</p>
                <p className="text-[16px] leading-[24px] text-[#c3c8d9] font-medium flex-[1] min-w-0">ID</p>
                <p className="text-[16px] leading-[24px] text-[#c3c8d9] font-medium flex-[2] min-w-0">Contact</p>
                <p className="text-[16px] leading-[24px] text-[#c3c8d9] font-medium flex-[1] min-w-0">Shift</p>
                <p className="text-[16px] leading-[24px] text-[#c3c8d9] font-medium flex-[1] min-w-0">Status</p>
                <p className="text-[16px] leading-[24px] text-[#c3c8d9] font-medium flex-[1] min-w-0">Action</p>
              </div>
            </div>

            <div className="relative w-full">
              {paginatedEmployees.map((employee, index) => {
                const isAlternate = index % 2 === 1;
                return (
                  <div
                    key={employee.id}
                    className={`relative h-[56px] overflow-hidden flex items-center px-[20px] gap-4 w-full ${
                      isAlternate ? "bg-[rgba(20,27,43,0.7)]" : "bg-[rgba(38,52,83,0.7)]"
                    }`}
                  >
                    <div className="flex items-center gap-3 flex-[2] min-w-0">
                      <div className="w-[30px] h-[30px] rounded-full bg-white overflow-hidden flex-shrink-0">
                        {employee.photoUrl ? (
                          <img
                            src={
                              employee.photoUrl.startsWith("data:") || employee.photoUrl.startsWith("http")
                                ? employee.photoUrl
                                : employee.photoUrl.startsWith("/")
                                  ? employee.photoUrl
                                  : `/uploads/${employee.photoUrl}`
                            }
                            alt={`${employee.firstName} ${employee.lastName}`}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full bg-gradient-to-br from-[#2f8cff] to-[#b24cff] flex items-center justify-center text-white text-xs font-semibold">
                            {`${employee.firstName?.[0] ?? ""}${employee.lastName?.[0] ?? ""}` || "EE"}
                          </div>
                        )}
                      </div>
                      <p className="text-[14px] leading-[24px] text-[#f9faff] truncate flex-1 min-w-0">
                        {employee.firstName} {employee.lastName}
                      </p>
                    </div>

                    <p className="text-[14px] leading-[24px] text-[#f9faff] truncate flex-[1] min-w-0">
                      {employee.employeeId}
                    </p>

                    <div className="flex-[2] min-w-0">
                      <div className="flex items-center gap-2 mb-0.5">
                        <Mail className="w-3 h-3 text-[#c3c8d9] flex-shrink-0" />
                        <p className="text-[10px] text-[#c3c8d9] truncate">{employee.email}</p>
                      </div>
                      {employee.phone && (
                        <div className="flex items-center gap-2">
                          <Phone className="w-3 h-3 text-[#c3c8d9] flex-shrink-0" />
                          <p className="text-[10px] text-[#c3c8d9] truncate">{employee.phone}</p>
                        </div>
                      )}
                    </div>

                    <p className="text-[14px] leading-[24px] text-[#f9faff] truncate flex-[1] min-w-0">
                      {employee.shift?.name || "N/A"}
                    </p>

                    <div className="flex-[1] min-w-0">
                      <span
                        className={`inline-flex items-center px-3 py-1 rounded-full text-[12px] ${
                          employee.status === "active"
                            ? "bg-[rgba(92,255,113,0.2)] text-[#c4ffd0]"
                            : employee.status === "on_leave"
                              ? "bg-[rgba(255,193,7,0.2)] text-[#ffd966]"
                              : "bg-[rgba(255,62,122,0.2)] text-[#ff8fab]"
                        }`}
                      >
                        {employee.status === "active"
                          ? "Active"
                          : employee.status === "on_leave"
                            ? "On Leave"
                            : "Inactive"}
                      </span>
                    </div>

                    <div className="flex-[1] min-w-0">
                      <button
                        type="button"
                        disabled={!targetDepartmentId || moveEmployeeMutation.isPending || moveAllMutation.isPending}
                        onClick={() =>
                          targetDepartmentId &&
                          moveEmployeeMutation.mutate({
                            employee,
                            nextDepartmentId: targetDepartmentId,
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-[8px] bg-[rgba(47,140,255,0.14)] px-3 py-1.5 text-[12px] text-[#f9faff] transition-opacity hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <MoveRight className="h-3.5 w-3.5" />
                        Move
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between flex-wrap gap-4 px-[20px] py-4 border-t border-[rgba(255,255,255,0.1)]">
                <p className="text-[11px] leading-[24px] text-[#c3c8d9]">
                  Showing {(currentPage - 1) * PAGE_SIZE + 1} -{" "}
                  {Math.min(currentPage * PAGE_SIZE, departmentEmployees.length)} of{" "}
                  {departmentEmployees.length} employees
                </p>

                <div className="flex items-center gap-3">
                  <button
                    onClick={() => hasPrevPage && setCurrentPage((p) => p - 1)}
                    disabled={!hasPrevPage}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-all ${
                      hasPrevPage
                        ? "hover:bg-[rgba(255,255,255,0.1)] cursor-pointer"
                        : "opacity-40 cursor-not-allowed"
                    }`}
                  >
                    <ArrowLeft className="h-4 w-4 text-[#8a90a3]" />
                    <span className="text-[12px] text-[#8a90a3]">Previous</span>
                  </button>

                  <span className="text-[12px] text-[#c3c8d9] px-2">
                    Page {currentPage} of {totalPages}
                  </span>

                  <button
                    onClick={() => hasNextPage && setCurrentPage((p) => p + 1)}
                    disabled={!hasNextPage}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-all ${
                      hasNextPage
                        ? "hover:bg-[rgba(255,255,255,0.1)] cursor-pointer"
                        : "opacity-40 cursor-not-allowed"
                    }`}
                  >
                    <span className="text-[12px] text-[#8a90a3]">Next</span>
                    <ArrowRight className="h-4 w-4 text-[#8a90a3]" />
                  </button>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="text-center py-12">
            <Users className="h-12 w-12 text-[#c3c8d9] mx-auto mb-3" />
            <p className="text-[#c3c8d9]">No employees in this department yet</p>
          </div>
        )}
      </div>

      <p className="text-[14px] text-[#c3c8d9] mt-4 text-right">
        {departmentEmployees.length} employee{departmentEmployees.length !== 1 ? "s" : ""} in this department
      </p>
    </div>
  );
}
