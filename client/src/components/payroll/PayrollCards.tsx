import { RefreshCw, Calendar, Users, Wallet } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";

const MONTHS = [
  { val: "01", name: "January" },
  { val: "02", name: "February" },
  { val: "03", name: "March" },
  { val: "04", name: "April" },
  { val: "05", name: "May" },
  { val: "06", name: "June" },
  { val: "07", name: "July" },
  { val: "08", name: "August" },
  { val: "09", name: "September" },
  { val: "10", name: "October" },
  { val: "11", name: "November" },
  { val: "12", name: "December" },
];

type PayrollCardsProps = {
  year: string;
  month: string;
  onYearChange: (year: string) => void;
  onMonthChange: (month: string) => void;
  periodStart: string;
  periodEnd: string;
  isCalculating: boolean;
  onCalculate: () => void;
  employeeCount: number;
  totalNet: number;
  totalGross: number;
};

function formatRs(amount: number) {
  return `Rs ${amount.toLocaleString("en-PK", { maximumFractionDigits: 0 })}`;
}

export default function PayrollCards({
  year,
  month,
  onYearChange,
  onMonthChange,
  periodStart,
  periodEnd,
  isCalculating,
  onCalculate,
  employeeCount,
  totalNet,
  totalGross,
}: PayrollCardsProps) {
  const years = Array.from({ length: 5 }, (_, i) => String(new Date().getFullYear() - i));
  const monthLabel = MONTHS.find((m) => m.val === month)?.name ?? "";

  return (
    <div className="relative mb-6">
      <div className="mb-5">
        <h2
          className="text-[16px] leading-[24px] text-[#f9faff] mb-1"
          style={{ fontFamily: "'Aeonik', sans-serif" }}
        >
          Payroll Period
        </h2>
        <p className="text-[13px] text-[#c3c8d9] flex items-center gap-2">
          <Calendar className="w-4 h-4 shrink-0" />
          {monthLabel} {year} · {periodStart} – {periodEnd}
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-3 sm:gap-4 mb-5">
        <div className="space-y-2 min-w-[120px] flex-1 sm:flex-none sm:w-[160px]">
          <label className="text-[#c3c8d9] text-[11px] uppercase tracking-wider">Year</label>
          <Select value={year} onValueChange={onYearChange}>
            <SelectTrigger className="h-[44px] bg-[rgba(14,22,42,0.6)] border-0 rounded-[10px] text-[#f9faff] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1)]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
              {years.map((y) => (
                <SelectItem key={y} value={y} className="text-[#f9faff]">
                  {y}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2 min-w-[140px] flex-1 sm:flex-none sm:w-[180px]">
          <label className="text-[#c3c8d9] text-[11px] uppercase tracking-wider">Month</label>
          <Select value={month} onValueChange={onMonthChange}>
            <SelectTrigger className="h-[44px] bg-[rgba(14,22,42,0.6)] border-0 rounded-[10px] text-[#f9faff] shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1)]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.5)]">
              {MONTHS.map((m) => (
                <SelectItem key={m.val} value={m.val} className="text-[#f9faff]">
                  {m.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <PurpleLiquidButton
          onClick={onCalculate}
          disabled={isCalculating}
          icon={RefreshCw}
          iconSize={16}
          height={44}
          className={`ml-auto shrink-0 ${isCalculating ? "[&_svg]:animate-spin" : ""}`}
        >
          {isCalculating ? "Calculating..." : "Calculate Payroll"}
        </PurpleLiquidButton>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 mb-6">
        <div className="relative overflow-hidden rounded-[14px] bg-[rgba(14,22,42,0.6)] border border-[rgba(38,52,83,0.3)] p-4">
          <div className="absolute bg-[rgba(178,76,255,0.15)] blur-[60px] w-24 h-24 -left-8 -top-8 rounded-full pointer-events-none" />
          <div className="relative flex items-center gap-3">
            <div className="w-10 h-10 rounded-[10px] bg-[rgba(178,76,255,0.15)] flex items-center justify-center shrink-0">
              <Users className="w-5 h-5 text-[#b24cff]" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] text-[#c3c8d9] uppercase">Employees</p>
              <p className="text-[22px] text-[#f9faff] font-medium leading-tight">{employeeCount}</p>
            </div>
          </div>
        </div>

        <div className="relative overflow-hidden rounded-[14px] bg-[rgba(14,22,42,0.6)] border border-[rgba(38,52,83,0.3)] p-4">
          <div className="absolute bg-[rgba(47,140,255,0.15)] blur-[60px] w-24 h-24 -right-8 -top-8 rounded-full pointer-events-none" />
          <div className="relative flex items-center gap-3">
            <div className="w-10 h-10 rounded-[10px] bg-[rgba(47,140,255,0.15)] flex items-center justify-center shrink-0">
              <Wallet className="w-5 h-5 text-[#2f8cff]" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] text-[#c3c8d9] uppercase">Total Net Pay</p>
              <p className="text-[18px] text-[#2f8cff] font-medium leading-tight truncate">
                {formatRs(totalNet)}
              </p>
              <p className="text-[10px] text-[#c3c8d9]">Gross {formatRs(totalGross)}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
