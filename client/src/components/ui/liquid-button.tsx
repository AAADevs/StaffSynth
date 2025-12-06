import React from "react";
import { cn } from "@/lib/utils";

export function LiquidButton({
  children,
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={cn(
        "relative px-6 py-2 rounded-full font-medium",
        "bg-transparent text-white",
        "overflow-hidden",
        "shadow-[inset_0_0_10px_rgba(255,255,255,0.1)]",
        "transition",
        className
      )}
    >
      {/* 45-degree static light sweep on border only */}
      <div 
        className="absolute inset-0 rounded-full"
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

      <span className="relative z-10">{children}</span>
    </button>
  );
}
