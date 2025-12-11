import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import { Button } from "@/components/ui/button";

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmText?: string;
  cancelText?: string;
  variant?: "default" | "destructive";
}

export function ConfirmDialog({
  open,
  onOpenChange,
  onConfirm,
  title,
  description,
  confirmText = "Continue",
  cancelText = "Cancel",
  variant = "default",
}: ConfirmDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent 
        data-testid="confirm-dialog"
        className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]"
      >
        <AlertDialogHeader>
          <AlertDialogTitle 
            data-testid="confirm-dialog-title"
            className="text-[#f9faff]"
            style={{ fontFamily: "'Aeonik', sans-serif" }}
          >
            {title}
          </AlertDialogTitle>
          <AlertDialogDescription 
            data-testid="confirm-dialog-description"
            className="text-[#c3c8d9]"
            style={{ fontFamily: "'Aeonik', sans-serif" }}
          >
            {description}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <button
            data-testid="button-confirm-cancel"
            onClick={() => onOpenChange(false)}
            className="relative bg-transparent overflow-hidden hover:opacity-80 transition-opacity shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] whitespace-nowrap h-[36px] px-4 rounded-[10px]"
            style={{ 
              fontFamily: "'Aeonik', sans-serif",
              borderRadius: '10px'
            }}
          >
            {/* Red liquid-button border effect */}
            <div 
              className="absolute inset-0 z-0"
              style={{
                padding: '1px',
                borderRadius: '10px',
                background: 'linear-gradient(-45deg, rgba(255,62,122,0.4) 0%, rgba(255,62,122,0.15) 25%, rgba(255,62,122,0.05) 50%, rgba(255,62,122,0.15) 75%, rgba(255,62,122,0.4) 100%)',
                WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                WebkitMaskComposite: 'xor',
                mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                maskComposite: 'exclude',
                pointerEvents: 'none'
              }}
            />
            
            {/* Background layers */}
            <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] z-0" style={{ borderRadius: '10px' }} />
            <div className="absolute inset-0 bg-gradient-to-b from-[#ff3e7a] to-[#ff5c8f] opacity-10 z-0" style={{ borderRadius: '10px' }} />
            
            {/* Content */}
            <div className="relative flex items-center justify-center gap-2 h-full z-10">
              <span 
                className="text-[14px] text-[#ff3e7a] leading-5 whitespace-nowrap" 
                style={{ fontFamily: "'Aeonik', sans-serif" }}
              >
                {cancelText}
              </span>
            </div>
          </button>
          <PurpleLiquidButton
            data-testid="button-confirm-action"
            onClick={(e) => {
              e.preventDefault();
              onConfirm();
              onOpenChange(false);
            }}
            height={36}
          >
            {confirmText}
          </PurpleLiquidButton>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
