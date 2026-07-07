import jwt from "jsonwebtoken";
import { Role } from "@prisma/client";
import { prisma } from "./prisma.service";
import { sendInviteEmail } from "./email.service";

function httpError(message: string, statusCode = 500): Error & { statusCode: number } {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = statusCode;
  return err;
}

function formatRoleName(value: unknown) {
  return String(value ?? Role.USER)
    .toLowerCase()
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function getFrontendUrl() {
  const frontendUrl = process.env.FRONTEND_URL || process.env.VITE_FRONTEND_URL;
  if (!frontendUrl) {
    throw httpError(
      "FRONTEND_URL or VITE_FRONTEND_URL must be configured before sending invitations.",
      500,
    );
  }
  return frontendUrl.replace(/\/+$/, "");
}

export type InvitationEmailPayload = {
  email: string;
  firstName: string | null;
  setupUrl: string;
  roleName: string;
  roleDescription?: string | null;
};

export async function generateInvitation(
  tenantId: string,
  userId: string,
): Promise<InvitationEmailPayload> {
  const existing = await prisma.user.findFirst({
    where: { id: userId, tenantId },
    select: { id: true },
  });

  if (!existing) {
    throw new Error("User not found or access denied");
  }

  const user = await prisma.user.update({
    where: { id: userId },
    data: {
      invitationTokenVersion: { increment: 1 },
    },
    select: {
      id: true,
      email: true,
      firstName: true,
      role: true,
      invitationTokenVersion: true,
      customRole: {
        select: {
          name: true,
          description: true,
        },
      },
    },
  });

  const inviteToken = jwt.sign(
    { userId: user.id, type: "INVITATION", v: user.invitationTokenVersion },
    process.env.JWT_SECRET || "your_secret_key",
    { expiresIn: "48h" },
  );

  const setupUrl = `${getFrontendUrl()}/accept-invitation?token=${inviteToken}`;
  const roleName = user.customRole?.name || formatRoleName(user.role);

  return {
    email: user.email,
    firstName: user.firstName,
    setupUrl,
    roleName,
    roleDescription: user.customRole?.description,
  };
}

export async function deliverInvitationEmail(invite: InvitationEmailPayload) {
  await sendInviteEmail(invite, invite);
}

export async function sendInvitationEmail(tenantId: string, userId: string) {
  const invite = await generateInvitation(tenantId, userId);
  await deliverInvitationEmail(invite);
  return invite;
}
