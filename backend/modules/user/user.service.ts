import { AuthOtpPurpose, Role } from "@prisma/client";
import { prisma } from "../../src/services/prisma.service";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import { invalidateRbacCache } from "../../src/rbac/rbac-cache";
import { generateInvitation as generateInvitationEmail } from "../../src/services/invitation-email.service";
import {
  enqueueInvitationDelivery,
  enqueueInvitationEmail,
} from "../../src/services/invitation-email.queue";
import { authOtpService } from "../../src/services/auth-otp.service";
import {
  PasswordResetTokenPayload,
  signAuthToken,
  signPasswordResetToken,
} from "../../src/common/auth-token";
import {
  generateSessionId,
  getSessionExpiresAt,
  hasActiveSuperAdminSession,
  isSuperAdminRole,
  SUPER_ADMIN_ALREADY_SIGNED_IN_MESSAGE,
} from "../../src/common/super-admin-session";
import { markUserLoggedIn } from "../../src/common/user-activity";
function httpError(message: string, statusCode = 400): Error & { statusCode: number } {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = statusCode;
  return err;
}

function normalizeOptionalEmployeeId(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string") {
    throw httpError("Invalid employee selection.");
  }

  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function isPrismaUniqueError(error: unknown, field: string) {
  const err = error as { code?: string; meta?: { target?: unknown } };
  const target = err.meta?.target;
  return (
    err.code === "P2002" &&
    (Array.isArray(target) ? target.includes(field) : target === field)
  );
}

const PENDING_INVITE_PASSWORD = "INVITED_USER_PENDING_SET_UP";

type InvitationTokenPayload = {
  userId: string;
  type?: string;
  v?: number;
};

