import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogClose,
} from "@/components/ui/dialog";
import { X } from "lucide-react";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";

type SavePayrollDialogProps = {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  employeeName?: string;
  netSalary?: string | number;
  isSaving?: boolean;
};

export default function SavePayrollDialog({
  isOpen,
  onClose,
  onConfirm,
  employeeName,
  netSalary,
  isSaving = false,
}: SavePayrollDialogProps) {
  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && !isSaving && onClose()}>
      <DialogContent className="max-w-[480px] p-0 bg-transparent border-0 shadow-none [&>button]:hidden overflow-hidden">
        <div className="relative bg-gradient-to-b from-[rgba(5,8,20,0)] to-[#050814] rounded-[14px] overflow-hidden">
          <div className="absolute bg-[rgba(8,13,31,0.6)] inset-0 rounded-[14px]" />
          <div className="absolute bg-[rgba(47,140,255,0.1)] blur-[100px] w-[200px] h-[200px] right-0 bottom-0 pointer-events-none" />

          <div className="relative p-8">
            <DialogClose className="absolute right-5 top-5 text-[#c3c8d9] hover:text-[#f9faff]">
              <X className="w-5 h-5" />
            </DialogClose>

            <DialogHeader className="space-y-3 mb-6">
              <DialogTitle
                className="text-[22px] text-[#f9faff] text-center font-medium"
                style={{ fontFamily: "'Aeonik', sans-serif" }}
              >
                Save Payroll Record
              </DialogTitle>
              <DialogDescription
                className="text-[#c3c8d9] text-center text-sm leading-relaxed"
                style={{ fontFamily: "'Aeonik', sans-serif" }}
              >
                Save payroll for{" "}
                <span className="text-[#f9faff] font-medium">{employeeName}</span> with net
                salary of{" "}
                <span className="text-[#2f8cff] font-bold">
                  Rs {Number(netSalary || 0).toLocaleString()}
                </span>
                ? This creates a permanent record.
              </DialogDescription>
            </DialogHeader>

            <div className="h-px w-full bg-[rgba(38,52,83,0.5)] mb-6" />

            <div className="flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={onClose}
                disabled={isSaving}
                className="h-[44px] px-6 rounded-[14px] bg-[rgba(14,22,42,0.8)] text-[#ff3e7a] text-sm hover:opacity-80 transition-opacity disabled:opacity-50 shadow-[inset_0_0_10px_rgba(255,255,255,0.05)]"
                style={{ fontFamily: "'Aeonik', sans-serif" }}
              >
                Cancel
              </button>
              <PurpleLiquidButton onClick={onConfirm} disabled={isSaving} height={44} width={160}>
                {isSaving ? "Saving..." : "Save Record"}
              </PurpleLiquidButton>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
