import { prisma } from "../services/prisma.service";
import { tenantVisibleAttendance } from "./attendance.filters";
import { format } from "date-fns";

function escapePdfText(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

/** Minimal valid PDF 1.4 with a simple attendance table (no external deps). */
export function buildAttendanceReportPdf(
  title: string,
  rows: Array<{
    employeeName: string;
    workDate: string;
    checkIn: string | null;
    checkOut: string | null;
    status: string;
    totalHours: string;
  }>,
): Buffer {
  const lines: string[] = [
    title,
    `Generated: ${format(new Date(), "yyyy-MM-dd HH:mm")}`,
    "",
    "Employee | Date | Check-In | Check-Out | Status | Hours",
    ...rows.map(
      (r) =>
        `${r.employeeName} | ${r.workDate} | ${r.checkIn ?? "-"} | ${r.checkOut ?? "-"} | ${r.status} | ${r.totalHours}`,
    ),
  ];

  const contentLines = ["BT", "/F1 10 Tf", "50 750 Td", "14 TL"];
  for (const line of lines) {
    contentLines.push(`(${escapePdfText(line)}) Tj`);
    contentLines.push("T*");
  }
  contentLines.push("ET");
  const stream = contentLines.join("\n");
  const streamLen = Buffer.byteLength(stream, "utf8");

  const objects = [
    "1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj",
    "2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj",
    "3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>endobj",
    `4 0 obj<< /Length ${streamLen} >>stream\n${stream}\nendstream\nendobj`,
    "5 0 obj<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>endobj",
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, "utf8"));
    pdf += obj + "\n";
  }

  const xrefOffset = Buffer.byteLength(pdf, "utf8");
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer<< /Size ${objects.length + 1} /Root 1 0 R >>\n`;
  pdf += `startxref\n${xrefOffset}\n%%EOF`;

  return Buffer.from(pdf, "utf8");
}

export async function getAttendanceReportData(
  tenantId: string,
  startDate: string,
  endDate: string,
) {
  const records = await prisma.attendance.findMany({
    where: tenantVisibleAttendance(tenantId, {
      workDate: { gte: startDate, lte: endDate },
    }),
    include: {
      employee: {
        select: { firstName: true, lastName: true, employeeId: true },
      },
    },
    orderBy: [{ workDate: "asc" }, { employeeId: "asc" }],
  });

  return records.map((r) => ({
    employeeName: `${r.employee.firstName} ${r.employee.lastName} (${r.employee.employeeId})`,
    workDate: r.workDate,
    checkIn: r.checkIn,
    checkOut: r.checkOut,
    status: r.status,
    totalHours: String(r.totalHours ?? 0),
  }));
}
