import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Building2, Network, Search, UserRound, Users } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  employeeDisplayName,
  getOrgTree,
  type ReportingTreeNode,
} from "@/lib/reporting-hierarchy";

export default function OrgChart() {
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<"tree" | "list">("tree");

  const { data: orgTree = [], isLoading, error } = useQuery<ReportingTreeNode[]>({
    queryKey: ["/api/employees/org-tree"],
    queryFn: getOrgTree,
  });

  const flatEmployees = useMemo(() => flattenTree(orgTree), [orgTree]);
  const normalizedQuery = query.trim().toLowerCase();
  const filteredEmployees = normalizedQuery
    ? flatEmployees.filter((employee) =>
        [
          employee.firstName,
          employee.lastName,
          employee.employeeId,
          employee.email,
          employee.position,
          employee.department?.name,
        ]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(normalizedQuery)),
      )
    : flatEmployees;

  return (
    <div className="space-y-6">
      <Card className="rounded-[16px] border border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.6)]">
        <CardContent className="flex flex-col gap-4 p-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-medium text-[#f9faff]">
              <Network className="h-5 w-5 text-[#8fc4ff]" />
              Reporting Hierarchy
            </h2>
            <p className="mt-1 text-sm text-[#c3c8d9]">
              View manager relationships across active employees.
            </p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative min-w-[280px]">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8a90a3]" />
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search employees"
                className="h-[42px] rounded-[10px] border border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.72)] pl-10 text-[#f9faff] placeholder:text-[#8a90a3] focus-visible:ring-0 focus-visible:ring-offset-0"
              />
            </div>
            <div className="flex gap-2">
              <Button
                variant="ghost"
                onClick={() => setMode("tree")}
                className={mode === "tree" ? "bg-[rgba(47,140,255,0.18)] text-[#8fc4ff]" : "text-[#c3c8d9]"}
              >
                Tree
              </Button>
              <Button
                variant="ghost"
                onClick={() => setMode("list")}
                className={mode === "list" ? "bg-[rgba(47,140,255,0.18)] text-[#8fc4ff]" : "text-[#c3c8d9]"}
              >
                List
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {isLoading ? (
        <p className="py-12 text-center text-[#c3c8d9]">Loading org chart...</p>
      ) : error ? (
        <p className="py-12 text-center text-[#ff6b9c]">Unable to load org chart.</p>
      ) : mode === "list" || normalizedQuery ? (
        <Card className="rounded-[16px] border border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.6)]">
          <CardHeader>
            <CardTitle className="text-[#f9faff]">
              {normalizedQuery ? "Search Results" : "Employees"}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {filteredEmployees.length === 0 ? (
              <EmptyState text="No employees found." />
            ) : (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {filteredEmployees.map((employee) => (
                  <EmployeeNodeCard key={employee.id} employee={employee} />
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      ) : orgTree.length === 0 ? (
        <EmptyState text="No active employees found." />
      ) : (
        <div className="space-y-4">
          {orgTree.map((node) => (
            <TreeNode key={node.id} node={node} depth={0} />
          ))}
        </div>
      )}
    </div>
  );
}

function TreeNode({ node, depth }: { node: ReportingTreeNode; depth: number }) {
  return (
    <div className={depth === 0 ? "" : "ml-5 border-l border-[rgba(91,112,151,0.25)] pl-4"}>
      <EmployeeNodeCard employee={node} directReportCount={node.directReports.length} />
      {node.directReports.length > 0 && (
        <div className="mt-3 space-y-3">
          {node.directReports.map((report) => (
            <TreeNode key={report.id} node={report} depth={depth + 1} />
          ))}
        </div>
      )}
    </div>
  );
}

function EmployeeNodeCard({
  employee,
  directReportCount,
}: {
  employee: ReportingTreeNode;
  directReportCount?: number;
}) {
  const fullName = employeeDisplayName(employee);
  const initials = `${employee.firstName?.[0] ?? ""}${employee.lastName?.[0] ?? ""}`.toUpperCase() || "SS";

  return (
    <Card className="rounded-[14px] border border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.6)]">
      <CardContent className="p-4">
        <div className="flex items-start gap-3">
          <Avatar className="h-11 w-11 border border-[rgba(91,112,151,0.35)]">
            <AvatarImage src={employee.photoUrl || undefined} alt={fullName} />
            <AvatarFallback className="bg-[rgba(47,140,255,0.22)] text-[#f9faff]">
              {initials}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <h3 className="truncate font-medium text-[#f9faff]">{fullName}</h3>
            <p className="truncate text-sm text-[#c3c8d9]">{employee.position || "Employee"}</p>
            <p className="truncate text-xs text-[#8a90a3]">
              {employee.department?.name || "No department"} · {employee.employeeId}
            </p>
          </div>
          {directReportCount !== undefined && (
            <Badge className="border border-[rgba(47,140,255,0.3)] bg-[rgba(47,140,255,0.14)] text-[#8fc4ff]">
              {directReportCount}
            </Badge>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function EmptyState({ text }: { text: string }) {
  return (
    <Card className="rounded-[16px] border border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.6)]">
      <CardContent className="p-10 text-center">
        <Users className="mx-auto mb-3 h-9 w-9 text-[#8fc4ff]" />
        <p className="text-[#c3c8d9]">{text}</p>
      </CardContent>
    </Card>
  );
}

function flattenTree(nodes: ReportingTreeNode[]): ReportingTreeNode[] {
  return nodes.flatMap((node) => [node, ...flattenTree(node.directReports)]);
}