async function isPendingInvitationPassword(passwordHash: string) {
  return bcrypt.compare(PENDING_INVITE_PASSWORD, passwordHash);
}
export class UserService {
  private async validateInvitationToken(token: string) {
    let decoded: InvitationTokenPayload;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET!) as InvitationTokenPayload;
    } catch {
      throw httpError("Invalid or expired invitation link.");
    }

    if (decoded.type !== "INVITATION") {
      throw httpError("Invalid or expired invitation link.");
    }

    const user = await prisma.user.findFirst({
      where: { id: decoded.userId, isActive: true },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        invitationTokenVersion: true,
        role: true,
        customRoleId: true,
      },
    });

    if (!user) {
      throw httpError("Invalid or expired invitation link.");
    }

    const tokenVersion = decoded.v ?? 0;
    if (tokenVersion !== user.invitationTokenVersion) {
      throw httpError("Invalid or expired invitation link.");
    }

    if (!user.role && !user.customRoleId) {
      throw httpError("This invitation is no longer valid because the assigned role was removed.");
    }

    return user;
  }

  private async assertEmployeeCanBeLinked(    tenantId: string,
    employeeId: string | null | undefined,
    currentUserId?: string,
  ) {
    if (!employeeId) return;

    const employee = await prisma.employee.findFirst({
      where: { id: employeeId, tenantId, deletedAt: null },
      select: { id: true },
    });

    if (!employee) {
      throw httpError("Selected employee was not found.");
    }

    const linkedUser = await prisma.user.findFirst({
      where: {
        employeeId,
        tenantId,
        ...(currentUserId ? { NOT: { id: currentUserId } } : {}),
      },
      select: { id: true, email: true },
    });

    if (linkedUser) {
      throw httpError(`Selected employee is already linked to ${linkedUser.email}.`, 409);
    }
  }

  async register(data: any) {
    const {
      email: rawEmail,
      password,
      firstName,
      lastName,
      companyName,
      invitationToken,
    } = data;
    const email = this.normalizeEmail(rawEmail);
    const hashedPassword = await bcrypt.hash(password, 10);

    // Construct the display name for the 'name' field
    const fullName = `${firstName} ${lastName}`.trim();

    // CASE 1: User is accepting an invitation
    if (invitationToken) {
      const invitedUser = await this.validateInvitationToken(invitationToken);

      const user = await prisma.user.update({
        where: { id: invitedUser.id },
        data: {
          password: hashedPassword,
          firstName: firstName,
          lastName: lastName,
          name: fullName,
          emailVerified: true,
          // Invalidate any prior sessions tied to the invite/pending account
          authTokenVersion: { increment: 1 },
          invitationTokenVersion: { increment: 1 },
        },
      });

      return { user, otpRequired: false as const };
    }

    const existingUser = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existingUser) {
      throw httpError(
        "An account with this email already exists. Please sign in instead.",
        409,
      );
    }

    // CASE 2: New Company Signup
    return await prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.create({
        data: {
          name: companyName,
          settings: {
            create: {
              companyName: companyName,
            },
          },
        },
      });

      const user = await tx.user.create({
        data: {
          email,
          password: hashedPassword,
          firstName,
          lastName,
          name: fullName,
          role: Role.SUPER_ADMIN,
          tenantId: tenant.id,
          emailVerified: false,
        },
      }).catch((error) => {
        if (isPrismaUniqueError(error, "email")) {
          throw httpError(
            "An account with this email already exists. Please sign in instead.",
            409,
          );
        }
        throw error;
      });

      return { user, tenant };
    }).then(async (result) => {
      const { subscriptionService } = await import(
        "../../modules/subscriptions/subscription.service"
      );
      try {
        await subscriptionService.createTrialForTenant(result.tenant.id);
      } catch {
        // Signup should succeed even if subscription seed fails
      }

      await authOtpService.issueOtp({
        userId: result.user.id,
        email: result.user.email,
        purpose: AuthOtpPurpose.SIGN_UP,
        firstName: result.user.firstName,
        emailKind: "sign_up",
      });

      return {
        otpRequired: true as const,
        email: result.user.email,
        message: "Verification code sent to your email.",
        company: { name: companyName },
      };
    });
  }

  async createInternalUser(tenantId: string, data: any) {
    const email = String(data.email ?? "").trim();
    const employeeId = normalizeOptionalEmployeeId(data.employeeId);
    const requestedRole = String(data.role ?? Role.USER).toUpperCase() as Role;

    const existingUser = await prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        tenantId: true,
        isActive: true,
      },
    });

    if (existingUser) {
      if (existingUser.tenantId !== tenantId) {
        throw httpError("This email is already used by another account.", 409);
      }

      await this.assertEmployeeCanBeLinked(tenantId, employeeId, existingUser.id);

      const updatedUser = await prisma.user
        .update({
          where: { id: existingUser.id },
          data: {
            firstName: data.firstName,
            lastName: data.lastName,
            role: requestedRole,
            customRoleId: null,
            isActive: true,
            deletedAt: null,
            ...(employeeId !== undefined ? { employeeId } : {}),
          },
        })
        .catch((error) => {
          if (isPrismaUniqueError(error, "employeeId")) {
            throw httpError("Selected employee is already linked to another user.", 409);
          }
          throw error;
        });

      enqueueInvitationEmail(tenantId, updatedUser.id);

      return {
        ...updatedUser,
        alreadyExisted: true,
        invitationSent: true,
      };
    }

    await this.assertEmployeeCanBeLinked(tenantId, employeeId);

    const password = PENDING_INVITE_PASSWORD;
    const hashedPassword = await bcrypt.hash(password, 10);

    const newUser = await prisma.user
      .create({
        data: {
          email,
          password: hashedPassword,
          firstName: data.firstName,
          lastName: data.lastName,
          // Can be MANAGER, USER, or ADMIN
          role: requestedRole,
          tenantId, // Uses the logged-in admin's tenantId
          ...(employeeId ? { employeeId } : {}),
        },
      })
      .catch((error) => {
        if (isPrismaUniqueError(error, "email")) {
          throw httpError("A user with this email already exists.", 409);
        }
        if (isPrismaUniqueError(error, "employeeId")) {
          throw httpError("Selected employee is already linked to another user.", 409);
        }
        throw error;
      });

    enqueueInvitationEmail(tenantId, newUser.id);
    return {
      ...newUser,
      alreadyExisted: false,
      invitationSent: true,
    };
  }

  private sanitizeUser(user: {
    id: string;
    email: string;
    tenantId: string;
    role: Role | null;
    firstName: string | null;
    lastName: string | null;
    name: string | null;
    authTokenVersion?: number;
    [key: string]: unknown;
  }) {
    const { password: _password, authTokenVersion: _v, ...safe } = user as typeof user & {
      password?: string;
    };
    return safe;
  }

  private normalizeEmail(email: string) {
    return String(email ?? "").trim().toLowerCase();
  }

  private async assertSuperAdminCanSignIn(user: {
    role: Role | null;
    activeSessionId: string | null;
    sessionExpiresAt: Date | null;
  }) {
    if (!hasActiveSuperAdminSession(user)) return;
    throw httpError(SUPER_ADMIN_ALREADY_SIGNED_IN_MESSAGE, 409);
  }

  async establishSuperAdminSession(userId: string) {
    return prisma.user.update({
      where: { id: userId },
      data: {
        activeSessionId: generateSessionId(),
        sessionExpiresAt: getSessionExpiresAt(),
      },
    });
  }

  async clearSuperAdminSession(userId: string) {
    return prisma.user.update({
      where: { id: userId },
      data: {
        activeSessionId: null,
        sessionExpiresAt: null,
      },
    });
  }

  async issueSessionForUser(user: {
    id: string;
    tenantId: string;
    email: string;
    role: Role | null;
    authTokenVersion: number;
    firstName: string | null;
    lastName: string | null;
    name: string | null;
    activeSessionId?: string | null;
    sessionExpiresAt?: Date | null;
    [key: string]: unknown;
  }) {
    const sessionUser = isSuperAdminRole(user.role)
      ? await this.establishSuperAdminSession(user.id)
      : user;

    const activeUser = await markUserLoggedIn(sessionUser.id);
    const token = signAuthToken(activeUser);
    return { user: this.sanitizeUser(activeUser), token };
  }

  /** Sign-in: validate password and issue session (no OTP). */
  async login(data: { email: string; password: string }) {
    const email = this.normalizeEmail(data.email);
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || user.isActive === false || user.deletedAt) {
      throw httpError("Invalid credentials", 401);
    }

    if (await isPendingInvitationPassword(user.password)) {
      throw httpError("Please accept your invitation and set a password first.", 403);
    }

    const isValid = await bcrypt.compare(data.password, user.password);
    if (!isValid) throw httpError("Invalid credentials", 401);

    if (!user.emailVerified) {
      await authOtpService.issueOtp({
        userId: user.id,
        email: user.email,
        purpose: AuthOtpPurpose.SIGN_UP,
        firstName: user.firstName,
        emailKind: "sign_up",
      });
      return {
        emailVerificationRequired: true as const,
        email: user.email,
        message: "Please verify your email. A new verification code has been sent.",
      };
    }

    await this.assertSuperAdminCanSignIn({
      role: user.role,
      activeSessionId: user.activeSessionId,
      sessionExpiresAt: user.sessionExpiresAt,
    });

    return this.issueSessionForUser(user);
  }

  /** Verify signup OTP and issue session. */
  async verifySignupOtp(data: { email: string; code: string }) {
    const email = this.normalizeEmail(data.email);
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || user.isActive === false || user.deletedAt) {
      throw httpError("Invalid credentials", 401);
    }

    await authOtpService.verifyOtp({
      userId: user.id,
      purpose: AuthOtpPurpose.SIGN_UP,
      code: data.code,
    });

    const verifiedUser = await prisma.user.update({
      where: { id: user.id },
      data: { emailVerified: true },
    });

    await this.assertSuperAdminCanSignIn({
      role: verifiedUser.role,
      activeSessionId: verifiedUser.activeSessionId,
      sessionExpiresAt: verifiedUser.sessionExpiresAt,
    });

    return this.issueSessionForUser(verifiedUser);
  }

  async requestPasswordReset(emailInput: string) {
    const email = this.normalizeEmail(emailInput);
    const message = authOtpService.genericResetMessage();

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || user.isActive === false || user.deletedAt) {
      return { message };
    }

    if (await isPendingInvitationPassword(user.password)) {
      return { message };
    }

    try {
      await authOtpService.issueOtp({
        userId: user.id,
        email: user.email,
        purpose: AuthOtpPurpose.PASSWORD_RESET,
        firstName: user.firstName,
        emailKind: "password_reset",
      });
    } catch (error: any) {
      if (error?.statusCode === 429) throw error;
      // Still return generic message for email delivery failures after logging
      console.error("Password reset OTP email failed:", error);
    }

    return { message };
  }

  async verifyPasswordResetOtp(data: { email: string; code: string }) {
    const email = this.normalizeEmail(data.email);
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || user.isActive === false || user.deletedAt) {
      throw httpError("Invalid or expired verification code.", 400);
    }

    await authOtpService.verifyOtp({
      userId: user.id,
      purpose: AuthOtpPurpose.PASSWORD_RESET,
      code: data.code,
    });

    const resetToken = signPasswordResetToken(user.id, user.authTokenVersion);
    return {
      resetToken,
      message: "Code verified. You can set a new password.",
    };
  }

  async resetPassword(data: { resetToken: string; password: string }) {
    let decoded: PasswordResetTokenPayload;
    try {
      decoded = jwt.verify(
        data.resetToken,
        process.env.JWT_SECRET || "secret",
      ) as PasswordResetTokenPayload;
    } catch {
      throw httpError("Reset session expired. Please request a new code.", 400);
    }

    if (decoded.type !== "PASSWORD_RESET") {
      throw httpError("Invalid reset token.", 400);
    }

    const user = await prisma.user.findFirst({
      where: { id: decoded.userId, isActive: true, deletedAt: null },
    });
    if (!user) {
      throw httpError("Invalid reset token.", 400);
    }

    if ((decoded.v ?? 0) !== user.authTokenVersion) {
      throw httpError("Reset session expired. Please request a new code.", 400);
    }

    const hashedPassword = await bcrypt.hash(data.password, 10);

    // Bump authTokenVersion to invalidate ALL existing sessions (including current device cookies)
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: {
        password: hashedPassword,
        authTokenVersion: { increment: 1 },
      },
    });

    const session = await this.issueSessionForUser(updated);
    return {
      ...session,
      message: "Password updated. You are signed in.",
    };
  }

  async resendAuthOtp(data: { email: string; purpose: "SIGN_IN" | "SIGN_UP" | "PASSWORD_RESET" }) {
    const email = this.normalizeEmail(data.email);
    const purpose =
      data.purpose === "PASSWORD_RESET"
        ? AuthOtpPurpose.PASSWORD_RESET
        : data.purpose === "SIGN_UP"
          ? AuthOtpPurpose.SIGN_UP
          : AuthOtpPurpose.SIGN_IN;

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || user.isActive === false || user.deletedAt) {
      if (purpose === AuthOtpPurpose.PASSWORD_RESET) {
        return { message: authOtpService.genericResetMessage() };
      }
      throw httpError("Unable to resend verification code.", 400);
    }

    await authOtpService.issueOtp({
      userId: user.id,
      email: user.email,
      purpose,
      firstName: user.firstName,
      emailKind:
        purpose === AuthOtpPurpose.PASSWORD_RESET
          ? "password_reset"
          : purpose === AuthOtpPurpose.SIGN_UP
            ? "sign_up"
            : "sign_in",
    });

    return {
      message:
        purpose === AuthOtpPurpose.PASSWORD_RESET
          ? authOtpService.genericResetMessage()
          : "Verification code sent to your email.",
    };
  }

  /** Logged-in password change — invalidates every other device session. */
  async changePassword(
    userId: string,
    data: { currentPassword: string; newPassword: string },
  ) {
    const user = await prisma.user.findFirst({
      where: { id: userId, isActive: true, deletedAt: null },
    });
    if (!user) {
      throw httpError("User not found", 404);
    }

    const matches = await bcrypt.compare(data.currentPassword, user.password);
    if (!matches) {
      throw httpError("Current password is incorrect", 400);
    }

    const sameAsOld = await bcrypt.compare(data.newPassword, user.password);
    if (sameAsOld) {
      throw httpError("New password must be different from the current password", 400);
    }

    const hashedPassword = await bcrypt.hash(data.newPassword, 10);
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: {
        password: hashedPassword,
        authTokenVersion: { increment: 1 },
      },
    });

    const session = await this.issueSessionForUser(updated);
    return {
      ...session,
      message: "Password changed successfully. Other devices were signed out.",
    };
  }

  // user.service.ts
  async getAllByTenant(tenantId: string) {
    const users = await prisma.user.findMany({
      where: { tenantId, isActive: true },
      select: {
        id: true,
        email: true,
        password: true,
        name: true,
        firstName: true,
        lastName: true,
        employeeId: true,
        employee: true,
        role: true,
        createdAt: true,
        customRole: {
          include: {
            permissions: true, // This gets the 44 permissions
          },
        },
        // Password is selected only to compute invitation status; it is stripped before returning.
      },
    });

    return Promise.all(
      users.map(async ({ password, ...user }) => {
        const isPendingInvite = await isPendingInvitationPassword(password);
        return {
          ...user,
          invitationStatus: user.role === Role.SUPER_ADMIN ? null : isPendingInvite ? "requested" : "accepted",
        };
      }),
    );
  }

  async getById(userId: string) {
    return await prisma.user.findUnique({
      where: { id: userId, isActive:true },
      select: {
        id: true,
        email: true,
        employeeId: true,
        employee: true,
        firstName: true,
        lastName: true,
        role: true, // System Role (SUPER_ADMIN / USER)
        customRole: {
          include: {
            permissions: true, // This gets the 44 permissions
          },
        },
        tenantId: true,
      },
    });
  }

  async generateInvitation(tenantId: string, userId: string) {
    return generateInvitationEmail(tenantId, userId);
  }

  async sendInvitationEmail(tenantId: string, userId: string) {
    const invite = await generateInvitationEmail(tenantId, userId);
    enqueueInvitationDelivery(invite);
    return invite;
  }

  queueInvitationEmail(tenantId: string, userId: string) {
    enqueueInvitationEmail(tenantId, userId);
  }

  async setupPassword(token: string, password: string) {
    const invitedUser = await this.validateInvitationToken(token);
    const hashedPassword = await bcrypt.hash(password, 10);

    return prisma.user.update({
      where: { id: invitedUser.id },
      data: {
        password: hashedPassword,
      },
    });
  }

  async verifyInvitation(token: string) {
    return this.validateInvitationToken(token);
  }
  // modules/user/user.service.ts

  async getUserRoles(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        customRole: {
          include: {
            permissions: true, // <--- THIS IS THE MISSING PIECE
          },
        },
      },
    });

    if (!user) throw new Error("User not found");

    const roles = [];

    if (user.role) {
      roles.push({
        id: user.role,
        name: user.role,
        isSystemRole: true,
      });
    }

    // Now 'permissions' will exist on customRole
    if (user.customRole) {
      roles.push({
        id: user.customRole.id,
        name: user.customRole.name,
        description: user.customRole.description,
        permissions: user.customRole.permissions, // <--- No more TS error here
        isSystemRole: false,
      });
    }

    return roles;
  }

  // Inside UserService class
  async update(tenantId: string, userId: string, data: any) {
    const user = await prisma.user.findFirst({
      where: { id: userId, tenantId, isActive: true },
      select: { id: true },
    });
    if (!user) {
      throw new Error("User not found or access denied");
    }

    if (data.customRoleId) {
      const role = await prisma.roleDefinition.findFirst({
        where: { id: data.customRoleId, tenantId },
        select: { id: true },
      });
      if (!role) {
        throw new Error("Role not found or access denied");
      }
    }

    const employeeId = normalizeOptionalEmployeeId(data.employeeId);
    if (employeeId !== undefined) {
      await this.assertEmployeeCanBeLinked(tenantId, employeeId, userId);
      data.employeeId = employeeId;
    }

    const shouldSendRoleInvitation =
      Object.prototype.hasOwnProperty.call(data, "role") ||
      Object.prototype.hasOwnProperty.call(data, "customRoleId");

    const updatedUser = await prisma.user
      .update({
        where: { id: userId },
        data: data,
        include: {
          customRole: {
            include: {
              permissions: true,
            },
          },
        },
      })
      .catch((error) => {
        if (isPrismaUniqueError(error, "email")) {
          throw httpError("A user with this email already exists.", 409);
        }
        if (isPrismaUniqueError(error, "employeeId")) {
          throw httpError("Selected employee is already linked to another user.", 409);
        }
        throw error;
      });

    if (shouldSendRoleInvitation) {
      this.queueInvitationEmail(tenantId, updatedUser.id);
      invalidateRbacCache(tenantId, userId);
      return { ...updatedUser, invitationSent: true };
    }

    return updatedUser;
  }

  async removeUserRole(tenantId: string, userId: string, requestingUserRole?: Role) {
    const user = await prisma.user.findFirst({
      where: { id: userId, tenantId, isActive: true },
      select: { id: true, role: true, customRoleId: true, password: true },
    });
    if (!user) {
      throw httpError("User not found or access denied", 404);
    }

    if (user.role === Role.SUPER_ADMIN) {
      throw httpError("Cannot remove role from a Super Admin account", 400);
    }

    if (
      user.role === Role.ADMIN &&
      requestingUserRole !== Role.SUPER_ADMIN
    ) {
      throw httpError("Forbidden: Only super admins can modify admin roles", 403);
    }

    if (requestingUserRole === Role.MANAGER && user.role === Role.ADMIN) {
      throw httpError("Forbidden: Manager cannot modify Admin users", 403);
    }

    const isPendingInvite = await isPendingInvitationPassword(user.password);
    const revokedPassword = isPendingInvite
      ? await bcrypt.hash(crypto.randomUUID(), 10)
      : undefined;

    return prisma.user.update({
      where: { id: userId },
      data: {
        customRole: { disconnect: true },
        role: null,
        invitationTokenVersion: { increment: 1 },
        ...(revokedPassword ? { password: revokedPassword } : {}),
      },
      include: {
        customRole: {
          include: {
            permissions: true,
          },
        },
        employee: true,
      },
    });
  }

  // modules/user/user.service.ts
async softDelete(tenantId: string, userId: string) {
  const user = await prisma.user.findFirst({
    where: { id: userId, tenantId, isActive: true },
    select: { id: true },
  });
  if (!user) {
    throw new Error("User not found or access denied");
  }

  return await prisma.user.update({
    where: { id: userId },
    data: { 
      isActive: false,
      deletedAt: new Date() 
    },
  });
}

}
