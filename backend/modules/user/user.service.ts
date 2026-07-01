import { Role } from "@prisma/client";
import { prisma } from "../../src/services/prisma.service";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import { sendInviteEmail } from "../../src/services/email.service";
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
    throw httpError("FRONTEND_URL or VITE_FRONTEND_URL must be configured before sending invitations.", 500);
  }
  return frontendUrl.replace(/\/+$/, "");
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
      email,
      password,
      firstName,
      lastName,
      companyName,
      invitationToken,
    } = data;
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
        },
      });

      return { user };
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
        },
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
      return result;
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

      await this.sendInvitationEmail(tenantId, updatedUser.id);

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

    await this.sendInvitationEmail(tenantId, newUser.id);
    return {
      ...newUser,
      alreadyExisted: false,
      invitationSent: true,
    };
  }

  async login(data: any) {
    const user = await prisma.user.findUnique({ where: { email: data.email } });
    if (!user || user.isActive === false) throw new Error("Invalid credentials");

    const isValid = await bcrypt.compare(data.password, user.password);
    if (!isValid) throw new Error("Invalid credentials");

    const token = jwt.sign(
      {
        id: user.id,
        tenantId: user.tenantId,
        email: user.email,
        role: user.role,
      },
      process.env.JWT_SECRET || "secret",
      { expiresIn: "30d" },
    );

    return { user, token };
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
  async sendInvitationEmail(tenantId: string, userId: string) {
    const invite = await this.generateInvitation(tenantId, userId);
    await sendInviteEmail(invite, invite);
    return invite;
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
      await this.sendInvitationEmail(tenantId, updatedUser.id);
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
