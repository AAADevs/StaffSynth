/**
 * Salary Slip PDF Generator
 * 
 * Generates professional salary slip PDFs using jsPDF + jspdf-autotable.
 * Each salary slip includes:
 * - Company header
 * - Employee details
 * - Pay period
 * - Earnings breakdown
 * - Deductions breakdown
 * - Net pay summary
 * 
 * @module services/salary-slip-pdf
 */

export interface SalarySlipData {
  employee: {
    id: number;
    employeeId?: string;
    firstName?: string;
    lastName?: string;
    email?: string;
    department?: string;
    designation?: string;
    hireDate?: Date | string;
  };
  entry: {
    id: number;
    baseSalary?: number;
    regularPay?: number;
    overtimePay?: number;
    medicalAllowance?: number;
    transportationAllowance?: number;
    absentDeduction?: number;
    grossPay: number;
    taxDeduction?: number;
    loanDeduction?: number;
    advanceDeduction?: number;
    netPay: number;
    currency?: string;
    snapshotData?: any;
    calculatedAt?: Date | string;
    paidAt?: Date | string;
    status?: string;
  };
  period?: {
    periodStart?: Date | string;
    periodEnd?: Date | string;
    status?: string;
  };
  companySettings?: {
    companyName?: string;
    timezone?: string;
    currency?: string;
  } | null;
  companyId: string;
}

