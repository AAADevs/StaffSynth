import { Response } from "express";
import jwt from "jsonwebtoken";

export type AuthTokenUser = {
  id: string;
  tenantId: string;
  email: string;
  role: string | null;
  authTokenVersion?: number;
  activeSessionId?: string | null;
};

export function signAuthToken(user: AuthTokenUser) {
  const payload: Record<string, unknown> = {
    id: user.id,
    tenantId: user.tenantId,
    email: user.email,
    role: user.role,
    v: user.authTokenVersion ?? 0,
  };

  if (user.role === "SUPER_ADMIN" && user.activeSessionId) {
    payload.sid = user.activeSessionId;
  }

  return jwt.sign(
    payload,
    process.env.JWT_SECRET || "secret",
    { expiresIn: "30d" },
  );
}

export function setAuthCookie(res: Response, token: string) {
  res.cookie("auth_token", token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 30 * 24 * 60 * 60 * 1000,
    path: "/",
  });
}

export function clearAuthCookie(res: Response) {
  res.clearCookie("auth_token", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  });
}

export function signPasswordResetToken(userId: string, authTokenVersion: number) {
  return jwt.sign(
    {
      userId,
      type: "PASSWORD_RESET",
      v: authTokenVersion,
    },
    process.env.JWT_SECRET || "secret",
    { expiresIn: "15m" },
  );
}

export type PasswordResetTokenPayload = {
  userId: string;
  type?: string;
  v?: number;
};
