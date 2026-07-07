import { useState } from "react";
import { UsersRound, UserCheck, UserX, Activity, Palmtree, CalendarDays } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";

export type StatCardTitle =
  | "total employees"
  | "present today"
  | "Absent today"
  | "active sessions"
  | "present days"
  | "absent days"
  | "leave balance"
  | "upcoming event";

interface StatCardProps {
  title: StatCardTitle;
  value: number | string;
  icon?: string;
  vectorWaveIcon?: string;
  isLoading?: boolean;
  trend?: {
    value: string;
    up: boolean;
  };
  trendLabel?: string;
  customTrendText?: string; // For custom text instead of trend (e.g., "X% attendance rate")
  gradientFrom: string;
  gradientTo: string;
  bgBlur1: string;
  bgBlur2: string;
}

export function StatCard({
  title,
  value,
  icon,
  vectorWaveIcon,
  isLoading = false,
  trend,
  trendLabel,
  customTrendText,
  gradientFrom,
  gradientTo,
  bgBlur1,
  bgBlur2,
}: StatCardProps) {
  const [iconErrors, setIconErrors] = useState<Record<string, boolean>>({});

  // Get Figma gradient style for each card
  const getFigmaGradient = () => {
    if (title === "total employees" || title === "leave balance") {
      return "from-[#2f8cff] to-[#76b4ff]";
    }
    if (title === "present today" || title === "present days") {
      return "from-[#b24cff] to-[#d08cff]";
    }
    if (title === "Absent today" || title === "absent days") {
      return "from-[#ff3fbf] to-[#ff7bd4]";
    }
    if (title === "active sessions" || title === "upcoming event") {
      return "from-[#8e31d9] to-[#b24cff]";
    }
    return `${gradientFrom} ${gradientTo}`;
  };

  // Get icon key for error tracking
  const getIconKey = () => {
    if (title === "total employees" || title === "leave balance") return "icon12";
    if (title === "present today" || title === "present days") return "icon15";
    if (title === "Absent today" || title === "absent days") return "icon13";
    if (title === "active sessions" || title === "upcoming event") return "icon14";
    return "icon";
  };

  // Render icon with fallback
  const renderIcon = () => {
    // Active Sessions uses a different icon (vectorWave)
    if (title === "active sessions") {
      if (!iconErrors["vectorWave"] && vectorWaveIcon) {
        return (
          <img
            src={vectorWaveIcon}
            alt=""
            className="w-5 h-5"
            style={{ filter: "brightness(0) invert(1)" }}
            onError={() => setIconErrors((prev) => ({ ...prev, vectorWave: true }))}
          />
        );
      }
      return <Activity className="w-5 h-5 text-white" />;
    }

    const iconKey = getIconKey();
    if (!iconErrors[iconKey] && icon) {
      return (
        <img
          src={icon}
          alt=""
          className="w-5 h-5"
          onError={() => setIconErrors((prev) => ({ ...prev, [iconKey]: true }))}
        />
      );
    }

    // Fallback icons
    if (title === "total employees") {
      return <UsersRound className="w-5 h-5 text-[#76b4ff]" />;
    }
    if (title === "leave balance") {
      return <Palmtree className="w-5 h-5 text-[#76b4ff]" />;
    }
    if (title === "present today" || title === "present days") {
      return <UserCheck className="w-5 h-5 text-[#d08cff]" />;
    }
    if (title === "Absent today" || title === "absent days") {
      return <UserX className="w-5 h-5 text-[#ff7bd4]" />;
    }
    if (title === "upcoming event") {
      return <CalendarDays className="w-5 h-5 text-[#b24cff]" />;
    }
    return <Activity className="w-5 h-5 text-[#b24cff]" />;
  };

  const getDefaultTrendText = () => {
    switch (title) {
      case "total employees":
        return "Active employees";
      case "present today":
        return "Attendance rate";
      case "Absent today":
        return "Absence rate";
      case "active sessions":
        return "Currently clocked in";
      case "present days":
        return "This month";
      case "absent days":
        return "This month";
      case "leave balance":
        return "Days remaining";
      case "upcoming event":
        return "Next company holiday";
      default:
        return "";
    }
  };

  return (
    <div className="relative min-h-[10rem] w-full overflow-hidden rounded-2xl bg-transparent shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] sm:min-h-[11.5rem]">
      {/* -45 degree static light sweep on border only */}
      <div
        className="absolute inset-0 rounded-2xl"
        style={{
          padding: "1px",
          background:
            "linear-gradient(-45deg, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0.15) 25%, rgba(255,255,255,0.05) 50%, rgba(255,255,255,0.15) 75%, rgba(255,255,255,0.4) 100%)",
          WebkitMask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
          WebkitMaskComposite: "xor",
          mask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
          maskComposite: "exclude",
          pointerEvents: "none",
          zIndex: 1,
        }}
      />
      <div className="absolute inset-0 bg-[rgba(14,22,42,0.6)] z-0" />
      <div className="absolute inset-0">
        <div className={`absolute ${bgBlur1} blur-[100px] w-[137px] h-[137px] rounded-lg right-0 -top-3`} />
        <div className={`absolute ${bgBlur2} blur-[100px] w-[93px] h-[93px] rounded-lg -left-2 bottom-0`} />
      </div>
      <div className="relative p-6 flex flex-col gap-2 z-10">
        {/* Icon */}
        <div className="relative w-12 h-12 rounded-[14px] flex items-center justify-center">
          {/* Figma gradient background - full size container (48x48) */}
          <div
            className={`absolute inset-0 bg-gradient-to-b ${getFigmaGradient()} blur-md opacity-40 rounded-[14px] -z-10`}
          />
          {/* Icon centered inside gradient container */}
          <div className="relative z-10">
            {renderIcon()}
          </div>
        </div>
        {/* Label */}
        <p
          className="text-xs text-[rgba(118,180,255,0.7)] uppercase tracking-[0.6px]"
          style={{ fontFamily: "'Aeonik'" }}
        >
          {title}
        </p>
        {/* Value */}
        {isLoading ? (
          <Skeleton className="h-10 w-16" style={{ fontFamily: "'Aeonik'" }} />
        ) : (
          <p
            className="text-4xl font-bold text-[#f9faff]"
            style={{
              fontFamily: "'Aeonik'",
              fontFeatureSettings: "normal",
              fontVariantNumeric: "normal",
            }}
          >
            {value}
          </p>
        )}
        {/* Trend */}
        <div className="flex items-center gap-2">
          {customTrendText ? (
            <span className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik'" }}>
              {customTrendText}
            </span>
          ) : trend ? (
            <>
              <span
                className={`text-xs ${trend.up ? "text-[#76b4ff]" : "text-[#c3c8d9]"}`}
                style={{ fontFamily: "'Aeonik'" }}
              >
                {trend.value}
              </span>
              <span className="text-xs text-[#8a90a3]" style={{ fontFamily: "'Aeonik'" }}>
                {trendLabel || (title === "active sessions" ? "from last hour" : "from yesterday")}
              </span>
            </>
          ) : (
            <span className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik'" }}>
              {getDefaultTrendText()}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

