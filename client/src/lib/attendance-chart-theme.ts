export const PRESENT_STATUSES = new Set(["present", "late", "half_day"]);
export const NON_ATTENDANCE_STATUSES = new Set(["absent", "holiday", "leave", "paid_leave"]);

export const chartGridProps = {
  vertical: false,
  horizontal: true,
  stroke: "rgba(255,255,255,0.035)",
  strokeDasharray: "3 8",
};

export const chartAxisProps = {
  axisLine: false,
  tickLine: false,
  tickMargin: 8,
  stroke: "rgba(195,200,217,0.28)",
  fontSize: 10,
  fontFamily: "'Aeonik', sans-serif",
};

export const chartYAxisTickFormatter = (value: number) => {
  if (Number.isInteger(value)) return String(value);
  if (value < 1) return value.toFixed(2).replace(/\.?0+$/, "");
  return String(Math.round(value * 10) / 10);
};

export const chartTooltipProps = {
  cursor: { fill: "rgba(255,255,255,0.02)", radius: 8 },
  contentStyle: {
    backgroundColor: "rgba(8,13,31,0.92)",
    border: "1px solid rgba(255,255,255,0.06)",
    borderRadius: "10px",
    boxShadow: "0 12px 32px rgba(0,0,0,0.22)",
    color: "#f9faff",
    backdropFilter: "blur(16px)",
    padding: "10px 12px",
    fontSize: "12px",
  },
  labelStyle: {
    color: "rgba(249,250,255,0.72)",
    fontWeight: 500,
    fontSize: "11px",
    marginBottom: "4px",
  },
  itemStyle: {
    color: "rgba(249,250,255,0.88)",
    fontSize: "12px",
    padding: 0,
  },
};

export const chartMargin = { top: 12, right: 20, left: 8, bottom: 12 };
export const chartMarginDense = { top: 12, right: 16, left: 4, bottom: 28 };
export const chartHeight = 280;

export const chartPanelClass =
  "relative overflow-hidden rounded-[16px] border border-white/[0.05] bg-[rgba(10,16,34,0.42)] p-5 shadow-[0_8px_32px_rgba(0,0,0,0.12)]";
export const chartGlowClass =
  "pointer-events-none absolute -right-16 -top-20 h-48 w-48 rounded-full bg-[rgba(47,140,255,0.05)] blur-3xl";
export const chartTitleClass = "text-[14px] font-medium leading-5 text-[#f9faff]";
export const chartSubtitleClass = "mt-0.5 text-[11px] leading-4 text-[#8a90a3]/80";

export const barRadius: [number, number, number, number] = [8, 8, 8, 8];
export const barMaxSize = 14;

export const barFills = {
  present: "rgba(92,255,113,0.78)",
  absent: "rgba(255,90,140,0.78)",
  off: "rgba(47,140,255,0.42)",
};

export function denseChartXAxisProps(pointCount: number) {
  if (pointCount <= 10) return {};
  if (pointCount <= 16) {
    return {
      interval: 0,
      angle: -40,
      textAnchor: "end" as const,
      height: 52,
    };
  }
  return {
    interval: Math.max(0, Math.floor(pointCount / 10) - 1),
    angle: -40,
    textAnchor: "end" as const,
    height: 52,
  };
}

/** Full calendar month x-axis (day numbers 1–31; month in subtitle). */
export function fullMonthChartXAxisProps() {
  return {
    interval: 0,
    angle: 0,
    textAnchor: "middle" as const,
    height: 28,
    tick: { fontSize: 8 },
  };
}

/** Working-day chart x-axis (day number only; month in subtitle). */
export function workingDayChartXAxisProps(pointCount: number) {
  if (pointCount <= 12) {
    return {
      interval: 0,
      angle: 0,
      textAnchor: "middle" as const,
      height: 28,
      tick: { fontSize: 10 },
    };
  }
  return denseChartXAxisProps(pointCount);
}

export function formatDayOfMonth(workDate: string): string {
  const match = workDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return workDate;
  return String(Number(match[3]));
}

