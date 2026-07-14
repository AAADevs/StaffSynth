import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { apiRequest } from "@/lib/queryClient";
import type { EmployeeWithDepartment } from "@/types";
import {
  getEmployeeStatusBadgeStyles,
  getEmployeeStatusLabel,
} from "@/lib/employee-status-styles";

type DisabledEmployee = EmployeeWithDepartment & {
  offboardedAt?: string | Date | null;
  offboarding?: {
    reasonForLeaving?: string;
    lastWorkingDay?: string | Date;
    noticePeriod?: string | null;
    effectiveTerminationDate?: string | Date | null;
    exitType?: string | null;
    rehireEligible?: boolean;
  } | null;
};

function formatDate(value?: string | Date | null) {
  if (!value) return "—";
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString();
}

export default function DisabledEmployees() {
  const [searchTerm, setSearchTerm] = useState("");

  const { data: employees = [], isLoading } = useQuery<DisabledEmployee[]>({
    queryKey: ["/api/employees/disabled"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/employees/disabled");
      if (!res.ok) return [];
      return res.json();
    },
  });

  const filtered = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    if (!term) return employees;
    return employees.filter((employee) => {
      const name = `${employee.firstName || ""} ${employee.lastName || ""}`.toLowerCase();
      return (
        name.includes(term) ||
        String(employee.employeeId || "").toLowerCase().includes(term) ||
        String(employee.email || "").toLowerCase().includes(term)
      );
    });
  }, [employees, searchTerm]);

  return (
    <div className="flex h-full flex-col gap-6 p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1
            className="text-2xl font-medium text-[#f9faff] leading-8"
            style={{ fontFamily: "'Aeonik', sans-serif" }}
          >
            Disabled Employees
          </h1>
          <p
            className="mt-1 text-sm text-[#c3c8d9]"
            style={{ fontFamily: "'Aeonik', sans-serif" }}
          >
            Offboarded employees. Soft-deleted records are not shown here.
          </p>
        </div>
        <div className="relative w-full max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#676d7f]" />
          <Input
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search disabled employees..."
            className="h-[44px] rounded-[12px] border-0 bg-[rgba(14,22,42,0.6)] pl-10 text-[#f9faff]"
            style={{ fontFamily: "'Aeonik', sans-serif" }}
          />
        </div>
      </div>

      <div className="overflow-hidden rounded-[14px] bg-[rgba(8,13,31,0.55)]">
        <div className="flex items-center gap-4 border-b border-[rgba(38,52,83,0.45)] px-5 py-3 text-[11px] uppercase tracking-wide text-[#676d7f]">
          <div className="flex-[1.4]">Employee</div>
          <div className="flex-1">Department</div>
          <div className="flex-1">Reason</div>
          <div className="flex-[0.8]">Last Day</div>
          <div className="flex-[0.8]">Offboarded</div>
          <div className="flex-[0.7]">Status</div>
        </div>

        {isLoading ? (
          <div className="space-y-3 p-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full bg-[rgba(14,22,42,0.8)]" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-16 text-center text-sm text-[#676d7f]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            {searchTerm ? "No matching disabled employees" : "No offboarded employees yet"}
          </div>
        ) : (
          <div className="divide-y divide-[rgba(38,52,83,0.35)]">
            {filtered.map((employee) => {
              const badge = getEmployeeStatusBadgeStyles(employee.status);
              return (
                <div
                  key={String(employee.id)}
                  className="flex items-center gap-4 px-5 py-4 text-sm text-[#f9faff]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                >
                  <div className="flex-[1.4] min-w-0">
                    <p className="truncate font-medium">
                      {employee.firstName} {employee.lastName}
                    </p>
                    <p className="truncate text-xs text-[#676d7f]">{employee.employeeId}</p>
                  </div>
                  <div className="flex-1 truncate text-[#c3c8d9]">
                    {employee.department?.name || "—"}
                  </div>
                  <div className="flex-1 truncate text-[#c3c8d9]">
                    {employee.offboarding?.reasonForLeaving || "—"}
                  </div>
                  <div className="flex-[0.8] text-[#c3c8d9]">
                    {formatDate(employee.offboarding?.lastWorkingDay)}
                  </div>
                  <div className="flex-[0.8] text-[#c3c8d9]">
                    {formatDate(employee.offboardedAt)}
                  </div>
                  <div className="flex-[0.7]">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-1 text-[11px] ${badge.bg} ${badge.text}`}
                    >
                      {getEmployeeStatusLabel(employee.status)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
