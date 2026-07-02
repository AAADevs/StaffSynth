export type PayrollDraftRow = {
  employeeId: string;
  employeeName: string;
  totalHours: string;
  basicSalary: string;
  medical: string;
  transport: string;
  hoursPay: string;
  grossSalary: string;
  tax: string;
  netSalary: string;
  loanDeduction?: string;
  advanceDeduction?: string;
  presentDays?: number;
  absentDays?: number;
  leaveDays?: number;
};

export type PayrollDeductionInputs = {
  loan: string;
  advance: string;
};

export function parseDeductionInput(value: string): number {
  const trimmed = value.trim();
  if (!trimmed) return 0;
  const num = Number(trimmed);
  return Number.isFinite(num) && num >= 0 ? num : 0;
}

export function computePayrollNetSalary(
  row: Pick<PayrollDraftRow, "grossSalary" | "tax">,
  deductions: PayrollDeductionInputs,
): number {
  const gross = Number(row.grossSalary || 0);
  const tax = Number(row.tax || 0);
  const loan = parseDeductionInput(deductions.loan);
  const advance = parseDeductionInput(deductions.advance);
  return Math.max(0, Math.round((gross - tax - loan - advance) * 100) / 100);
}

export function draftDeductionToInput(value?: string): string {
  const num = Number(value || 0);
  return num > 0 ? String(num) : "";
}