export function formatFullDateLabel(workDate: string): string {
  const match = workDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return workDate;
  const [, year, month, day] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  return date.toLocaleDateString("en-US", {
    weekday: "short",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function formatShortDate(workDate: string) {
  const match = workDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return workDate;
  const [, year, month, day] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

export interface AttendanceChartDay {
  workDate: string;
  status: string;
  firstIn?: string;
  clockIn?: string;
}

export function countsAsPresent(day: AttendanceChartDay): boolean {
  const status = day.status.toLowerCase();
  if (PRESENT_STATUSES.has(status)) return true;
  const clockIn = day.clockIn ?? day.firstIn;
  return Boolean(clockIn) && !NON_ATTENDANCE_STATUSES.has(status);
}

export function isAbsent(day: AttendanceChartDay): boolean {
  return day.status.toLowerCase() === "absent";
}

export function isHolidayStatus(status: string): boolean {
  return status.toLowerCase() === "holiday";
}

export function isWeekendOffDay(dateKey: string): boolean {
  const match = dateKey.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return false;
  const [, year, month, day] = match;
  const dayOfWeek = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day))).getUTCDay();
  return dayOfWeek === 0 || dayOfWeek === 6;
}

export type DailyAttendanceChartPoint = {
  name: string;
  workDate: string;
  present: number;
  absent: number;
  off: number;
};

export function isChartExcludedDay(workDate: string, status?: string): boolean {
  if (isWeekendOffDay(workDate)) return true;
  if (status && isHolidayStatus(status)) return true;
  return false;
}

export function filterWorkingDayRecords(records: AttendanceChartDay[]): AttendanceChartDay[] {
  return records.filter((record) => {
    const workDate = record.workDate.slice(0, 10);
    return !isChartExcludedDay(workDate, record.status);
  });
}

export function listDateKeysInMonth(year: number, month: number): string[] {
  const lastDay = new Date(year, month, 0).getDate();
  const monthKey = String(month).padStart(2, "0");
  const keys: string[] = [];

  for (let day = 1; day <= lastDay; day += 1) {
    keys.push(`${year}-${monthKey}-${String(day).padStart(2, "0")}`);
  }

  return keys;
}

function toDateKey(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Mon–Fri of the relevant week within the selected month. */
export function getWeekWorkingDateKeys(
  year: number,
  month: number,
  today = new Date(),
): string[] {
  const isCurrentMonth =
    today.getFullYear() === year && today.getMonth() + 1 === month;
  const anchor = isCurrentMonth
    ? new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()))
    : new Date(Date.UTC(year, month - 1, 1));

  const dayOfWeek = anchor.getUTCDay();
  const daysFromMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  const monday = new Date(anchor);
  monday.setUTCDate(anchor.getUTCDate() - daysFromMonday);

  const keys: string[] = [];
  for (let index = 0; index < 5; index += 1) {
    const date = new Date(monday);
    date.setUTCDate(monday.getUTCDate() + index);
    if (date.getUTCFullYear() === year && date.getUTCMonth() + 1 === month) {
      keys.push(toDateKey(date));
    }
  }

  return keys;
}

export function buildChartDataForDateKeys(
  records: AttendanceChartDay[],
  dateKeys: string[],
): DailyAttendanceChartPoint[] {
  const recordMap = new Map(
    records.map((record) => [record.workDate.slice(0, 10), record]),
  );

  return dateKeys.map((workDate) => {
    const record = recordMap.get(workDate);
    return {
      name: formatDayOfMonth(workDate),
      workDate,
      present: record && countsAsPresent(record) ? 1 : 0,
      absent: record && isAbsent(record) ? 1 : 0,
      off: 0,
    };
  });
}

function resolveDayChartValues(
  workDate: string,
  record: AttendanceChartDay | undefined,
): Pick<DailyAttendanceChartPoint, "present" | "absent" | "off"> {
  let present = 0;
  let absent = 0;
  let off = 0;

  if (record) {
    if (isHolidayStatus(record.status)) {
      off = 1;
    } else if (countsAsPresent(record)) {
      present = 1;
    } else if (isAbsent(record)) {
      absent = 1;
    } else if (isWeekendOffDay(workDate)) {
      off = 1;
    }
  } else if (isWeekendOffDay(workDate)) {
    off = 1;
  }

  return { present, absent, off };
}

export function buildFullMonthAttendanceChartData(
  records: AttendanceChartDay[],
  year: number,
  month: number,
): DailyAttendanceChartPoint[] {
  const recordMap = new Map(
    records.map((record) => [record.workDate.slice(0, 10), record]),
  );

  return listDateKeysInMonth(year, month).map((workDate) => {
    const record = recordMap.get(workDate);
    const values = resolveDayChartValues(workDate, record);

    return {
      name: formatDayOfMonth(workDate),
      workDate,
      ...values,
    };
  });
}

export function buildWeekWorkingDayChartData(
  records: AttendanceChartDay[],
  year: number,
  month: number,
): DailyAttendanceChartPoint[] {
  return buildChartDataForDateKeys(records, getWeekWorkingDateKeys(year, month));
}

export function buildDailyAttendanceChartData(
  records: AttendanceChartDay[],
  year: number,
  month: number,
): DailyAttendanceChartPoint[] {
  return filterWorkingDayRecords(records)
    .filter((record) => {
      const workDate = record.workDate.slice(0, 10);
      const [, monthKey] = workDate.split("-");
      return Number(monthKey) === month && workDate.startsWith(String(year));
    })
    .sort((a, b) => a.workDate.localeCompare(b.workDate))
    .map((record) => {
      const workDate = record.workDate.slice(0, 10);
      return {
        name: formatDayOfMonth(workDate),
        workDate,
        present: countsAsPresent(record) ? 1 : 0,
        absent: isAbsent(record) ? 1 : 0,
        off: 0,
      };
    });
}
