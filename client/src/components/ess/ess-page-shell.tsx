import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type EssPageShellProps = {
  children: ReactNode;
  className?: string;
  /** default = reports-style glass shell; flush = content only (full-height layouts) */
  variant?: "default" | "flush";
};

export function EssPortalBackground() {
  return (
    <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
      <div className="absolute -left-48 top-60 h-[384px] w-[384px] rounded-full bg-[rgba(47,140,255,0.2)] blur-[120px]" />
      <div className="absolute right-48 top-80 h-[384px] w-[384px] rounded-full bg-[rgba(178,76,255,0.2)] blur-[120px]" />
      <div className="absolute left-1/4 top-44 h-[600px] w-[600px] rounded-full bg-[rgba(255,63,191,0.1)] blur-[150px]" />
    </div>
  );
}

export function EssPageShell({
  children,
  className,
  variant = "default",
}: EssPageShellProps) {
  if (variant === "flush") {
    return (
      <div
        className={cn("relative w-full max-w-none", className)}
        style={{ fontFamily: "'Aeonik', sans-serif" }}
      >
        {children}
      </div>
    );
  }

  return (
    <div
      className={cn("relative w-full max-w-none", className)}
      style={{ fontFamily: "'Aeonik', sans-serif" }}
    >
      <div className="ess-page-shell">
        <div className="pointer-events-none absolute left-[-179px] top-[116px] h-[461px] w-[461px] rounded-full bg-[rgba(178,76,255,0.1)] blur-[100px]" />
        <div className="pointer-events-none absolute right-[-120px] top-[-80px] h-[400px] w-[400px] rounded-full bg-[rgba(47,140,255,0.08)] blur-[100px]" />
        <div className="relative z-10">{children}</div>
      </div>
    </div>
  );
}

/** Shared glass card surface for employee portal panels */
export const ESS_CARD_CLASS =
  "ess-glass-card border border-[rgba(38,52,83,0.35)] bg-[rgba(8,13,31,0.55)]";
