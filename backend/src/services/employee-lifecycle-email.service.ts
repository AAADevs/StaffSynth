import nodemailer from "nodemailer";
import { Role } from "@prisma/client";
import { prisma } from "./prisma.service";
import logger from "../common/logger";

function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Capitalize the first letter of each word (e.g. "ghaniya khan" → "Ghaniya Khan"). */
function capitalizeName(value: string | null | undefined): string {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  return raw
    .split(/\s+/)
    .map((part) =>
      part ? part.charAt(0).toUpperCase() + part.slice(1).toLowerCase() : part,
    )
    .join(" ");
}

function formatEmployeeName(details: Pick<EmployeeLifecycleEmailDetails, "firstName" | "lastName">) {
  const firstName = capitalizeName(details.firstName);
  const lastName = capitalizeName(details.lastName);
  return {
    firstName,
    lastName,
    fullName: [firstName, lastName].filter(Boolean).join(" "),
  };
}

function createTransporter() {
  return nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASSWORD,
    },
  });
}

function assertEmailConfigured() {
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASSWORD) {
    throw new Error("Email is not configured (EMAIL_USER / EMAIL_PASSWORD).");
  }
}

function brandShell(params: {
  eyebrow: string;
  title: string;
  introHtml: string;
  bodyHtml: string;
}) {
  const currentYear = new Date().getFullYear();
  return `
    <!doctype html>
    <html>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>${escapeHtml(params.title)}</title>
      </head>
      <body style="margin:0; padding:0; background:#080d1f; font-family:Arial, Helvetica, sans-serif; color:#f9faff;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#080d1f; margin:0; padding:32px 12px;">
          <tr>
            <td align="center">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px; background:#0e162a; border:1px solid #263453; border-radius:18px; overflow:hidden;">
                <tr>
                  <td style="padding:28px 32px; background:linear-gradient(135deg,#111c36 0%,#1a1232 100%); border-bottom:1px solid #263453;">
                    <div style="font-size:22px; line-height:28px; font-weight:700; color:#ffffff;">StaffSynth</div>
                    <div style="font-size:13px; line-height:20px; color:#c3c8d9; margin-top:4px;">${escapeHtml(params.eyebrow)}</div>
                  </td>
                </tr>
                <tr>
                  <td style="padding:34px 32px 28px;">
                    <h1 style="margin:0 0 14px; color:#f9faff; font-size:26px; line-height:34px; font-weight:700;">${params.title}</h1>
                    <p style="margin:0 0 22px; color:#c3c8d9; font-size:15px; line-height:24px;">${params.introHtml}</p>
                    ${params.bodyHtml}
                  </td>
                </tr>
                <tr>
                  <td style="padding:20px 32px; background:#0a1022; border-top:1px solid #263453;">
                    <p style="margin:0; color:#8f98b3; font-size:12px; line-height:18px;">
                      &copy; ${currentYear} StaffSynth. This is an automated message from your workspace.
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </body>
    </html>
  `;
}

