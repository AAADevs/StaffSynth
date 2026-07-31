import React from "react";
import { cn } from "@/lib/utils";

interface AnimatedBorderProps {
  children: React.ReactNode;
  className?: string;
  /**
   * Animation duration in seconds
   * @default 5
   */
  duration?: number;
  /**
   * Gradient angle in degrees
   * @default 135
   */
  angle?: number;
  /**
   * Light color (rgba format)
   * @default "rgba(255, 255, 255, 0.6)"
   */
  lightColor?: string;
  /**
   * Border radius - will inherit from parent if not specified
   */
  borderRadius?: string;
}

export function AnimatedBorder({
  children,
  className,
  duration = 5,
  angle = 135,
  lightColor = "rgba(255, 255, 255, 0.6)",
  borderRadius,
}: AnimatedBorderProps) {
  return (
    <div
      className={cn("relative h-full", className)}
      style={{
        borderRadius: borderRadius || "inherit",
      }}
    >
      {/* Animated light sweep border */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          inset: "-1px",
          borderRadius: borderRadius || "inherit",
          padding: "1px",
          background: `linear-gradient(
            ${angle}deg,
            transparent 0%,
            transparent 30%,
            ${lightColor} 50%,
            transparent 70%,
            transparent 100%
          )`,
          backgroundSize: "200% 200%",
          WebkitMask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
          WebkitMaskComposite: "xor",
          mask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
          maskComposite: "exclude",
          animation: `borderSweep ${duration}s ease-in-out infinite`,
          zIndex: 0,
        }}
      />
      {/* Content wrapper — stretch so sibling cards share equal height */}
      <div className="relative z-10 flex h-full flex-col">{children}</div>
    </div>
  );
}

