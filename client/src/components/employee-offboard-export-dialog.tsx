import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Download, FileSpreadsheet, FileText, Loader2, Mail, AlertTriangle } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { cn } from "@/lib/utils";

const LABEL_CLASS = "mb-1 block shrink-0 text-xs leading-5 text-[#f9faff]";
const INPUT_CLASS =
  "h-[50px] bg-[rgba(14,22,42,0.6)] border-0 rounded-[10px] text-sm text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)] focus-visible:ring-0 focus-visible:ring-offset-0 px-[15px]";
const SECONDARY_BTN =
  "relative h-[46px] px-4 bg-[rgba(14,22,42,0.8)] border-0 rounded-[14px] text-xs text-[#c3c8d9] hover:opacity-80 transition-opacity overflow-hidden shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed";

export type OffboardExportEmployee = {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  employeeId?: string | null;
  dataRetentionUntil?: string | null;
  dataRetentionUntilLabel?: string | null;
};

type EmployeeOffboardExportDialogProps = {
  employee: OffboardExportEmployee | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function formatRetentionLabel(employee: OffboardExportEmployee | null): string {
  if (!employee) return "the retention end date";
  if (employee.dataRetentionUntilLabel) return employee.dataRetentionUntilLabel;
  if (employee.dataRetentionUntil) {
    const d = new Date(employee.dataRetentionUntil);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString("en-GB", {
        year: "numeric",
        month: "long",
        day: "numeric",
        timeZone: "UTC",
      });
    }
  }
  return "30 days after offboarding";
}

