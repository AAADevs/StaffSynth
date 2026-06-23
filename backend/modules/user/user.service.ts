import { Role } from "@prisma/client";
import { prisma } from "../../src/services/prisma.service";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { sendInviteEmail } from "../../src/services/email.service";

export class UserService {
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
      try {
        const decoded = jwt.verify(
          invitationToken,
          process.env.JWT_SECRET!,
        ) as { userId: string };

        const user = await prisma.user.update({
          where: { id: decoded.userId },
          data: {
            password: hashedPassword,
            firstName: firstName,
            lastName: lastName,
            name: fullName,
          },
        });

        return { user };
      } catch (err) {
        throw new Error("Invalid or expired invitation token.");
      }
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
    const password = "INVITED_USER_PENDING_SET_UP";
    const hashedPassword = await bcrypt.hash(password, 10);

    const newUser = await prisma.user.create({
      data: {
        email: data.email,
        password: hashedPassword,
        firstName: data.firstName,
        lastName: data.lastName,
        // Can be MANAGER, USER, or ADMIN
        role: String(data.role ?? Role.USER).toUpperCase() as Role,
        tenantId, // Uses the logged-in admin's tenantId
        ...(data.employeeId && { employeeId: data.employeeId }),
      },
    });

    const invite = await this.generateInvitation(tenantId, newUser.id);

    await sendInviteEmail(newUser, invite);
    return newUser;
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
    return await prisma.user.findMany({
      where: { tenantId, isActive: true },
      select: {
        id: true,
        email: true,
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
        // password is NOT included here
      },
    });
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
    // 1. Find user and verify tenant ownership
    const user = await prisma.user.findFirst({
      where: { id: userId, tenantId },
    });

    if (!user) {
      throw new Error("User not found or access denied");
    }

    // 2. Generate a secure token (expires in 48 hours)
    const inviteToken = jwt.sign(
      { userId: user.id, type: "INVITATION" },
      process.env.JWT_SECRET || "your_secret_key",
      { expiresIn: "48h" },
    );

    // 3. Construct the setup URL
    // Ensure FRONTEND_URL is in your .env (e.g., http://localhost:5173)
    const setupUrl = `${process.env.FRONTEND_URL}/accept-invitation?token=${inviteToken}`;

    return {
      email: user.email,
      firstName: user.firstName,
      setupUrl,
    };
  }

  async setupPassword(token: string, password: string) {
    // 1. Verify the JWT token
    const decoded = jwt.verify(token, process.env.JWT_SECRET!) as {
      userId: string;
    };

    // 2. Hash the new password
    const hashedPassword = await bcrypt.hash(password, 10);

    // 3. Update the user
    return prisma.user.update({
      where: { id: decoded.userId },
      data: {
        password: hashedPassword,
      },
    });
  }

  async verifyInvitation(token: string) {
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET!) as {
        userId: string;
      };
      const user = await prisma.user.findUnique({
        where: { id: decoded.userId },
        select: { firstName: true, lastName: true, email: true, id: true },
      });
      if (!user) throw new Error("User not found");
      return user;
    } catch (err) {
      throw new Error("Invalid or expired invitation link.");
    }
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

    // Add the base system role
    roles.push({
      id: user.role,
      name: user.role,
      isSystemRole: true,
    });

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

    return await prisma.user.update({
      where: { id: userId },
      data: data,
      include: {
        customRole: {
          include: {
            permissions: true,
          },
        },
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
