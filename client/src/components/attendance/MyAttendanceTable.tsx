import { useMemo } from "react";
import { Loader2 } from "lucide-react";
import type { AttendanceWithEmployee } from "@shared/schema";
import { StatusBadge } from "@/components/attendance/StatusBadge";
import { formatInCompanyTimezone } from "@/lib/timezone";
import { formatNaiveDateTimeTime, formatServerDisplayTime } from "@/lib/shift-times";
import { useCompanyTimezone } from "@/hooks/useCompanyTimezone";

export interface MyAttendanceRow {
  workDate: string;
  status: string;
  firstIn?: string;
  lastOut?: string;
  clockIn?: string;
  clockOut?: string;
  workHours?: number;
  overtimeHours?: number;
}

const GRID_COLUMNS =
  "minmax(88px, 0.9fr) minmax(76px, 0.8fr) minmax(76px, 0.8fr) minmax(108px, 0.95fr) minmax(72px, 0.7fr) minmax(72px, 0.7fr)";

function formatWorkDateDisplay(value?: string | null, fallback = "—"): string {
  if (!value) return fallback;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    const [, year, month, day] = match;
    return `${month}/${day}/${year}`;
  }
  try {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return fallback;
    const year = date.getUTCFullYear();
    const month = String(date.getUTCMonth() + 1).padStart(2, "0");
    const day = String(date.getUTCDate()).padStart(2, "0");
    return `${month}/${day}/${year}`;
  } catch {
    return fallback;
  }
}

function safeFormatTime(
  value: string | undefined,
  timezone: string,
  fallback = "—",
  serverDisplay?: string | null,
): string {
  const fromServer = formatServerDisplayTime(serverDisplay);
  if (fromServer) return fromServer;
  if (!value) return fallback;
  const naiveTime = formatNaiveDateTimeTime(value);
  if (naiveTime) return naiveTime;
  try {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return fallback;
    return formatInCompanyTimezone(date, "hh:mm a", timezone);
  } catch {
    return fallback;
  }
}

function formatHoursDecimal(hours?: number): string {
  if (hours === undefined || hours === null || hours <= 0) return "—";
  const wholeHours = Math.floor(hours);
  const minutes = Math.round((hours - wholeHours) * 60);
  return `${wholeHours}h ${minutes}m`;
}

function toStatusRecord(day: MyAttendanceRow): AttendanceWithEmployee {
  const clockIn = day.clockIn ?? day.firstIn ?? null;
  const clockOut = day.clockOut ?? day.lastOut ?? null;
  return {
    clockIn,
    clockOut,
    status: day.status,
    workDate: day.workDate,
  } as AttendanceWithEmployee;
}

function StaticStatusPill({
  label,
  bg,
  border,
  textColor,
}: {
  label: string;
  bg: string;
  border?: string;
  textColor: string;
}) {
  return (
    <div className="relative inline-flex h-[28px] max-w-full items-center justify-center overflow-hidden rounded-full px-[11px] py-[5px]">
      <div
        className="absolute inset-0 rounded-full"
        style={{
          background: bg,
          border: border ? `1px solid ${border}` : undefined,
        }}
      />
      <p
        className="relative z-10 truncate text-[11px] font-medium leading-none"
        style={{ fontFamily: "'Aeonik', sans-serif", color: textColor }}
      >
        {label}
      </p>
    </div>
  );
}

function MyAttendanceStatus({ day }: { day: MyAttendanceRow }) {
  const status = day.status.toLowerCase().replace(/\s+/g, "_");

  if (status === "holiday") {
    return (
      <StaticStatusPill
        label="Holiday"
        bg="rgba(107,114,128,0.55)"
        border="rgba(255,255,255,0.2)"
        textColor="#f9faff"
      />
    );
  }
  if (status === "weekend") {
    return (
      <StaticStatusPill
        label="Weekend"
        bg="rgba(107,114,128,0.35)"
        border="rgba(107,114,128,0.4)"
        textColor="#9ca3af"
      />
    );
  }
  if (status === "paid_leave") {
    return (
      <StaticStatusPill
        label="Paid Leave"
        bg="rgba(168,85,247,0.2)"
        textColor="#a855f7"
      />
    );
  }

  return <StatusBadge record={toStatusRecord(day)} className="max-w-full shrink" />;
}

interface MyAttendanceTableProps {
  records: MyAttendanceRow[];
  isLoading?: boolean;
}

function MyAttendanceMobileField({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="attendance-mobile-card__field">
      <span className="attendance-mobile-card__label">{label}</span>
      <span className={`attendance-mobile-card__value ${accent ? "attendance-mobile-card__value--accent" : ""}`}>
        {value}
      </span>
    </div>
  );
}

