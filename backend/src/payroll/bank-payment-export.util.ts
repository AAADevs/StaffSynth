/**
 * Bank payment file helpers — CSV for bulk bank transfer.
 */

export type PaymentExportRow = {
  employeeCode: string;
  employeeName: string;
  accountTitle: string;
  bankName: string;
  accountNumber: string;
  iban: string;
  bankBranchName: string;
  amount: number;
  currency: string;
  periodStart?: string;
  periodEnd?: string;
  missingBankDetails: boolean;
};

function csvEscape(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function buildBankPaymentCsv(rows: PaymentExportRow[]): string {
  const headers = [
    "Employee ID",
    "Employee Name",
    "Account Title",
    "Bank Name",
    "Account Number",
    "IBAN",
    "Bank Branch",
    "Amount",
    "Currency",
    "Period Start",
    "Period End",
    "Missing Bank Details",
  ];

  const lines = [headers.join(",")];
  for (const row of rows) {
    lines.push(
      [
        csvEscape(row.employeeCode),
        csvEscape(row.employeeName),
        csvEscape(row.accountTitle),
        csvEscape(row.bankName),
        csvEscape(row.accountNumber),
        csvEscape(row.iban),
        csvEscape(row.bankBranchName),
        row.amount.toFixed(2),
        csvEscape(row.currency),
        csvEscape(row.periodStart || ""),
        csvEscape(row.periodEnd || ""),
        row.missingBankDetails ? "YES" : "NO",
      ].join(","),
    );
  }

  return lines.join("\n") + "\n";
}

export function hasBankPaymentDetails(input: {
  accountNumber?: string | null;
  iban?: string | null;
}): boolean {
  return Boolean(
    (input.iban && String(input.iban).trim()) ||
      (input.accountNumber && String(input.accountNumber).trim()),
  );
}
