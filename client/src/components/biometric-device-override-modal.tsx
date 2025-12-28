import { useState } from "react";
import { AlertCircle, Shield, FileText } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

interface DeviceAccessOverrideModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (overrideReason: string) => void;
  onCancel: () => void;
  isSuperAdmin?: boolean;
}

export function DeviceAccessOverrideModal({
  open,
  onOpenChange,
  onConfirm,
  onCancel,
  isSuperAdmin = false,
}: DeviceAccessOverrideModalProps) {
  const [overrideReason, setOverrideReason] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleConfirm = () => {
    if (!isSuperAdmin && (!overrideReason || overrideReason.trim().length === 0)) {
      return;
    }
    setIsSubmitting(true);
    onConfirm(overrideReason.trim() || "");
    setOverrideReason("");
    setIsSubmitting(false);
  };

  const handleCancel = () => {
    setOverrideReason("");
    onCancel();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-[rgba(14,22,42,0.95)] border-[rgba(38,52,83,0.5)] text-[#f9faff] max-w-md" style={{ fontFamily: "'Aeonik', sans-serif" }}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            <Shield className="w-5 h-5 text-[#b24cff]" />
            Device Access Override Required
          </DialogTitle>
          <DialogDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            Your request IP does not match the device's configured IP address.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          <div className="bg-[rgba(255,62,122,0.1)] border border-[rgba(255,62,122,0.3)] rounded-lg p-3 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-[#ff3e7a] flex-shrink-0 mt-0.5" />
            <p className="text-xs text-[#c3c8d9] leading-relaxed" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              This action will be logged for audit and compliance purposes. All override access attempts are recorded with your user ID, role, IP address, and timestamp.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="overrideReason" className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Override Reason {!isSuperAdmin && <span className="text-[#ff3e7a]">*</span>}
            </Label>
            <Textarea
              id="overrideReason"
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
              placeholder={isSuperAdmin ? "Optional: Provide a reason for this override..." : "Required: Provide a reason for this override..."}
              className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.5)] min-h-[80px]"
              style={{ fontFamily: "'Aeonik', sans-serif" }}
            />
            {!isSuperAdmin && (
              <p className="text-xs text-[#8b8fa3]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Admin users must provide a reason for IP override access.
              </p>
            )}
            {isSuperAdmin && (
              <p className="text-xs text-[#8b8fa3]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Super Admin override reason is optional but recommended for audit trail.
              </p>
            )}
          </div>

          <div className="bg-[rgba(38,52,83,0.3)] border border-[rgba(38,52,83,0.5)] rounded-lg p-3 flex items-start gap-2">
            <FileText className="w-4 h-4 text-[#b24cff] flex-shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="text-xs font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Audit Compliance Notice
              </p>
              <p className="text-xs text-[#c3c8d9] leading-relaxed" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                This override will be permanently logged with your user ID, role, IP address, action type, and timestamp. This log cannot be deleted and is used for security audits and compliance reporting.
              </p>
            </div>
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={handleCancel}
            disabled={isSubmitting}
            className="bg-[rgba(8,13,31,0.6)] border-[rgba(38,52,83,0.5)] text-[#f9faff] hover:bg-[rgba(14,22,42,0.8)]"
            style={{ fontFamily: "'Aeonik', sans-serif" }}
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleConfirm}
            disabled={isSubmitting || (!isSuperAdmin && (!overrideReason || overrideReason.trim().length === 0))}
            className="bg-[#b24cff] hover:bg-[#9d3de8] text-white"
            style={{ fontFamily: "'Aeonik', sans-serif" }}
          >
            {isSubmitting ? "Processing..." : "Confirm Override"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