function formatCurrency(amount: number | undefined | null, currency: string): string {
  if (amount === undefined || amount === null) return `${currency} 0.00`;
  return `${currency} ${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatDate(date: Date | string | undefined | null): string {
  if (!date) return 'N/A';
  const d = new Date(date);
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
}

export async function generateSalarySlipPDF(data: SalarySlipData): Promise<Buffer> {
  const { jsPDF } = await import('jspdf');
  const autoTable = (await import('jspdf-autotable')).default;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const currency = data.entry.currency || data.companySettings?.currency || 'USD';
  const companyName = data.companySettings?.companyName || data.companyId;
  const pageWidth = doc.internal.pageSize.getWidth();

  // ============================
  // HEADER
  // ============================
  
  // Company name header with background
  doc.setFillColor(30, 58, 95); // Dark blue
  doc.rect(0, 0, pageWidth, 30, 'F');
  
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(20);
  doc.setFont('helvetica', 'bold');
  doc.text(companyName, pageWidth / 2, 14, { align: 'center' });
  
  doc.setFontSize(12);
  doc.setFont('helvetica', 'normal');
  doc.text('SALARY SLIP', pageWidth / 2, 23, { align: 'center' });

  // ============================
  // PAY PERIOD INFO
  // ============================
  
  doc.setTextColor(0, 0, 0);
  doc.setFontSize(10);
  
  let y = 38;
  
  // Pay period bar
  doc.setFillColor(240, 242, 245);
  doc.rect(14, y - 4, pageWidth - 28, 10, 'F');
  doc.setFont('helvetica', 'bold');
  doc.text('Pay Period:', 18, y + 2);
  doc.setFont('helvetica', 'normal');
  const periodText = data.period
    ? `${formatDate(data.period.periodStart)} - ${formatDate(data.period.periodEnd)}`
    : 'N/A';
  doc.text(periodText, 55, y + 2);
  
  if (data.entry.paidAt) {
    doc.text(`Paid: ${formatDate(data.entry.paidAt)}`, pageWidth - 14, y + 2, { align: 'right' });
  }

  // ============================
  // EMPLOYEE DETAILS
  // ============================
  
  y = 55;
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('Employee Details', 14, y);
  y += 2;
  doc.setDrawColor(30, 58, 95);
  doc.setLineWidth(0.5);
  doc.line(14, y, pageWidth - 14, y);
  
  y += 7;
  doc.setFontSize(9);
  
  const employeeName = `${data.employee.firstName || ''} ${data.employee.lastName || ''}`.trim() || 'N/A';
  
  const empDetailsLeft = [
    ['Name:', employeeName],
    ['Employee ID:', data.employee.employeeId || `#${data.employee.id}`],
    ['Department:', data.employee.department || 'N/A'],
  ];
  
  const empDetailsRight = [
    ['Designation:', data.employee.designation || 'N/A'],
    ['Email:', data.employee.email || 'N/A'],
    ['Date of Joining:', formatDate(data.employee.hireDate)],
  ];
  
  const leftX = 18;
  const rightX = pageWidth / 2 + 5;
  const labelWidth = 35;
  
  for (let i = 0; i < Math.max(empDetailsLeft.length, empDetailsRight.length); i++) {
    if (empDetailsLeft[i]) {
      doc.setFont('helvetica', 'bold');
      doc.text(empDetailsLeft[i][0], leftX, y);
      doc.setFont('helvetica', 'normal');
      doc.text(empDetailsLeft[i][1], leftX + labelWidth, y);
    }
    if (empDetailsRight[i]) {
      doc.setFont('helvetica', 'bold');
      doc.text(empDetailsRight[i][0], rightX, y);
      doc.setFont('helvetica', 'normal');
      doc.text(empDetailsRight[i][1], rightX + labelWidth, y);
    }
    y += 6;
  }

  // ============================
  // EARNINGS & DEDUCTIONS TABLE
  // ============================
  
  y += 5;
  
  // Build earnings list
  const earnings: [string, number][] = [];
  if (data.entry.baseSalary) earnings.push(['Base Salary', data.entry.baseSalary]);
  if (data.entry.regularPay) earnings.push(['Regular Pay', data.entry.regularPay]);
  if (data.entry.overtimePay) earnings.push(['Overtime Pay', data.entry.overtimePay]);
  if (data.entry.medicalAllowance) earnings.push(['Medical Allowance', data.entry.medicalAllowance]);
  if (data.entry.transportationAllowance) earnings.push(['Transportation Allowance', data.entry.transportationAllowance]);
  
  // If no breakdown available, use grossPay
  if (earnings.length === 0) {
    earnings.push(['Gross Pay', data.entry.grossPay]);
  }
  
  // Build deductions list
  const deductions: [string, number][] = [];
  if (data.entry.absentDeduction) deductions.push(['Absent Deduction', data.entry.absentDeduction]);
  if (data.entry.taxDeduction) deductions.push(['Tax Deduction', data.entry.taxDeduction]);
  if (data.entry.loanDeduction) deductions.push(['Loan Deduction', data.entry.loanDeduction]);
  if (data.entry.advanceDeduction) deductions.push(['Advance Deduction', data.entry.advanceDeduction]);
  
  // Create side-by-side table
  const maxRows = Math.max(earnings.length, deductions.length);
  const tableData: string[][] = [];
  
  for (let i = 0; i < maxRows; i++) {
    const row: string[] = [];
    if (earnings[i]) {
      row.push(earnings[i][0], formatCurrency(earnings[i][1], currency));
    } else {
      row.push('', '');
    }
    if (deductions[i]) {
      row.push(deductions[i][0], formatCurrency(deductions[i][1], currency));
    } else {
      row.push('', '');
    }
    tableData.push(row);
  }
  
  // Totals row
  const totalEarnings = earnings.reduce((sum, e) => sum + e[1], 0);
  const totalDeductions = deductions.reduce((sum, d) => sum + d[1], 0);
  tableData.push([
    'Total Earnings',
    formatCurrency(totalEarnings, currency),
    'Total Deductions',
    formatCurrency(totalDeductions, currency),
  ]);
  
  autoTable(doc, {
    head: [['Earnings', 'Amount', 'Deductions', 'Amount']],
    body: tableData,
    startY: y,
    theme: 'grid',
    styles: { fontSize: 9, cellPadding: 3 },
    headStyles: {
      fillColor: [30, 58, 95],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    columnStyles: {
      0: { cellWidth: 55 },
      1: { cellWidth: 35, halign: 'right' },
      2: { cellWidth: 55 },
      3: { cellWidth: 35, halign: 'right' },
    },
    didParseCell: (data: any) => {
      // Bold the totals row
      if (data.row.index === tableData.length - 1) {
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.fillColor = [240, 242, 245];
      }
    },
  });
  
  // Get y position after table
  const finalY = (doc as any).lastAutoTable?.finalY || y + 60;
  
  // ============================
  // NET PAY SUMMARY
  // ============================
  
  const netY = finalY + 10;
  
  // Net pay box
  doc.setFillColor(30, 58, 95);
  doc.roundedRect(14, netY, pageWidth - 28, 18, 3, 3, 'F');
  
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.text('NET PAY', 22, netY + 11);
  doc.setFontSize(14);
  doc.text(formatCurrency(data.entry.netPay, currency), pageWidth - 22, netY + 11, { align: 'right' });
  
  // ============================
  // FOOTER
  // ============================
  
  doc.setTextColor(150, 150, 150);
  doc.setFontSize(7);
  doc.setFont('helvetica', 'normal');
  const footerY = doc.internal.pageSize.getHeight() - 15;
  doc.text('This is a computer-generated document. No signature is required.', pageWidth / 2, footerY, { align: 'center' });
  doc.text(`Generated on: ${new Date().toLocaleString()}`, pageWidth / 2, footerY + 4, { align: 'center' });
  doc.text(`Slip ID: ${data.entry.id} | ${companyName}`, pageWidth / 2, footerY + 8, { align: 'center' });

  // Return as Buffer
  const arrayBuffer = doc.output('arraybuffer');
  return Buffer.from(arrayBuffer);
}
