import nodemailer from "nodemailer";
import { prisma } from "../../src/services/prisma.service";
import { disabledEmployeeFilter } from "./employee.filters";
import {
  computeDataRetentionUntil,
  formatRetentionDate,
} from "./employee-retention";

function employeeNotFoundError(): Error {
  const err = new Error("Employee not found") as Error & { statusCode: number };
  err.statusCode = 404;
  return err;
}

function badRequestError(message: string): Error {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = 400;
  return err;
}

function escapeCsv(value: unknown): string {
  const raw = value == null ? "" : String(value);
  if (/[",\n\r]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

function money(value: unknown): string {
  if (value == null || value === "") return "0";
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(2) : String(value);
}

function formatDate(value: Date | string | null | undefined): string {
  if (!value) return "";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toISOString().slice(0, 10);
}

/**
 * Load a disabled employee package scoped strictly to employeeId + tenantId.
 */
export async function loadOffboardExportPackage(employeeId: string, tenantId: string) {
  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, tenantId, ...disabledEmployeeFilter },
    include: {
      department: { select: { id: true, name: true } },
      shift: { select: { id: true, name: true, startTime: true, endTime: true } },
      documents: true,
      offboarding: true,
      reportingManager: {
        select: {
          id: true,
          employeeId: true,
          firstName: true,
          lastName: true,
        },
      },
    },
  });

  if (!employee) {
    throw employeeNotFoundError();
  }

  // Every query below is double-scoped: employee UUID + tenantId.
  const [attendances, payrolls, loans, leaveApplications, leaveBalances, audits, activityLogs] =
    await Promise.all([
      prisma.attendance.findMany({
        where: { employeeId, tenantId },
        orderBy: { workDate: "asc" },
      }),
      prisma.payroll.findMany({
        where: { employeeId, tenantId },
        orderBy: [{ year: "desc" }, { month: "desc" }],
      }),
      prisma.loan.findMany({
        where: { employeeId, tenantId },
        include: {
          installments: { orderBy: { scheduledDate: "asc" } },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.leaveApplication.findMany({
        where: { employeeId, tenantId },
        include: { policy: { select: { name: true, type: true } } },
        orderBy: { startDate: "desc" },
      }),
      prisma.leaveBalance.findMany({
        where: { employeeId, tenantId },
        include: { policy: { select: { name: true, type: true } } },
        orderBy: { year: "desc" },
      }),
      prisma.attendanceManualAudit.findMany({
        where: { employeeId, tenantId },
        orderBy: { timestamp: "desc" },
        take: 500,
      }),
      prisma.attendanceActivityLog.findMany({
        where: { employeeId, tenantId },
        orderBy: { createdAt: "desc" },
        take: 500,
      }),
    ]);

  // Defense-in-depth: reject any row that somehow escaped the employee filter.
  const assertOwned = <T extends { employeeId?: string | null }>(
    rows: T[],
    label: string,
  ) => {
    for (const row of rows) {
      if (row.employeeId && row.employeeId !== employeeId) {
        throw badRequestError(`Data integrity check failed for ${label}.`);
      }
    }
  };

  assertOwned(attendances, "attendance");
  assertOwned(payrolls, "payroll");
  assertOwned(loans, "loans");
  assertOwned(leaveApplications, "leave applications");
  assertOwned(leaveBalances, "leave balances");
  assertOwned(audits, "attendance audits");
  assertOwned(activityLogs, "activity logs");

  const offboardedAt = employee.offboardedAt ?? new Date();
  const dataRetentionUntil = computeDataRetentionUntil(offboardedAt);

  return {
    employee,
    attendances,
    payrolls,
    loans,
    leaveApplications,
    leaveBalances,
    audits,
    activityLogs,
    offboardedAt,
    dataRetentionUntil,
    retentionDateLabel: formatRetentionDate(dataRetentionUntil),
  };
}

export function buildAttendanceCsv(
  pkg: Awaited<ReturnType<typeof loadOffboardExportPackage>>,
): string {
  const headers = [
    "employee_uuid",
    "employee_code",
    "employee_name",
    "work_date",
    "status",
    "check_in",
    "check_out",
    "total_hours",
    "late_minutes",
    "early_out_minutes",
    "overtime_minutes",
    "payable_minutes",
    "method",
    "source",
    "status_reason",
    "override_reason",
  ];

  const name = `${pkg.employee.firstName} ${pkg.employee.lastName}`.trim();
  const lines = [headers.join(",")];

  for (const row of pkg.attendances) {
    // Re-assert ownership on every emitted row
    if (row.employeeId !== pkg.employee.id) continue;
    lines.push(
      [
        pkg.employee.id,
        pkg.employee.employeeId,
        name,
        row.workDate,
        row.status,
        row.checkIn ?? "",
        row.checkOut ?? "",
        money(row.totalHours),
        row.lateMinutes,
        row.earlyOutMinutes,
        row.overtimeMinutes,
        row.payableMinutes,
        row.method,
        row.source,
        row.statusReason ?? "",
        row.overrideReason ?? "",
      ]
        .map(escapeCsv)
        .join(","),
    );
  }

  return lines.join("\n");
}

export async function buildOffboardRecordsPdf(
  pkg: Awaited<ReturnType<typeof loadOffboardExportPackage>>,
): Promise<Buffer> {
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;

  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const emp = pkg.employee;
  const name = `${emp.firstName} ${emp.lastName}`.trim();

  const addSectionTitle = (title: string, y: number) => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor(30, 58, 95);
    doc.text(title, 14, y);
    return y + 6;
  };

  // Header
  doc.setFillColor(30, 58, 95);
  doc.rect(0, 0, pageWidth, 28, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text("Employee Offboarding Data Export", pageWidth / 2, 12, { align: "center" });
  doc.setFontSize(10);
  doc.setFont("helvetica", "normal");
  doc.text(name, pageWidth / 2, 20, { align: "center" });

  let y = 36;
  doc.setTextColor(180, 40, 40);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text(
    `This employee record will be permanently deleted from the system on ${pkg.retentionDateLabel}.`,
    14,
    y,
    { maxWidth: pageWidth - 28 },
  );
  y += 10;

  doc.setTextColor(0, 0, 0);
  y = addSectionTitle("1. Employee Profile", y);
  autoTable(doc, {
    startY: y,
    theme: "grid",
    head: [["Field", "Value"]],
    body: [
      ["Employee Code", emp.employeeId],
      ["Full Name", name],
      ["Email", emp.email ?? "—"],
      ["Phone", emp.phone ?? "—"],
      ["Department", emp.department?.name ?? "—"],
      ["Position", emp.position || emp.designation || "—"],
      ["Employment Type", emp.employmentType ?? "—"],
      ["Hire Date", formatDate(emp.hireDate) || "—"],
      ["Status", emp.status],
      ["Offboarded At", formatDate(emp.offboardedAt) || "—"],
      ["Data Retention Until", pkg.retentionDateLabel],
      ["Shift", emp.shift?.name ?? "—"],
      ["Reporting Manager", emp.reportingManager
        ? `${emp.reportingManager.firstName} ${emp.reportingManager.lastName} (${emp.reportingManager.employeeId})`
        : "—"],
      ["National ID", emp.nationalId ?? "—"],
      ["Bank", emp.bankName ?? "—"],
      ["Account Title", emp.accountTitle ?? "—"],
      ["IBAN", emp.iban ?? "—"],
    ],
    styles: { fontSize: 8 },
    headStyles: { fillColor: [30, 58, 95] },
    margin: { left: 14, right: 14 },
  });
  y = ((doc as any).lastAutoTable?.finalY ?? y) + 10;

  // Employment / offboarding history
  const ob = emp.offboarding;
  if (ob) {
    if (y > 250) {
      doc.addPage();
      y = 20;
    }
    y = addSectionTitle("2. Employment Exit & Settlement History", y);
    autoTable(doc, {
      startY: y,
      theme: "grid",
      head: [["Field", "Value"]],
      body: [
        ["Reason for Leaving", ob.reasonForLeaving],
        ["Resignation Date", formatDate(ob.resignationDate) || "—"],
        ["Last Working Day", formatDate(ob.lastWorkingDay) || "—"],
        ["Notice Period", ob.noticePeriod ?? "—"],
        ["Effective Termination", formatDate(ob.effectiveTerminationDate) || "—"],
        ["Exit Type", ob.exitType ?? "—"],
        ["Rehire Eligible", ob.rehireEligible ? "Yes" : "No"],
        ["HR Remarks", ob.hrRemarks ?? "—"],
        ["RM Clearance", ob.reportingManagerClearance],
        ["HR Clearance", ob.hrClearance],
        ["IT Clearance", ob.itClearance],
        ["Finance Clearance", ob.financeClearance],
        ["Admin Clearance", ob.administrationClearance],
        ["Last Salary", money(ob.lastSalary)],
        ["Pending Salary", money(ob.pendingSalary)],
        ["Leave Encashment", money(ob.leaveEncashment)],
        ["Bonus", money(ob.bonus)],
        ["Overtime", money(ob.overtime)],
        ["Deductions", money(ob.deductions)],
        ["Loan Recovery", money(ob.loanRecovery)],
        ["Final Settlement", money(ob.finalSettlementAmount)],
        ["Payment Method", ob.paymentMethod ?? "—"],
        ["Settlement Date", formatDate(ob.settlementDate) || "—"],
      ],
      styles: { fontSize: 8 },
      headStyles: { fillColor: [30, 58, 95] },
      margin: { left: 14, right: 14 },
    });
    y = ((doc as any).lastAutoTable?.finalY ?? y) + 10;
  }

  // Salary snapshot
  if (y > 250) {
    doc.addPage();
    y = 20;
  }
  y = addSectionTitle("3. Salary Record (Current Snapshot)", y);
  autoTable(doc, {
    startY: y,
    theme: "grid",
    head: [["Field", "Value"]],
    body: [
      ["Salary Type", emp.salaryType],
      ["Basic Salary", money(emp.basicSalary)],
      ["Medical Allowance", money(emp.medicalAllowance)],
      ["Transport Allowance", money(emp.transportationAllowance)],
      ["House Allowance", money(emp.houseAllowance)],
      ["Other Allowances", money(emp.otherAllowances)],
      ["Monthly Salary", money(emp.monthlySalary)],
      ["Currency", emp.currency],
      ["Tax Number", emp.taxNumber ?? "—"],
      ["Tax Category", emp.taxCategory ?? "—"],
    ],
    styles: { fontSize: 8 },
    headStyles: { fillColor: [30, 58, 95] },
    margin: { left: 14, right: 14 },
  });
  y = ((doc as any).lastAutoTable?.finalY ?? y) + 10;

  // Payrolls
  doc.addPage();
  y = 20;
  y = addSectionTitle("4. Payroll History", y);
  autoTable(doc, {
    startY: y,
    theme: "grid",
    head: [["Period", "Gross", "Net", "Status", "Currency"]],
    body:
      pkg.payrolls.length === 0
        ? [["—", "—", "—", "No payroll records", "—"]]
        : pkg.payrolls
            .filter((p) => p.employeeId === emp.id)
            .map((p) => [
              `${String(p.month).padStart(2, "0")}/${p.year}`,
              money(p.grossSalary),
              money(p.netSalary),
              p.status ?? "—",
              p.currency,
            ]),
    styles: { fontSize: 8 },
    headStyles: { fillColor: [30, 58, 95] },
    margin: { left: 14, right: 14 },
  });
  y = ((doc as any).lastAutoTable?.finalY ?? y) + 10;

  // Loans
  y = addSectionTitle("5. Loans & Advances", y);
  autoTable(doc, {
    startY: y,
    theme: "grid",
    head: [["Type", "Amount", "Remaining", "Status", "Installments"]],
    body:
      pkg.loans.length === 0
        ? [["—", "—", "—", "No loan records", "—"]]
        : pkg.loans
            .filter((l) => l.employeeId === emp.id)
            .map((l) => [
              l.type,
              money(l.amount),
              money(l.remainingBalance),
              l.status,
              String(l.installments?.length ?? 0),
            ]),
    styles: { fontSize: 8 },
    headStyles: { fillColor: [30, 58, 95] },
    margin: { left: 14, right: 14 },
  });
  y = ((doc as any).lastAutoTable?.finalY ?? y) + 10;

  // Leave
  y = addSectionTitle("6. Leave History", y);
  autoTable(doc, {
    startY: y,
    theme: "grid",
    head: [["Policy", "Start", "End", "Days", "Status"]],
    body:
      pkg.leaveApplications.length === 0
        ? [["—", "—", "—", "—", "No leave records"]]
        : pkg.leaveApplications
            .filter((l) => l.employeeId === emp.id)
            .map((l) => [
              l.policy?.name ?? "—",
              formatDate(l.startDate),
              formatDate(l.endDate),
              String(l.totalDays),
              l.status,
            ]),
    styles: { fontSize: 8 },
    headStyles: { fillColor: [30, 58, 95] },
    margin: { left: 14, right: 14 },
  });
  y = ((doc as any).lastAutoTable?.finalY ?? y) + 10;

  // Documents
  doc.addPage();
  y = 20;
  y = addSectionTitle("7. Documents", y);
  autoTable(doc, {
    startY: y,
    theme: "grid",
    head: [["Type", "File URL / Path", "Expiry"]],
    body:
      emp.documents.length === 0
        ? [["—", "No documents on file", "—"]]
        : emp.documents.map((d) => [
            d.documentType,
            d.fileUrl,
            formatDate(d.expiryDate) || "—",
          ]),
    styles: { fontSize: 7 },
    headStyles: { fillColor: [30, 58, 95] },
    margin: { left: 14, right: 14 },
  });
  y = ((doc as any).lastAutoTable?.finalY ?? y) + 10;

  // Audit logs
  y = addSectionTitle("8. Attendance Audit Logs", y);
  autoTable(doc, {
    startY: y,
    theme: "grid",
    head: [["When", "Work Date", "Admin", "Reason"]],
    body:
      pkg.audits.length === 0
        ? [["—", "—", "—", "No audit logs"]]
        : pkg.audits
            .filter((a) => a.employeeId === emp.id)
            .slice(0, 100)
            .map((a) => [
              a.timestamp.toISOString(),
              a.workDate,
              a.adminId,
              a.reason,
            ]),
    styles: { fontSize: 7 },
    headStyles: { fillColor: [30, 58, 95] },
    margin: { left: 14, right: 14 },
  });
  y = ((doc as any).lastAutoTable?.finalY ?? y) + 10;

  y = addSectionTitle("9. Attendance Activity Logs", y);
  autoTable(doc, {
    startY: y,
    theme: "grid",
    head: [["When", "Action", "Source", "Device"]],
    body:
      pkg.activityLogs.length === 0
        ? [["—", "—", "—", "No activity logs"]]
        : pkg.activityLogs
            .filter((a) => a.employeeId === emp.id)
            .slice(0, 100)
            .map((a) => [
              a.createdAt.toISOString(),
              a.action,
              a.source,
              a.deviceName ?? a.deviceId ?? "—",
            ]),
    styles: { fontSize: 7 },
    headStyles: { fillColor: [30, 58, 95] },
    margin: { left: 14, right: 14 },
  });

  // Footer note on last page
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(120, 120, 120);
    doc.text(
      `Confidential · Employee ${emp.employeeId} only · Page ${i}/${pageCount} · Retention ends ${pkg.retentionDateLabel}`,
      pageWidth / 2,
      doc.internal.pageSize.getHeight() - 8,
      { align: "center" },
    );
  }

  return Buffer.from(doc.output("arraybuffer"));
}

function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function emailOffboardExport(params: {
  employeeId: string;
  tenantId: string;
  toEmail: string;
  includeCsv: boolean;
  includePdf: boolean;
  sentByUserId: string;
}) {
  const { employeeId, tenantId, toEmail, includeCsv, includePdf, sentByUserId } = params;

  if (!includeCsv && !includePdf) {
    throw badRequestError("Select at least one attachment (CSV or PDF).");
  }

  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASSWORD) {
    throw badRequestError("Email is not configured on the server.");
  }

  const pkg = await loadOffboardExportPackage(employeeId, tenantId);
  const attachments: Array<{ filename: string; content: Buffer | string; contentType: string }> = [];

  const safeCode = pkg.employee.employeeId.replace(/[^a-zA-Z0-9_-]/g, "_");
  const name = `${pkg.employee.firstName} ${pkg.employee.lastName}`.trim();

  if (includeCsv) {
    attachments.push({
      filename: `attendance-${safeCode}.csv`,
      content: buildAttendanceCsv(pkg),
      contentType: "text/csv",
    });
  }

  if (includePdf) {
    const pdf = await buildOffboardRecordsPdf(pkg);
    attachments.push({
      filename: `offboard-records-${safeCode}.pdf`,
      content: pdf,
      contentType: "application/pdf",
    });
  }

  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASSWORD,
    },
  });

  await transporter.sendMail({
    from: `"StaffSynth" <${process.env.EMAIL_USER}>`,
    to: toEmail,
    subject: `Offboarding data of the employee ${name}`,
    text: [
      `Offboarding data export for ${name}.`,
      "",
      `IMPORTANT: This employee record will be permanently deleted from the system on ${pkg.retentionDateLabel}.`,
      "Please retain these files securely if needed for compliance.",
      "",
      `Sent by user id: ${sentByUserId}`,
      "This message contains confidential employee data for one employee only.",
    ].join("\n"),
    html: `
      <p>Offboarding data export for <strong>${escapeHtml(name)}</strong>.</p>
      <p style="color:#b91c1c;"><strong>IMPORTANT:</strong> This employee record will be permanently deleted from the system on <strong>${escapeHtml(pkg.retentionDateLabel)}</strong>.</p>
      <p>Please retain these files securely if needed for compliance. Attachments contain data for this employee only.</p>
    `,
    attachments,
  });

  return {
    toEmail,
    employeeId: pkg.employee.id,
    employeeCode: pkg.employee.employeeId,
    dataRetentionUntil: pkg.dataRetentionUntil.toISOString(),
    retentionDateLabel: pkg.retentionDateLabel,
    attachments: attachments.map((a) => a.filename),
  };
}