function detailCard(rows: Array<{ label: string; value: string }>) {
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px; background:#111c36; border:1px solid #263453; border-radius:12px;">
      <tr>
        <td style="padding:16px 18px;">
          ${rows
            .map(
              (row, index) => `
            <div style="color:#8f98b3; font-size:12px; line-height:18px; font-weight:700; text-transform:uppercase; letter-spacing:0.08em; margin-bottom:6px;${index > 0 ? " margin-top:14px;" : ""}">${escapeHtml(row.label)}</div>
            <div style="color:#f9faff; font-size:15px; line-height:22px;">${escapeHtml(row.value)}</div>
          `,
            )
            .join("")}
        </td>
      </tr>
    </table>
  `;
}

export type EmployeeLifecycleEmailDetails = {
  employeeCode: string;
  firstName: string;
  lastName: string;
  email?: string | null;
  departmentName?: string | null;
  position?: string | null;
  hireDateLabel?: string | null;
  lastWorkingDayLabel?: string | null;
  reasonForLeaving?: string | null;
};

/**
 * Active Super Admins, Admins, and HR-capable users for a tenant.
 * HR is matched by custom role name containing "HR", or employees create/edit permission.
 */
export async function findTenantHrAdminRecipients(tenantId: string): Promise<
  Array<{ email: string; firstName: string | null }>
> {
  const users = await prisma.user.findMany({
    where: {
      tenantId,
      isActive: true,
      deletedAt: null,
      OR: [
        { role: Role.SUPER_ADMIN },
        { role: Role.ADMIN },
        {
          customRole: {
            name: { contains: "HR", mode: "insensitive" },
          },
        },
        {
          customRole: {
            permissions: {
              some: {
                resource: "employees",
                action: { in: ["create", "edit"] },
              },
            },
          },
        },
      ],
    },
    select: {
      email: true,
      firstName: true,
    },
  });

  const seen = new Set<string>();
  const recipients: Array<{ email: string; firstName: string | null }> = [];
  for (const user of users) {
    const email = user.email?.trim().toLowerCase();
    if (!email || seen.has(email)) continue;
    seen.add(email);
    recipients.push({ email: user.email.trim(), firstName: user.firstName });
  }
  return recipients;
}

async function sendMail(params: {
  to: string;
  subject: string;
  text: string;
  html: string;
}) {
  assertEmailConfigured();
  const transporter = createTransporter();
  await transporter.sendMail({
    from: `"StaffSynth" <${process.env.EMAIL_USER}>`,
    ...params,
  });
}

export async function sendEmployeeOnboardedEmail(params: {
  to: string;
  details: EmployeeLifecycleEmailDetails;
}) {
  const { to, details } = params;
  const { firstName, fullName } = formatEmployeeName(details);
  const subject = "Welcome to the team — you've been onboarded";
  const rows = [
    { label: "Employee ID", value: details.employeeCode },
    { label: "Name", value: fullName },
    ...(details.departmentName
      ? [{ label: "Department", value: details.departmentName }]
      : []),
    ...(details.position ? [{ label: "Position", value: details.position }] : []),
    ...(details.hireDateLabel
      ? [{ label: "Hire date", value: details.hireDateLabel }]
      : []),
  ];

  await sendMail({
    to,
    subject,
    text: [
      `Hi ${firstName || "there"},`,
      "",
      "You have been onboarded in StaffSynth.",
      "",
      ...rows.map((row) => `${row.label}: ${row.value}`),
      "",
      "If you need workspace login access, your HR/admin will send a separate invitation.",
    ].join("\n"),
    html: brandShell({
      eyebrow: "Employee onboarding",
      title: `Hi ${escapeHtml(firstName || "there")},`,
      introHtml:
        "You have been <strong style=\"color:#34d399;\">onboarded</strong> in StaffSynth.",
      bodyHtml: `${detailCard(rows)}
        <p style="margin:0; color:#c3c8d9; font-size:13px; line-height:20px;">
          If you need workspace login access, your HR/admin will send a separate invitation.
        </p>`,
    }),
  });
}

export async function sendEmployeeOffboardedEmail(params: {
  to: string;
  details: EmployeeLifecycleEmailDetails;
}) {
  const { to, details } = params;
  const { firstName, fullName } = formatEmployeeName(details);
  const subject = "Your offboarding has been completed";
  const rows = [
    { label: "Employee ID", value: details.employeeCode },
    { label: "Name", value: fullName },
    ...(details.lastWorkingDayLabel
      ? [{ label: "Last working day", value: details.lastWorkingDayLabel }]
      : []),
    ...(details.reasonForLeaving
      ? [{ label: "Reason", value: details.reasonForLeaving }]
      : []),
  ];

  await sendMail({
    to,
    subject,
    text: [
      `Hi ${firstName || "there"},`,
      "",
      "Your offboarding has been completed in StaffSynth. Workspace access has been disabled if you had a login.",
      "",
      ...rows.map((row) => `${row.label}: ${row.value}`),
      "",
      "If you have questions, please contact your HR team.",
    ].join("\n"),
    html: brandShell({
      eyebrow: "Employee offboarding",
      title: `Hi ${escapeHtml(firstName || "there")},`,
      introHtml:
        "Your offboarding has been <strong style=\"color:#fbbf24;\">completed</strong> in StaffSynth. Workspace access has been disabled if you had a login.",
      bodyHtml: `${detailCard(rows)}
        <p style="margin:0; color:#c3c8d9; font-size:13px; line-height:20px;">
          If you have questions, please contact your HR team.
        </p>`,
    }),
  });
}

export async function sendEmployeeOnboardedAdminEmail(params: {
  to: string;
  adminFirstName?: string | null;
  details: EmployeeLifecycleEmailDetails;
}) {
  const { to, adminFirstName, details } = params;
  const { fullName } = formatEmployeeName(details);
  const greetingName = capitalizeName(adminFirstName) || "there";
  const subject = `Employee onboarded: ${fullName}`;
  const rows = [
    { label: "Employee ID", value: details.employeeCode },
    { label: "Name", value: fullName },
    ...(details.email ? [{ label: "Email", value: details.email }] : []),
    ...(details.departmentName
      ? [{ label: "Department", value: details.departmentName }]
      : []),
    ...(details.position ? [{ label: "Position", value: details.position }] : []),
    ...(details.hireDateLabel
      ? [{ label: "Hire date", value: details.hireDateLabel }]
      : []),
  ];

  await sendMail({
    to,
    subject,
    text: [
      `Hi ${greetingName},`,
      "",
      "A new team member has been successfully onboarded.",
      "",
      ...rows.map((row) => `${row.label}: ${row.value}`),
    ].join("\n"),
    html: brandShell({
      eyebrow: "HR notification",
      title: `Hi ${escapeHtml(greetingName)},`,
      introHtml:
        "A new team member has been successfully <strong style=\"color:#34d399;\">onboarded</strong>.",
      bodyHtml: detailCard(rows),
    }),
  });
}

export async function sendEmployeeOffboardedAdminEmail(params: {
  to: string;
  adminFirstName?: string | null;
  details: EmployeeLifecycleEmailDetails;
}) {
  const { to, adminFirstName, details } = params;
  const { fullName } = formatEmployeeName(details);
  const greetingName = capitalizeName(adminFirstName) || "there";
  const subject = `Employee offboarded: ${fullName}`;
  const rows = [
    { label: "Employee ID", value: details.employeeCode },
    { label: "Name", value: fullName },
    ...(details.email ? [{ label: "Email", value: details.email }] : []),
    ...(details.departmentName
      ? [{ label: "Department", value: details.departmentName }]
      : []),
    ...(details.lastWorkingDayLabel
      ? [{ label: "Last working day", value: details.lastWorkingDayLabel }]
      : []),
    ...(details.reasonForLeaving
      ? [{ label: "Reason", value: details.reasonForLeaving }]
      : []),
  ];

  await sendMail({
    to,
    subject,
    text: [
      `Hi ${greetingName},`,
      "",
      "An employee offboarding has been completed.",
      "",
      ...rows.map((row) => `${row.label}: ${row.value}`),
    ].join("\n"),
    html: brandShell({
      eyebrow: "HR notification",
      title: `Hi ${escapeHtml(greetingName)},`,
      introHtml:
        "An employee offboarding has been <strong style=\"color:#fbbf24;\">completed</strong> in StaffSynth.",
      bodyHtml: detailCard(rows),
    }),
  });
}

export async function notifyEmployeeOnboarded(params: {
  tenantId: string;
  details: EmployeeLifecycleEmailDetails;
}) {
  const { tenantId, details } = params;
  const employeeEmail = details.email?.trim();

  if (employeeEmail) {
    try {
      await sendEmployeeOnboardedEmail({ to: employeeEmail, details });
      logger.info("Employee onboarded email sent", {
        tenantId,
        employeeCode: details.employeeCode,
        to: employeeEmail,
      });
    } catch (error) {
      logger.error("Failed to send employee onboarded email", {
        tenantId,
        employeeCode: details.employeeCode,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  } else {
    logger.warn("Employee onboarded email skipped: no employee email", {
      tenantId,
      employeeCode: details.employeeCode,
    });
  }

  const admins = await findTenantHrAdminRecipients(tenantId);
  const skip = employeeEmail?.toLowerCase() ?? "";
  await Promise.all(
    admins
      .filter((admin) => admin.email.toLowerCase() !== skip)
      .map(async (admin) => {
        try {
          await sendEmployeeOnboardedAdminEmail({
            to: admin.email,
            adminFirstName: admin.firstName,
            details,
          });
          logger.info("Employee onboarded admin email sent", {
            tenantId,
            employeeCode: details.employeeCode,
            to: admin.email,
          });
        } catch (error) {
          logger.error("Failed to send employee onboarded admin email", {
            tenantId,
            employeeCode: details.employeeCode,
            to: admin.email,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }),
  );
}

export async function notifyEmployeeOffboarded(params: {
  tenantId: string;
  details: EmployeeLifecycleEmailDetails;
}) {
  const { tenantId, details } = params;
  const employeeEmail = details.email?.trim();

  if (employeeEmail) {
    try {
      await sendEmployeeOffboardedEmail({ to: employeeEmail, details });
      logger.info("Employee offboarded email sent", {
        tenantId,
        employeeCode: details.employeeCode,
        to: employeeEmail,
      });
    } catch (error) {
      logger.error("Failed to send employee offboarded email", {
        tenantId,
        employeeCode: details.employeeCode,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  } else {
    logger.warn("Employee offboarded email skipped: no employee email", {
      tenantId,
      employeeCode: details.employeeCode,
    });
  }

  const admins = await findTenantHrAdminRecipients(tenantId);
  const skip = employeeEmail?.toLowerCase() ?? "";
  await Promise.all(
    admins
      .filter((admin) => admin.email.toLowerCase() !== skip)
      .map(async (admin) => {
        try {
          await sendEmployeeOffboardedAdminEmail({
            to: admin.email,
            adminFirstName: admin.firstName,
            details,
          });
          logger.info("Employee offboarded admin email sent", {
            tenantId,
            employeeCode: details.employeeCode,
            to: admin.email,
          });
        } catch (error) {
          logger.error("Failed to send employee offboarded admin email", {
            tenantId,
            employeeCode: details.employeeCode,
            to: admin.email,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }),
  );
}
