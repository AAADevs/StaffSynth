import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Building2, Mail, Phone, Search, Users } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

interface DirectoryEmployee {
  id: string;
  employeeId: string;
  firstName: string;
  lastName: string;
  fullName: string;
  email: string;
  phone: string;
  photoUrl: string;
  position: string;
  department?: { id: string; name: string };
}

interface OrgDepartment {
  id: string;
  name: string;
  employees: DirectoryEmployee[];
}

export default function CompanyDirectory() {
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<"directory" | "org">("directory");

  const directoryUrl = useMemo(() => {
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    return `/api/my/directory${params.toString() ? `?${params.toString()}` : ""}`;
  }, [query]);

  const { data: employees = [], isLoading: directoryLoading, error: directoryError } = useQuery<DirectoryEmployee[]>({
    queryKey: ["/api/my/directory", { query }],
    queryFn: async () => {
      const res = await fetch(directoryUrl, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load directory");
      return res.json();
    },
  });

  const { data: departments = [], isLoading: orgLoading, error: orgError } = useQuery<OrgDepartment[]>({
    queryKey: ["/api/my/org-chart"],
    queryFn: async () => {
      const res = await fetch("/api/my/org-chart", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load org chart");
      return res.json();
    },
  });

  const isLoading = mode === "directory" ? directoryLoading : orgLoading;
  const hasError = mode === "directory" ? directoryError : orgError;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative max-w-xl flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8a90a3]" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search by name, email, position, or employee ID"
            className="h-[46px] rounded-[10px] border border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.72)] pl-10 text-[#f9faff] placeholder:text-[#8a90a3] focus-visible:ring-0 focus-visible:ring-offset-0"
            disabled={mode === "org"}
          />
        </div>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={() => setMode("directory")} className={mode === "directory" ? "bg-[rgba(47,140,255,0.18)] text-[#8fc4ff]" : "text-[#c3c8d9]"}>
            Directory
          </Button>
          <Button variant="ghost" onClick={() => setMode("org")} className={mode === "org" ? "bg-[rgba(47,140,255,0.18)] text-[#8fc4ff]" : "text-[#c3c8d9]"}>
            Org Chart
          </Button>
        </div>
      </div>

      {isLoading ? (
        <p className="py-12 text-center text-[#c3c8d9]">Loading company directory...</p>
      ) : hasError ? (
        <p className="py-12 text-center text-[#ff6b9c]">Unable to load directory.</p>
      ) : mode === "directory" ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {employees.length === 0 ? (
            <EmptyState text="No employees found." />
          ) : (
            employees.map((employee) => <EmployeeCard key={employee.id} employee={employee} />)
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {departments.length === 0 ? (
            <EmptyState text="No departments found." />
          ) : (
            departments.map((department) => (
              <Card key={department.id} className="rounded-[16px] border border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.6)]">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-[#f9faff]">
                    <Building2 className="h-5 w-5 text-[#8fc4ff]" />
                    {department.name}
                    <span className="text-sm font-normal text-[#8a90a3]">({department.employees.length})</span>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                    {department.employees.length === 0 ? (
                      <p className="text-sm text-[#8a90a3]">No active employees in this department.</p>
                    ) : (
                      department.employees.map((employee) => <EmployeeCard key={employee.id} employee={employee} compact />)
                    )}
                  </div>
                </CardContent>
              </Card>
            ))
          )}
        </div>
      )}
    </div>
  );
}

function EmployeeCard({ employee, compact = false }: { employee: DirectoryEmployee; compact?: boolean }) {
  const initials = `${employee.firstName?.[0] ?? ""}${employee.lastName?.[0] ?? ""}`.toUpperCase() || "SS";
  return (
    <Card className="rounded-[16px] border border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.6)]">
      <CardContent className={compact ? "p-4" : "p-5"}>
        <div className="flex items-start gap-3">
          <Avatar className="h-12 w-12 border border-[rgba(91,112,151,0.35)]">
            <AvatarImage src={employee.photoUrl || undefined} alt={employee.fullName} />
            <AvatarFallback className="bg-[rgba(47,140,255,0.22)] text-[#f9faff]">{initials}</AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <h3 className="truncate font-medium text-[#f9faff]">{employee.fullName}</h3>
            <p className="truncate text-sm text-[#c3c8d9]">{employee.position || "Employee"}</p>
            <p className="truncate text-xs text-[#8a90a3]">{employee.department?.name || "No department"} · {employee.employeeId}</p>
          </div>
        </div>
        {!compact && (
          <div className="mt-4 space-y-2 text-sm text-[#c3c8d9]">
            {employee.email && <p className="flex items-center gap-2"><Mail className="h-4 w-4 text-[#8fc4ff]" />{employee.email}</p>}
            {employee.phone && <p className="flex items-center gap-2"><Phone className="h-4 w-4 text-[#8fc4ff]" />{employee.phone}</p>}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function EmptyState({ text }: { text: string }) {
  return (
    <Card className="col-span-full rounded-[16px] border border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.6)]">
      <CardContent className="p-10 text-center">
        <Users className="mx-auto mb-3 h-9 w-9 text-[#8fc4ff]" />
        <p className="text-[#c3c8d9]">{text}</p>
      </CardContent>
    </Card>
  );
}
