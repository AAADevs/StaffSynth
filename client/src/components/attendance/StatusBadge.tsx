import type { AttendanceWithEmployee } from "@/types";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

interface StatusBadgeProps {
  record: AttendanceWithEmployee;
  className?: string;
}

/**
 * StatusBadge — renders the correct attendance badge for a record.
 *
 * PHASE 1 FIXES:
 *   1. New "Manual" badge for records with source="manual" but no isOverride flag.
 *      Previously these fell through to "Present" / "Clocked Out", hiding the
 *      fact that they were admin-entered.
 *   2. New "Overtime" badge for records with overtime work minutes flag.
 *   3. Priority order is now explicit and documented.
 *
 * BADGE PRIORITY (highest first):
 *   1. Overridden    — record was edited via override workflow
 *   2. Manual        — record was created manually (admin entered, not biometric)
 *   3. Absent / Paid Leave / Urgency / Half Day — terminal status badges
 *   4. Overtime      — has overtime minutes flag
 *   5. Present       — completed (clocked out)
 *   6. Clocked In    — actively working
 */

export function StatusBadge({ record, className = "" }: StatusBadgeProps) {
  const r: any = record;
  const attendanceStatus = r.status ?? r.attendanceStatus ?? "Present";
  const normalizedStatus = String(attendanceStatus)
    .toLowerCase()
    .replace(/\s+/g, "_") || "present";

  const isOverride = r.isOverride === true || r.isOverridden === true;
  const sourceNormalized = String(r.source || "").toLowerCase();
  const isManualSource = sourceNormalized === "manual";
  const hasClockOut =
    record.clockOut !== null &&
    record.clockOut !== undefined &&
    record.clockIn !== null &&
    record.clockIn !== undefined &&
    String(record.clockOut) !== String(record.clockIn);
  const hasClockIn = record.clockIn !== null && record.clockIn !== undefined;

  const canShowOvertime =
    r.overtimeEligible === true ||
    r.employee?.overtimeEligible === true;

  // Overtime only shows when employee is explicitly assigned overtime.
  const isOvertime =
    canShowOvertime &&
    (r.isOvertime === true ||
      r.overtime === true ||
      (typeof r.overtimeMinutes === "number" && r.overtimeMinutes > 0));

  // ============================================================================
  // PRIORITY 1: Overridden (highest — admin used override workflow)
  // ============================================================================
  if (isOverride) {
    const overrideReason =
      typeof r.overrideReason === "string" ? r.overrideReason.trim() : "";

    const badge = (
      <BadgePill
        className={className}
        bg="rgba(178,76,255,0.2)"
        border="rgba(178,76,255,0.4)"
        textColor="#d08cff"
        label="Overridden"
      />
    );

    if (!overrideReason) {
      return badge;
    }

    return (
      <TooltipProvider delayDuration={200}>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              className="inline-flex max-w-full cursor-help border-0 bg-transparent p-0"
              aria-label={`Override reason: ${overrideReason}`}
            >
              {badge}
            </button>
          </TooltipTrigger>
          <TooltipContent
            side="top"
            className="max-w-xs bg-[rgba(14,22,42,0.95)] border border-[rgba(178,76,255,0.35)] text-[#F9FAFF] p-3 rounded-lg shadow-lg"
          >
            <div className="space-y-1 text-xs" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              <p className="font-semibold text-sm text-[#d08cff]">Override Reason</p>
              <p className="whitespace-pre-wrap break-words text-[#c3c8d9] leading-relaxed">
                {overrideReason}
              </p>
            </div>
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
  }

  // ============================================================================
  // PRIORITY 2: Manual (admin-entered, but not via override workflow)
  // PHASE 1 FIX: previously this case fell through to "Present"
  // ============================================================================
  if (isManualSource && !isOverride) {
    return (
      <BadgePill
        className={className}
        bg="rgba(96,165,250,0.2)"
        border="rgba(96,165,250,0.4)"
        textColor="#93c5fd"
        label="Manual"
        gradient
        gradientColor="96,165,250"
      />
    );
  }

  // ============================================================================
  // PRIORITY 3: Terminal status badges
  // ============================================================================
  if (normalizedStatus === "absent") {
    return (
      <BadgePill
        className={className}
        bg="rgba(255,62,122,0.2)"
        textColor="#ff3e7a"
        label="Absent"
        gradient
        gradientColor="255,62,122"
      />
    );
  }

  if (normalizedStatus === "paid_leave" || normalizedStatus === "paidleave") {
    return (
      <BadgePill
        className={className}
        bg="rgba(168,85,247,0.2)"
        textColor="#a855f7"
        label="Paid Leave"
        gradient
        gradientColor="168,85,247"
      />
    );
  }

  if (normalizedStatus === "urgency") {
    return (
      <BadgePill
        className={className}
        bg="rgba(251,146,60,0.2)"
        textColor="#fb923c"
        label="Urgency"
        gradient
        gradientColor="251,146,60"
      />
    );
  }

  if (normalizedStatus === "half_day" || normalizedStatus === "halfday") {
    return (
      <BadgePill
        className={className}
        bg="rgba(255,165,0,0.2)"
        textColor="#ffb84d"
        label="Half Day"
        gradient
        gradientColor="255,165,0"
      />
    );
  }

  if (normalizedStatus === "voided") {
    return (
      <BadgePill
        className={className}
        bg="rgba(107,114,128,0.2)"
        border="rgba(107,114,128,0.4)"
        textColor="#9ca3af"
        label="Voided"
      />
    );
  }

  // ============================================================================
  // PRIORITY 4: Overtime (PHASE 1 FIX: new badge for Case 2)
  // ============================================================================
  if (isOvertime && hasClockOut) {
    return (
      <BadgePill
        className={className}
        bg="rgba(47,140,255,0.2)"
        border="rgba(47,140,255,0.4)"
        textColor="#76b4ff"
        label="Overtime"
        gradient
        gradientColor="47,140,255"
      />
    );
  }

  // ============================================================================
  // PRIORITY 5: Present (completed day)
  // ============================================================================
  if (normalizedStatus === "present") {
    return (
      <BadgePill
        className={className}
        bg="rgba(47,140,255,0.2)"
        border="rgba(47,140,255,0.4)"
        textColor="#76b4ff"
        label="Clocked Out"
      />
    );
  }

  // Status string variants from server: "clockedIn" or fallback
  if (normalizedStatus === "clockedin" || normalizedStatus === "clocked_in" || normalizedStatus === "active") {
    return (
      <BadgePill
        className={className}
        bg="rgba(92,255,113,0.2)"
        border="rgba(92,255,113,0.4)"
        textColor="#c4ffd0"
        label="Clocked In"
      />
    );
  }

  // Has clock-out but unknown status
  if (hasClockOut) {
    return (
      <BadgePill
        className={className}
        bg="rgba(47,140,255,0.2)"
        border="rgba(47,140,255,0.4)"
        textColor="#76b4ff"
        label="Clocked Out"
      />
    );
  }

  // ============================================================================
  // PRIORITY 6: Active (clocked in, no clock-out yet)
  // ============================================================================
  if (hasClockIn) {
    return (
      <BadgePill
        className={className}
        bg="rgba(92,255,113,0.2)"
        border="rgba(92,255,113,0.4)"
        textColor="#c4ffd0"
        label="Clocked In"
      />
    );
  }

  // Default fallback (no data yet)
  return (
    <BadgePill
      className={className}
      bg="rgba(107,114,128,0.2)"
      border="rgba(107,114,128,0.4)"
      textColor="#9ca3af"
      label="—"
    />
  );
}

// ============================================================================
// BADGE PILL HELPER COMPONENT
// ============================================================================

interface BadgePillProps {
  className?: string;
  bg: string;
  border?: string;
  textColor: string;
  label: string;
  gradient?: boolean;
  gradientColor?: string;
}

function BadgePill({
  className = "",
  bg,
  border,
  textColor,
  label,
  gradient = false,
  gradientColor = "",
}: BadgePillProps) {
  const rootClass = `relative h-[28px] inline-flex items-center justify-center max-w-full ${className}`;

  if (gradient && gradientColor) {
    return (
      <div className={rootClass}>
        <div
          className="relative overflow-hidden rounded-full flex items-center justify-center px-[11px] py-[5px] whitespace-nowrap h-full max-w-full"
          style={{ background: bg }}
        >
          <div
            className="absolute inset-0 z-0 rounded-full"
            style={{
              padding: "1px",
              background: `linear-gradient(-45deg, rgba(${gradientColor},0.4) 0%, rgba(${gradientColor},0.15) 25%, rgba(${gradientColor},0.05) 50%, rgba(${gradientColor},0.15) 75%, rgba(${gradientColor},0.4) 100%)`,
              WebkitMask:
                "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
              WebkitMaskComposite: "xor",
              mask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
              maskComposite: "exclude",
              pointerEvents: "none",
            }}
          />
          <p
            className="text-xs relative z-10 capitalize"
            style={{
              color: textColor,
              fontFamily: "'Aeonik', sans-serif",
              fontWeight: 500,
            }}
          >
            {label}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className={rootClass}>
      <div
        className="relative flex items-center justify-center px-[11px] py-[5px] rounded-full h-full max-w-full overflow-hidden"
        style={{
          background: bg,
          border: border ? `1px solid ${border}` : undefined,
        }}
      >
        <p
          className="text-[11px] leading-none truncate"
          style={{
            color: textColor,
            fontFamily: "'Aeonik', sans-serif",
            fontWeight: 500,
          }}
        >
          {label}
        </p>
      </div>
    </div>
  );
}