function MyAttendanceMobileCards({
  records,
  isLoading,
  companyTimezone,
}: {
  records: MyAttendanceRow[];
  isLoading: boolean;
  companyTimezone: string;
}) {
  if (isLoading) {
    return (
      <div className="attendance-table-mobile-cards">
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <Loader2 className="mb-3 h-7 w-7 animate-spin text-[#76b4ff]" />
          <p className="text-sm text-[#c3c8d9]">Loading attendance...</p>
        </div>
      </div>
    );
  }

  if (records.length === 0) {
    return (
      <div className="attendance-table-mobile-empty">
        <p className="text-sm text-[#c3c8d9]">No attendance records for this month</p>
      </div>
    );
  }

  return (
    <div className="attendance-table-mobile-cards">
      {records.map((day, index) => {
        const clockIn = day.clockIn ?? day.firstIn;
        const clockOut = day.clockOut ?? day.lastOut;
        const isAbsentOrLeave = day.status === "absent" || day.status === "paid_leave";

        return (
          <article key={`${day.workDate}-${index}`} className="attendance-mobile-card">
            <div className="attendance-mobile-card__content">
              <div className="attendance-mobile-card__header">
                <p className="text-sm font-medium text-[#f9faff]">
                  {formatWorkDateDisplay(day.workDate)}
                </p>
                <MyAttendanceStatus day={day} />
              </div>
              <div className="attendance-mobile-card__grid">
                <MyAttendanceMobileField
                  label="Clock in"
                  value={
                    isAbsentOrLeave && !clockIn ? "—" : safeFormatTime(clockIn, companyTimezone)
                  }
                />
                <MyAttendanceMobileField
                  label="Clock out"
                  value={
                    !clockOut || (clockIn && clockOut === clockIn)
                      ? "—"
                      : isAbsentOrLeave && !clockOut
                        ? "—"
                        : safeFormatTime(clockOut, companyTimezone)
                  }
                />
                <MyAttendanceMobileField label="Hours" value={formatHoursDecimal(day.workHours)} />
                <MyAttendanceMobileField
                  label="Overtime"
                  value={formatHoursDecimal(day.overtimeHours)}
                  accent
                />
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}

export function MyAttendanceTable({ records, isLoading = false }: MyAttendanceTableProps) {
  const companyTimezone = useCompanyTimezone();

  const sortedRecords = useMemo(() => {
    return [...records].sort((a, b) => {
      const dateA = a.workDate || "";
      const dateB = b.workDate || "";
      return dateB.localeCompare(dateA);
    });
  }, [records]);

  return (
    <div className="relative flex h-full min-h-0 w-full flex-col" style={{ fontFamily: "'Aeonik', sans-serif" }}>
      <div className="attendance-table-mobile-view flex-1 min-h-0 overflow-y-auto">
        <MyAttendanceMobileCards
          records={sortedRecords}
          isLoading={isLoading}
          companyTimezone={companyTimezone}
        />
      </div>

      <div className="attendance-table-desktop attendance-table-scroll flex-1 min-h-0">
        <div className="my-attendance-table-inner">
          <div className="attendance-table-header-sticky relative z-10 h-16 bg-[#080d1f]">
            <div className="absolute inset-0 bg-[rgba(14,22,42,0.6)]" />
            <div
              className="relative grid h-full items-center gap-x-2 px-3 sm:px-4"
              style={{ gridTemplateColumns: GRID_COLUMNS }}
            >
              {["Date", "Clock In", "Clock Out", "Status", "Hours", "Overtime"].map((label) => (
                <div
                  key={label}
                  className="text-xs sm:text-sm font-medium leading-6 text-[#c3c8d9]"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                >
                  {label}
                </div>
              ))}
            </div>
          </div>

          <div className="relative z-10 pb-4">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <Loader2 className="mb-3 h-7 w-7 animate-spin text-[#76b4ff]" />
              <p className="text-sm text-[#c3c8d9]">Loading attendance...</p>
            </div>
          ) : sortedRecords.length > 0 ? (
            sortedRecords.map((day, index) => {
              const isEven = index % 2 === 0;
              const clockIn = day.clockIn ?? day.firstIn;
              const clockOut = day.clockOut ?? day.lastOut;
              const isAbsentOrLeave =
                day.status === "absent" || day.status === "paid_leave";

              return (
                <div
                  key={`${day.workDate}-${index}`}
                  className={`grid h-[44px] items-center gap-x-2 px-3 sm:px-4 ${
                    isEven ? "bg-[rgba(38,52,83,0.7)]" : "bg-[rgba(20,27,43,0.7)]"
                  }`}
                  style={{ gridTemplateColumns: GRID_COLUMNS }}
                >
                  <div className="flex items-center justify-start">
                    <p className="text-[12px] leading-6 text-[#f9faff]">
                      {formatWorkDateDisplay(day.workDate)}
                    </p>
                  </div>
                  <div className="flex items-center justify-start">
                    <p className="text-[12px] leading-6 text-[#f9faff]">
                      {isAbsentOrLeave && !clockIn
                        ? "—"
                        : safeFormatTime(clockIn, companyTimezone)}
                    </p>
                  </div>
                  <div className="flex items-center justify-start">
                    <p className="text-[12px] leading-6 text-[#f9faff]">
                      {!clockOut || (clockIn && clockOut === clockIn)
                        ? "—"
                        : isAbsentOrLeave && !clockOut
                          ? "—"
                          : safeFormatTime(clockOut, companyTimezone)}
                    </p>
                  </div>
                  <div className="flex min-w-0 items-center justify-start overflow-hidden">
                    <MyAttendanceStatus day={day} />
                  </div>
                  <div className="flex items-center justify-start">
                    <p className="text-[12px] leading-6 text-[#f9faff]">
                      {formatHoursDecimal(day.workHours)}
                    </p>
                  </div>
                  <div className="flex items-center justify-start">
                    <p className="text-[12px] leading-6 text-[#76b4ff]">
                      {formatHoursDecimal(day.overtimeHours)}
                    </p>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <p className="text-sm text-[#c3c8d9]">No attendance records for this month</p>
            </div>
          )}
          </div>
        </div>
      </div>
    </div>
  );
}
