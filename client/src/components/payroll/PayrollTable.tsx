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

const rowStyle = {
  display: "grid",
  gridTemplateColumns: "140px repeat(11, minmax(64px, 1fr))",
  columnGap: "12px",
  alignItems: "center",
  paddingLeft: "16px",
  paddingRight: "16px",
  minWidth: "1020px",
} as const;

const deductionInputClass =
  "w-full max-w-[80px] mx-auto h-[34px] px-1.5 text-center text-[13px] text-[#f9faff] bg-[rgba(14,22,42,0.8)] border border-[rgba(38,52,83,0.5)] rounded-[8px] outline-none focus:border-[#b24cff] focus:ring-1 focus:ring-[#b24cff]";

const headerCellClass = "text-[11px] uppercase tracking-wide text-[#c3c8d9] font-medium";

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
      <div className="relative overflow-x-auto max-h-[616px] overflow-y-auto">
        <div className="sticky top-0 z-10 bg-[#080d1f]">
          <div className="absolute inset-0 bg-[rgba(14,22,42,0.85)]" />
          <div
            className="relative h-14"
            style={rowStyle}
          >
            <span className={`${headerCellClass} text-left`}>Employee</span>
            <span className={`${headerCellClass} text-right`}>Hours</span>
            <span className={`${headerCellClass} text-right`}>Basic</span>
            <span className={`${headerCellClass} text-right`}>Medical</span>
            <span className={`${headerCellClass} text-right`}>Transport</span>
            <span className={`${headerCellClass} text-right`}>Hours Pay</span>
            <span className={`${headerCellClass} text-right`}>Gross</span>
            <span className={`${headerCellClass} text-right`}>Tax</span>
            <span className={`${headerCellClass} text-center`}>Loan</span>
            <span className={`${headerCellClass} text-center`}>Advance</span>
            <span className={`${headerCellClass} text-right`}>Net Salary</span>
            <span className={`${headerCellClass} text-center`}>Action</span>
          </div>
        </div>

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
                className={`min-h-16 border-b border-[rgba(38,52,83,0.2)] ${
                  isAlternate ? "bg-[rgba(20,27,43,0.7)]" : "bg-[rgba(38,52,83,0.5)]"
                } hover:bg-[rgba(255,255,255,0.02)] transition-colors`}
                style={rowStyle}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#2f8cff] to-[#b24cff] flex items-center justify-center text-white text-[10px] font-semibold flex-shrink-0">
                    {getInitials(row.employeeName)}
                  </div>
                  <p className="text-[13px] text-[#f9faff] font-medium truncate leading-tight">
                    {row.employeeName}
                  </p>
                </div>

                <div className="text-right tabular-nums leading-tight">
                  <span className="text-[13px] text-[#f9faff]">{row.totalHours}</span>{" "}
                  <span className="text-[10px] text-[#c3c8d9]">hrs</span>
                </div>

                <p className="text-[13px] text-[#c3c8d9] tabular-nums text-right truncate">
                  {formatAmount(row.basicSalary)}
                </p>
                <p className="text-[13px] text-[#c3c8d9] tabular-nums text-right truncate">
                  {formatAmount(row.medical)}
                </p>
                <p className="text-[13px] text-[#c3c8d9] tabular-nums text-right truncate">
                  {formatAmount(row.transport)}
                </p>
                <p className="text-[13px] text-[#c3c8d9] tabular-nums text-right truncate">
                  {formatAmount(row.hoursPay)}
                </p>
                <p className="text-[13px] text-[#f9faff] font-semibold tabular-nums text-right truncate">
                  {formatAmount(row.grossSalary)}
                </p>
                <p className="text-[13px] text-[#ff7bd4] tabular-nums text-right truncate">
                  {formatAmount(row.tax)}
                </p>

                <div className="flex justify-center">
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    value={row.loanInput}
                    onChange={(e) => onLoanChange(row.employeeId, e.target.value)}
                    className={deductionInputClass}
                    aria-label={`Loan deduction for ${row.employeeName}`}
                  />
                </div>
                <div className="flex justify-center">
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    value={row.advanceInput}
                    onChange={(e) => onAdvanceChange(row.employeeId, e.target.value)}
                    className={deductionInputClass}
                    aria-label={`Advance deduction for ${row.employeeName}`}
                  />
                </div>

                <p className="text-[13px] text-[#2f8cff] font-semibold tabular-nums text-right truncate">
                  {formatNetSalary(row.displayNetSalary)}
                </p>

                <div className="flex justify-center">
                  {canSave ? (
                    <PurpleLiquidButton
                      onClick={() => onSave(row)}
                      height={32}
                      borderRadius={10}
                      className="text-[11px] px-3"
                    >
                      Save
                    </PurpleLiquidButton>
                  ) : null}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
