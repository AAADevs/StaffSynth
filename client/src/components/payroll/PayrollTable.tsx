import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import { Users } from "lucide-react";
import type { PayrollDraftRow } from "@/components/payroll/payroll-types";

export type PayrollTableRow = PayrollDraftRow & {
  loanInput: string;
  advanceInput: string;
  displayNetSalary: string;
};

function formatAmount(value: string | number) {
  const num = Number(value || 0);
  return num.toLocaleString("en-PK", { maximumFractionDigits: 0 });
}

function formatNetSalary(value: string | number) {
  return `Rs ${formatAmount(value)}`;
}

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/);
  return `${parts[0]?.[0] ?? ""}${parts[1]?.[0] ?? ""}`.toUpperCase() || "EE";
}

const deductionInputClass =
  "w-[88px] h-[36px] px-2 text-center text-[13px] text-[#f9faff] placeholder:text-[rgba(195,200,217,0.35)] bg-[rgba(14,22,42,0.8)] border border-[rgba(38,52,83,0.5)] rounded-[8px] outline-none focus:border-[#b24cff] focus:ring-1 focus:ring-[#b24cff] shadow-[0px_8px_16px_-4px_rgba(0,0,0,0.3)]";

export default function PayrollTable({
  data = [],
  onSave = () => {},
  onLoanChange = () => {},
  onAdvanceChange = () => {},
  canSave = true,
}: {
  data?: PayrollTableRow[];
  onSave?: (row: PayrollDraftRow) => void;
  onLoanChange?: (employeeId: string, value: string) => void;
  onAdvanceChange?: (employeeId: string, value: string) => void;
  canSave?: boolean;
}) {
  return (
    <div className="relative rounded-[14px] overflow-hidden">
      <div className="relative bg-[#080d1f] min-h-[56px] overflow-hidden rounded-t-[14px]">
        <div className="absolute inset-0 bg-[rgba(14,22,42,0.6)]" />
        <div className="absolute bg-[rgba(178,76,255,0.25)] blur-[80px] w-[120px] h-[120px] -left-6 top-0 pointer-events-none" />
        <div className="absolute bg-[rgba(47,140,255,0.2)] blur-[80px] w-[160px] h-[80px] right-0 -top-4 pointer-events-none" />

        <div className="relative overflow-x-auto">
          <div className="flex items-center h-[56px] px-5 gap-3 min-w-[1200px] text-[12px] uppercase tracking-wide text-[#c3c8d9] font-medium">
            <span className="w-[180px] flex-shrink-0">Employee</span>
            <span className="w-[80px] flex-shrink-0 text-center">Hours</span>
            <span className="w-[100px] flex-shrink-0">Basic</span>
            <span className="w-[90px] flex-shrink-0">Medical</span>
            <span className="w-[90px] flex-shrink-0">Transport</span>
            <span className="w-[90px] flex-shrink-0">Hours Pay</span>
            <span className="w-[100px] flex-shrink-0">Gross</span>
            <span className="w-[80px] flex-shrink-0">Tax</span>
            <span className="w-[100px] flex-shrink-0 text-center">Loan</span>
            <span className="w-[100px] flex-shrink-0 text-center">Advance</span>
            <span className="w-[110px] flex-shrink-0">Net Salary</span>
            <span className="w-[120px] flex-shrink-0 text-right">Action</span>
          </div>
        </div>
      </div>

      <div className="relative overflow-x-auto max-h-[560px] overflow-y-auto">
        {data.length === 0 ? (
          <div className="text-center py-16 bg-[rgba(38,52,83,0.4)]">
            <Users className="h-12 w-12 text-[#c3c8d9] mx-auto mb-3 opacity-60" />
            <p className="text-[#c3c8d9] text-sm">No payroll data yet</p>
            <p className="text-[#c3c8d9]/70 text-xs mt-1">
              Select a month and click Calculate Payroll
            </p>
          </div>
        ) : (
          data.map((row, index) => {
            const isAlternate = index % 2 === 1;
            return (
              <div
                key={row.employeeId}
                className={`flex items-center px-5 gap-3 min-w-[1200px] min-h-[64px] border-b border-[rgba(38,52,83,0.2)] ${
                  isAlternate ? "bg-[rgba(20,27,43,0.7)]" : "bg-[rgba(38,52,83,0.5)]"
                } hover:bg-[rgba(255,255,255,0.02)] transition-colors`}
              >
                <div className="w-[180px] flex-shrink-0 flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#2f8cff] to-[#b24cff] flex items-center justify-center text-white text-xs font-semibold flex-shrink-0">
                    {getInitials(row.employeeName)}
                  </div>
                  <p className="text-[14px] text-[#f9faff] font-medium truncate">
                    {row.employeeName}
                  </p>
                </div>

                <div className="w-[80px] flex-shrink-0 flex flex-row items-baseline justify-center gap-1 leading-tight">
                  <p className="text-[14px] text-[#f9faff] tabular-nums">{row.totalHours}</p>
                  <p className="text-[10px] text-[#c3c8d9] tabular-nums">hrs</p>
                </div>

                <p className="w-[100px] flex-shrink-0 text-[13px] text-[#c3c8d9] truncate tabular-nums">
                  {formatAmount(row.basicSalary)}
                </p>
                <p className="w-[90px] flex-shrink-0 text-[13px] text-[#c3c8d9] truncate tabular-nums">
                  {formatAmount(row.medical)}
                </p>
                <p className="w-[90px] flex-shrink-0 text-[13px] text-[#c3c8d9] truncate tabular-nums">
                  {formatAmount(row.transport)}
                </p>
                <p className="w-[90px] flex-shrink-0 text-[13px] text-[#c3c8d9] truncate tabular-nums">
                  {formatAmount(row.hoursPay)}
                </p>
                <p className="w-[100px] flex-shrink-0 text-[13px] text-[#f9faff] font-semibold truncate tabular-nums">
                  {formatAmount(row.grossSalary)}
                </p>
                <p className="w-[80px] flex-shrink-0 text-[13px] text-[#ff7bd4] truncate tabular-nums">
                  {formatAmount(row.tax)}
                </p>

                <div className="w-[100px] flex-shrink-0 flex justify-center">
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    value={row.loanInput}
                    placeholder=""
                    onChange={(e) => onLoanChange(row.employeeId, e.target.value)}
                    className={deductionInputClass}
                    aria-label={`Loan deduction for ${row.employeeName}`}
                  />
                </div>
                <div className="w-[100px] flex-shrink-0 flex justify-center">
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    value={row.advanceInput}
                    placeholder=""
                    onChange={(e) => onAdvanceChange(row.employeeId, e.target.value)}
                    className={deductionInputClass}
                    aria-label={`Advance deduction for ${row.employeeName}`}
                  />
                </div>

                <p className="w-[110px] flex-shrink-0 text-[14px] text-[#2f8cff] font-semibold truncate tabular-nums">
                  {formatNetSalary(row.displayNetSalary)}
                </p>

                {canSave && (
                  <div className="w-[120px] flex-shrink-0 flex justify-end">
                    <PurpleLiquidButton
                      onClick={() => onSave(row)}
                      height={32}
                      borderRadius={10}
                      className="text-[11px] px-3"
                    >
                      Save
                    </PurpleLiquidButton>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