export function EmployeeOffboardExportDialog({
  employee,
  open,
  onOpenChange,
}: EmployeeOffboardExportDialogProps) {
  const { toast } = useToast();
  const [emailOpen, setEmailOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [includeCsv, setIncludeCsv] = useState(true);
  const [includePdf, setIncludePdf] = useState(true);
  const [downloading, setDownloading] = useState<"csv" | "pdf" | null>(null);

  const employeeName = employee
    ? `${employee.firstName || ""} ${employee.lastName || ""}`.trim() || "Employee"
    : "Employee";
  const retentionLabel = formatRetentionLabel(employee);
  const safeCode = String(employee?.employeeId || employee?.id || "employee").replace(
    /[^a-zA-Z0-9_-]/g,
    "_",
  );

  const emailMutation = useMutation({
    mutationFn: async () => {
      if (!employee?.id) throw new Error("No employee selected");
      const res = await apiRequest("POST", `/api/employees/${employee.id}/offboard-export/email`, {
        email: email.trim(),
        includeCsv,
        includePdf,
      });
      return res.json();
    },
    onSuccess: () => {
      toast({
        title: "Export emailed",
        description: `Offboarding files for ${employeeName} were sent to ${email.trim()}.`,
      });
      setEmailOpen(false);
      setEmail("");
    },
    onError: (error: Error) => {
      toast({
        title: "Email failed",
        description: error.message || "Could not send the export email.",
        variant: "destructive",
      });
    },
  });

  const downloadFile = async (kind: "csv" | "pdf") => {
    if (!employee?.id) return;
    setDownloading(kind);
    try {
      const path =
        kind === "csv"
          ? `/api/employees/${employee.id}/offboard-export/attendance.csv`
          : `/api/employees/${employee.id}/offboard-export/records.pdf`;
      const res = await fetch(path, { credentials: "include" });
      if (!res.ok) {
        const text = await res.text();
        let message = `Failed to download ${kind.toUpperCase()}`;
        try {
          const parsed = JSON.parse(text);
          message = parsed.message || parsed.error || message;
        } catch {
          if (text) message = text;
        }
        throw new Error(message);
      }
      const blob = await res.blob();
      const filename =
        kind === "csv"
          ? `attendance-${safeCode}.csv`
          : `offboard-records-${safeCode}.pdf`;
      downloadBlob(blob, filename);
      toast({
        title: kind === "csv" ? "Attendance CSV downloaded" : "Records PDF downloaded",
        description: `File saved for ${employeeName}.`,
      });
    } catch (error) {
      toast({
        title: "Download failed",
        description: error instanceof Error ? error.message : "Could not download file.",
        variant: "destructive",
      });
    } finally {
      setDownloading(null);
    }
  };

  const canSendEmail =
    Boolean(email.trim()) &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) &&
    (includeCsv || includePdf);

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          className="max-h-[90vh] max-w-[560px] overflow-y-auto border-[rgba(38,52,83,0.5)] bg-[rgba(5,8,20,0.98)] text-[#f9faff] sm:rounded-[18px]"
        >
          <DialogHeader>
            <DialogTitle style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Download Offboarding Records
            </DialogTitle>
            <DialogDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Export {employeeName}
              {employee?.employeeId ? ` (${employee.employeeId})` : ""} data before it is removed.
            </DialogDescription>
          </DialogHeader>

          <div
            className="mt-2 flex gap-3 rounded-[12px] border border-[rgba(255,62,122,0.35)] bg-[rgba(255,62,122,0.08)] p-4"
            role="alert"
          >
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#ff3e7a]" />
            <div className="space-y-1 text-xs leading-5" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              <p className="font-medium text-[#f9faff]">
                This employee record will be permanently deleted from the system on{" "}
                <span className="text-[#ff3e7a]">{retentionLabel}</span>.
              </p>
              <p className="text-[#c3c8d9]">
                Until that date the record stays available in Disabled Employees. After that date all
                related data is hard-deleted from the server. Download or email a copy now if you need
                it for compliance.
              </p>
            </div>
          </div>

          <div className="mt-4 space-y-3">
            <p className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              <strong className="text-[#f9faff]">CSV</strong> — attendance history only.
              <br />
              <strong className="text-[#f9faff]">PDF</strong> — salaries, employment exit history,
              payrolls, loans, documents list, and audit logs.
            </p>

            <button
              type="button"
              className={cn(SECONDARY_BTN, "w-full")}
              disabled={downloading !== null}
              onClick={() => downloadFile("csv")}
              style={{ fontFamily: "'Aeonik', sans-serif" }}
            >
              {downloading === "csv" ? (
                <Loader2 className="relative z-10 h-4 w-4 animate-spin" />
              ) : (
                <FileSpreadsheet className="relative z-10 h-4 w-4" />
              )}
              <span className="relative z-10">Download Attendance CSV</span>
            </button>

            <button
              type="button"
              className={cn(SECONDARY_BTN, "w-full")}
              disabled={downloading !== null}
              onClick={() => downloadFile("pdf")}
              style={{ fontFamily: "'Aeonik', sans-serif" }}
            >
              {downloading === "pdf" ? (
                <Loader2 className="relative z-10 h-4 w-4 animate-spin" />
              ) : (
                <FileText className="relative z-10 h-4 w-4" />
              )}
              <span className="relative z-10">Download Records PDF</span>
            </button>

            <button
              type="button"
              className={cn(SECONDARY_BTN, "w-full")}
              disabled={downloading !== null}
              onClick={() => setEmailOpen(true)}
              style={{ fontFamily: "'Aeonik', sans-serif" }}
            >
              <Mail className="relative z-10 h-4 w-4" />
              <span className="relative z-10">Email Files</span>
            </button>
          </div>

          <div className="mt-6 flex justify-end">
            <PurpleLiquidButton
              type="button"
              onClick={() => onOpenChange(false)}
              width={140}
              height={46}
              borderRadius={14}
              className="text-xs"
            >
              Done
            </PurpleLiquidButton>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={emailOpen} onOpenChange={setEmailOpen}>
        <DialogContent className="max-w-[480px] border-[rgba(38,52,83,0.5)] bg-[rgba(5,8,20,0.98)] text-[#f9faff] sm:rounded-[18px]">
          <DialogHeader>
            <DialogTitle style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Email Offboarding Files
            </DialogTitle>
            <DialogDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Send this employee&apos;s export files to any email address. HR, Admin, or Super Admin
              can use any valid recipient.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 pt-2">
            <div>
              <label className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Recipient email <span className="text-[#ff3e7a]">*</span>
              </label>
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@company.com"
                className={INPUT_CLASS}
                style={{ fontFamily: "'Aeonik', sans-serif" }}
                autoComplete="email"
              />
            </div>

            <div className="space-y-3 rounded-[12px] bg-[rgba(14,22,42,0.45)] p-3">
              <div className="flex items-start gap-3">
                <Checkbox
                  checked={includeCsv}
                  onCheckedChange={(v) => setIncludeCsv(v === true)}
                  className="mt-0.5"
                />
                <div className="text-xs" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  <div className="text-[#f9faff]">Attendance CSV</div>
                  <div className="text-[#676d7f]">Daily attendance history only</div>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Checkbox
                  checked={includePdf}
                  onCheckedChange={(v) => setIncludePdf(v === true)}
                  className="mt-0.5"
                />
                <div className="text-xs" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  <div className="text-[#f9faff]">Records PDF</div>
                  <div className="text-[#676d7f]">
                    Salaries, employment history, payrolls, loans, documents, audit logs
                  </div>
                </div>
              </div>
            </div>

            <p className="text-[11px] leading-4 text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              The email will note that this record is permanently removed on {retentionLabel}. Only
              this employee&apos;s data is included.
            </p>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                className={SECONDARY_BTN}
                disabled={emailMutation.isPending}
                onClick={() => setEmailOpen(false)}
                style={{ fontFamily: "'Aeonik', sans-serif" }}
              >
                Cancel
              </button>
              <PurpleLiquidButton
                type="button"
                onClick={() => emailMutation.mutate()}
                disabled={!canSendEmail || emailMutation.isPending}
                width={160}
                height={46}
                borderRadius={14}
                className="text-xs disabled:cursor-not-allowed disabled:opacity-50"
              >
                {emailMutation.isPending ? (
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Sending...
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-2">
                    <Download className="h-4 w-4" />
                    Send Email
                  </span>
                )}
              </PurpleLiquidButton>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
