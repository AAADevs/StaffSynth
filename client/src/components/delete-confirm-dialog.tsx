import { X, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogClose } from "@/components/ui/dialog";

interface DeleteConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  title: string;
  description: string;
  itemName?: string;
  reasonLabel?: string;
  reasonValue?: string;
  onReasonChange?: (value: string) => void;
  reasonRequired?: boolean;
  confirmDisabled?: boolean;
  confirmLabel?: string;
}

export function DeleteConfirmDialog({
  open,
  onOpenChange,
  onConfirm,
  title,
  description,
  itemName,
  reasonLabel,
  reasonValue,
  onReasonChange,
  reasonRequired = false,
  confirmDisabled = false,
  confirmLabel = "Delete",
}: DeleteConfirmDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[520px] p-0 bg-transparent border-0 shadow-none [&>button]:hidden overflow-hidden">
        <div className="relative bg-gradient-to-b from-[rgba(5,8,20,0)] to-[#050814] to-[59.679%] w-[520px] min-h-[295px] rounded-[14px] overflow-hidden flex flex-col">
          {/* Background layers */}
          <div className="absolute bg-[rgba(8,13,31,0.6)] h-full w-full rounded-[14px]" />
          
          {/* Blue blur effect */}
          <div className="absolute bg-[rgba(47,140,255,0.1)] blur-[100px] filter left-[488px] rounded-full w-[256px] h-[256px] top-[580px] pointer-events-none" />
          
          {/* Content */}
          <div className="relative w-full min-h-[295px] flex flex-col items-center pt-[20px] pb-[23px]">
            {/* Close Button */}
            <DialogClose className="absolute right-[20px] top-[20px] w-6 h-6 flex items-center justify-center text-[#c3c8d9] hover:text-[#f9faff] transition-colors z-10">
              <X className="w-6 h-6" />
            </DialogClose>
            
            {/* Delete Icon */}
            <div className="w-[60px] h-[60px] rounded-full bg-[rgba(255,62,122,0.16)] border border-[rgba(255,62,122,0.1)] flex items-center justify-center mb-[15px]">
              <Trash2 className="w-7 h-7 text-[#ff3e7a]" />
            </div>
            
            {/* Title */}
            <h2 
              className="text-[24px] leading-[32px] text-[#f9faff] text-center mb-[8px] px-4"
              style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
            >
              {title}
            </h2>
            
            {/* Description */}
            <p 
              className="w-[403px] text-[14px] leading-[20px] text-[#c3c8d9] text-center mb-[20px] px-4"
              style={{ fontFamily: "'Aeonik', sans-serif" }}
            >
              {description}
            </p>

            {onReasonChange && (
              <div className="w-[403px] mb-[16px] px-4">
                <label className="block text-[12px] leading-[20px] text-[#f9faff] mb-2" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                  {reasonLabel || "Reason"}
                  {reasonRequired && <span className="text-[#ff3e7a]"> *</span>}
                </label>
                <textarea
                  value={reasonValue || ""}
                  onChange={(e) => onReasonChange(e.target.value)}
                  placeholder="Enter reason (min 5 characters)"
                  className="w-full min-h-[70px] px-3 py-2 bg-[rgba(14,22,42,0.8)] border border-[rgba(38,52,83,0.5)] rounded-[8px] text-[#f9faff] text-[13px] placeholder:text-[#8a90a3] focus:outline-none focus:ring-2 focus:ring-[rgba(255,62,122,0.4)] resize-none"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                />
              </div>
            )}
            
            {/* Divider */}
            <div className="w-[460px] mb-[21px]">
              <div className="bg-[rgba(38,52,83,0.5)] h-px w-full" />
            </div>
            
            {/* Action Buttons */}
            <div className="flex gap-[10px] items-center">
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="relative h-[46px] w-[163px] bg-[rgba(14,22,42,0.8)] border-0 rounded-[14px] text-xs text-[#f9faff] hover:opacity-80 transition-opacity overflow-hidden shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] disabled:opacity-50 disabled:cursor-not-allowed"
                style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}
              >
                {/* Liquid-button border effect */}
                <div 
                  className="absolute inset-0 rounded-[14px] z-0"
                  style={{
                    padding: '1px',
                    background: 'linear-gradient(-45deg, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0.15) 25%, rgba(255,255,255,0.05) 50%, rgba(255,255,255,0.15) 75%, rgba(255,255,255,0.4) 100%)',
                    WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                    WebkitMaskComposite: 'xor',
                    mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                    maskComposite: 'exclude',
                    pointerEvents: 'none'
                  }}
                />
                <span className="relative z-10">Cancel</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onConfirm();
                  onOpenChange(false);
                }}
                disabled={confirmDisabled}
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
                <span className="relative z-10">{confirmLabel}</span>
              </button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

