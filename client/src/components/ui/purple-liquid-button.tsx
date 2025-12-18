import React from "react";
import { cn } from "@/lib/utils";
import { LucideIcon } from "lucide-react";

export interface PurpleLiquidButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  icon?: LucideIcon;
  iconSize?: number;
  width?: string | number;
  height?: string | number;
  borderRadius?: string | number;
}

/**
 * Reusable button component matching the "Add Departments" button style.
 * 
 * Attributes:
 * - Height: 36px (default)
 * - Border radius: 10px
 * - Liquid-button border effect with gradient
 * - Background: rgba(8,13,31,0.6) with gradient overlay
 * - Text: Aeonik font, 14px, #c3c8d9
 * - Shadow: inset shadow effect
 * - Hover: opacity transition
 * 
 * Usage:
 * ```tsx
 * <PurpleLiquidButton onClick={handleClick} icon={Plus}>
 *   Add Departments
 * </PurpleLiquidButton>
 * ```
 */
export function PurpleLiquidButton({
  children,
  className,
  icon: Icon,
  iconSize = 20,
  width,
  height = 36,
  borderRadius = 10,
  ...props
}: PurpleLiquidButtonProps) {
  const borderRadiusValue = typeof borderRadius === 'number' ? `${borderRadius}px` : borderRadius;
  const buttonStyle: React.CSSProperties = {
    width: width ? (typeof width === 'number' ? `${width}px` : width) : undefined,
    height: typeof height === 'number' ? `${height}px` : height,
    borderRadius: borderRadiusValue,
  };

  return (
    <button
      {...props}
      className={cn(
        "relative bg-transparent overflow-hidden",
        "hover:opacity-80 transition-opacity",
        "shadow-[inset_0_0_10px_rgba(255,255,255,0.1)]",
        "whitespace-nowrap",
        className
      )}
      style={buttonStyle}
    >
      {/* Liquid-button border effect */}
      <div 
        className="absolute inset-0 z-0"
        style={{
          padding: '1px',
          borderRadius: borderRadiusValue,
          background: 'linear-gradient(-45deg, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0.15) 25%, rgba(255,255,255,0.05) 50%, rgba(255,255,255,0.15) 75%, rgba(255,255,255,0.4) 100%)',
          WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
          WebkitMaskComposite: 'xor',
          mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
          maskComposite: 'exclude',
          pointerEvents: 'none'
        }}
      />
      
      {/* Background layers */}
      <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] z-0" style={{ borderRadius: borderRadiusValue }} />
      <div className="absolute inset-0 bg-gradient-to-b from-[#b24cff] to-[#ff3fbf] opacity-10 z-0" style={{ borderRadius: borderRadiusValue }} />
      
      {/* Content */}
      <div className={cn("relative flex items-center justify-center h-full z-10", children ? "gap-2 px-4" : "px-0")}>
        {Icon && <Icon className="flex-shrink-0 text-[#f9faff]" style={{ width: iconSize, height: iconSize }} />}
        {children && (
          <span 
            className="text-[14px] text-[#f9faff] leading-5 whitespace-nowrap" 
            style={{ fontFamily: "'Aeonik', sans-serif" }}
          >
            {children}
          </span>
        )}
      </div>
    </button>
  );
}

