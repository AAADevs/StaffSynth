import crypto from "crypto";
import { Role } from "@prisma/client";

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export const SUPER_ADMIN_ALREADY_SIGNED_IN_MESSAGE =
  "This account is already signed in on another device. Sign out there first, then try again.";

export function isSuperAdminRole(role: Role | string | null | undefined) {
  return String(role ?? "").toUpperCase() === Role.SUPER_ADMIN;
}

export function generateSessionId() {
  return crypto.randomUUID();
}

export function getSessionExpiresAt() {
  return new Date(Date.now() + SESSION_TTL_MS);
}

export function hasActiveSuperAdminSession(user: {
  role: Role | null;
  activeSessionId: string | null;
  sessionExpiresAt: Date | null;
}) {
  if (!isSuperAdminRole(user.role)) return false;
  if (!user.activeSessionId) return false;
  if (!user.sessionExpiresAt) return true;
  return user.sessionExpiresAt > new Date();
}
