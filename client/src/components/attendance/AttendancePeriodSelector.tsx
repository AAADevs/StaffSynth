import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const DEFAULT_MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

interface AttendancePeriodSelectorProps {
  month: number;
  year: number;
  onMonthChange: (month: number) => void;
  onYearChange: (year: number) => void;
  onPrevious: () => void;
  onNext: () => void;
  months?: string[];
  yearOptions?: number[];
}

function PeriodNavButton({
  onClick,
  label,
  children,
}: {
  onClick: () => void;
  label: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="attendance-period-nav"
      aria-label={label}
    >
      {children}
    </button>
  );
}

export function AttendancePeriodSelector({
  month,
  year,
  onMonthChange,
  onYearChange,
  onPrevious,
  onNext,
  months = DEFAULT_MONTHS,
  yearOptions,
}: AttendancePeriodSelectorProps) {
  const years =
    yearOptions ??
    Array.from({ length: 7 }, (_, index) => new Date().getFullYear() - 3 + index);

  return (
    <div className="attendance-period-selector">
      <div className="attendance-period-selector__inner">
        <PeriodNavButton onClick={onPrevious} label="Previous month">
          <ChevronLeft className="h-4 w-4" />
        </PeriodNavButton>

        <div className="attendance-period-selector__fields">
          <Select value={String(month)} onValueChange={(value) => onMonthChange(Number(value))}>
            <SelectTrigger className="attendance-period-select attendance-period-select--month">
              <SelectValue>{months[month - 1]}</SelectValue>
            </SelectTrigger>
            <SelectContent className="attendance-period-select-content attendance-period-select-content--instant">
              {months.map((monthName, index) => (
                <SelectItem key={monthName} value={String(index + 1)} className="attendance-period-select-item">
                  {monthName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="attendance-period-selector__divider" aria-hidden />

          <Select value={String(year)} onValueChange={(value) => onYearChange(Number(value))}>
            <SelectTrigger className="attendance-period-select attendance-period-select--year">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="attendance-period-select-content attendance-period-select-content--instant">
              {years.map((option) => (
                <SelectItem key={option} value={String(option)} className="attendance-period-select-item">
                  {option}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <PeriodNavButton onClick={onNext} label="Next month">
          <ChevronRight className="h-4 w-4" />
        </PeriodNavButton>
      </div>
    </div>
  );
}
