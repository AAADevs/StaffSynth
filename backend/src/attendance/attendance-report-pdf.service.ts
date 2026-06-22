/**
 * Rich PDF attendance report — ported from Mongo puppeteer + HTML template
 */

import fs from "fs";
import path from "path";
import { prisma } from "../services/prisma.service";
import { format } from "date-fns";
import { buildAttendanceReportPdf } from "./attendance-report.service";

const TEMPLATE_PATH = path.join(
  process.cwd(),
  "src",
  "templates",
  "attendance-report.html",
);

export async function buildRichAttendancePdf(
  tenantId: string,
  startDate: string,
  endDate: string,
): Promise<Buffer> {
  const [settings, tenant, employees, records] = await Promise.all([
    prisma.tenantSetting.findUnique({ where: { tenantId } }),
    prisma.tenant.findUnique({ where: { id: tenantId } }),
    prisma.employee.findMany({
      where: { tenantId, status: "active", deletedAt: null },
      orderBy: { firstName: "asc" },
    }),
    prisma.attendance.findMany({
      where: {
        tenantId,
        employee: { deletedAt: null },
        workDate: { gte: startDate, lte: endDate },
      },
      include: { device: { select: { name: true } } },
      orderBy: [{ workDate: "asc" }, { employeeId: "asc" }],
    }),
  ]);

  const company = settings?.companyName ?? tenant?.name ?? "Company";
  const recordByKey = new Map(
    records.map((r) => [`${r.employeeId}-${r.workDate}`, r]),
  );

  const rows: string[] = [];
  const start = new Date(startDate);
  const end = new Date(endDate);

  for (
    let d = new Date(start);
    d <= end;
    d.setDate(d.getDate() + 1)
  ) {
    const dateKey = format(d, "yyyy-MM-dd");
    for (const emp of employees) {
      const rec = recordByKey.get(`${emp.id}-${dateKey}`);
      const name = `${emp.firstName} ${emp.lastName}`;
      if (!rec) {
        rows.push(
          `<tr><td>${name}</td><td>${dateKey}</td><td>-</td><td>-</td><td>0</td><td>ABSENT</td><td>-</td></tr>`,
        );
        continue;
      }
      const duration = Math.round(Number(rec.totalHours ?? 0) * 60);
      const clockIn = rec.checkIn?.slice(11, 16) ?? "-";
      const clockOut = rec.checkOut?.slice(11, 16) ?? "-";
      rows.push(
        `<tr><td>${name}</td><td>${dateKey}</td><td>${clockIn}</td><td>${clockOut}</td><td>${duration}m</td><td>${rec.status}</td><td>${rec.device?.name ?? "-"}</td></tr>`,
      );
    }
  }

  let html: string;
  if (fs.existsSync(TEMPLATE_PATH)) {
    html = fs
      .readFileSync(TEMPLATE_PATH, "utf8")
      .replace("{{company}}", company)
      .replace("{{from}}", startDate)
      .replace("{{to}}", endDate)
      .replace("{{rows}}", rows.join("\n"))
      .replace("{{generated}}", format(new Date(), "yyyy-MM-dd HH:mm"));
  } else {
    return buildAttendanceReportPdf(
      `Attendance Report ${startDate} to ${endDate}`,
      records.map((r) => ({
        employeeName: r.employeeId,
        workDate: r.workDate,
        checkIn: r.checkIn,
        checkOut: r.checkOut,
        status: r.status,
        totalHours: String(r.totalHours),
      })),
    );
  }

  try {
    // Optional: npm install puppeteer for rich PDF output
    const req = eval("require") as NodeRequire;
    const puppeteer = (() => {
      try {
        return req("puppeteer");
      } catch {
        return null;
      }
    })();
    if (!puppeteer) throw new Error("puppeteer not installed");
    const browser = await puppeteer.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "networkidle0" });
    const pdf = await page.pdf({
      format: "A4",
      margin: { top: "20mm", bottom: "20mm", left: "15mm", right: "15mm" },
      printBackground: true,
    });
    await browser.close();
    return Buffer.from(pdf);
  } catch {
    return buildAttendanceReportPdf(
      `Attendance Report ${startDate} to ${endDate}`,
      records.map((r) => ({
        employeeName: r.employeeId,
        workDate: r.workDate,
        checkIn: r.checkIn,
        checkOut: r.checkOut,
        status: r.status,
        totalHours: String(r.totalHours),
      })),
    );
  }
}
