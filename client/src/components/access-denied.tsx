import { ShieldAlert } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";

type AccessDeniedProps = {
  title?: string;
  description?: string;
};

export function AccessDenied({
  title = "Access denied",
  description = "You do not have permission to view this page. Ask an administrator to update your role permissions.",
}: AccessDeniedProps) {
  return (
    <div className="min-h-[360px] w-full flex items-center justify-center">
      <Card className="w-full max-w-md mx-4 bg-[rgba(14,22,42,0.8)] border-[rgba(38,52,83,0.5)]">
        <CardContent className="pt-6">
          <div className="flex gap-3">
            <ShieldAlert className="h-8 w-8 text-[#ff3e7a] shrink-0" />
            <div>
              <h1 className="text-2xl font-bold text-[#f9faff]">{title}</h1>
              <p className="mt-3 text-sm text-[#c3c8d9]">{description}</p>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

