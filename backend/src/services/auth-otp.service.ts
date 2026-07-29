import { AuthOtpPurpose } from "@prisma/client";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { prisma } from "./prisma.service";
import { sendOtpEmail } from "./otp-email.service";

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const GENERIC_RESET_MESSAGE =
  "If an account exists for that email, a verification code has been sent.";

function httpError(message: string, statusCode = 400): Error & { statusCode: number } {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = statusCode;
  return err;
}

function normalizeEmail(email: string) {
  return String(email ?? "").trim().toLowerCase();
}

function generateOtpCode() {
  return String(crypto.randomInt(100000, 1000000));
}

async function hashOtp(code: string) {
  return bcrypt.hash(code, 10);
}

export class AuthOtpService {
  async issueOtp(params: {
    userId: string;
    email: string;
    purpose: AuthOtpPurpose;
    firstName?: string | null;
    emailKind: "sign_in" | "sign_up" | "password_reset";
  }) {
    const email = normalizeEmail(params.email);

    const recent = await prisma.authOtp.findFirst({
      where: {
        userId: params.userId,
        purpose: params.purpose,
        consumedAt: null,
      },
      orderBy: { createdAt: "desc" },
    });

    if (
      recent &&
      Date.now() - recent.createdAt.getTime() < OTP_RESEND_COOLDOWN_MS
    ) {
      throw httpError("Please wait a minute before requesting another code.", 429);
    }

    await prisma.authOtp.updateMany({
      where: {
        userId: params.userId,
        purpose: params.purpose,
        consumedAt: null,
      },
      data: { consumedAt: new Date() },
    });

    const code = generateOtpCode();
    const codeHash = await hashOtp(code);
    const expiresAt = new Date(Date.now() + OTP_TTL_MS);

    await prisma.authOtp.create({
      data: {
        userId: params.userId,
        email,
        purpose: params.purpose,
        codeHash,
        expiresAt,
      },
    });

    await sendOtpEmail({
      to: email,
      firstName: params.firstName,
      code,
      kind: params.emailKind,
    });

    return { expiresAt };
  }

  async verifyOtp(params: {
    userId: string;
    purpose: AuthOtpPurpose;
    code: string;
  }) {
    const code = String(params.code ?? "").trim();
    if (!/^\d{6}$/.test(code)) {
      throw httpError("Invalid verification code.", 400);
    }

    const record = await prisma.authOtp.findFirst({
      where: {
        userId: params.userId,
        purpose: params.purpose,
        consumedAt: null,
      },
      orderBy: { createdAt: "desc" },
    });

    if (!record) {
      throw httpError("Invalid or expired verification code.", 400);
    }

    if (record.expiresAt.getTime() < Date.now()) {
      await prisma.authOtp.update({
        where: { id: record.id },
        data: { consumedAt: new Date() },
      });
      throw httpError("Verification code has expired. Please request a new one.", 400);
    }

    if (record.attempts >= OTP_MAX_ATTEMPTS) {
      await prisma.authOtp.update({
        where: { id: record.id },
        data: { consumedAt: new Date() },
      });
      throw httpError("Too many invalid attempts. Please request a new code.", 400);
    }

    const matches = await bcrypt.compare(code, record.codeHash);
    if (!matches) {
      await prisma.authOtp.update({
        where: { id: record.id },
        data: { attempts: { increment: 1 } },
      });
      throw httpError("Invalid verification code.", 400);
    }

    await prisma.authOtp.update({
      where: { id: record.id },
      data: { consumedAt: new Date() },
    });

    return record;
  }

  genericResetMessage() {
    return GENERIC_RESET_MESSAGE;
  }
}

export const authOtpService = new AuthOtpService();
