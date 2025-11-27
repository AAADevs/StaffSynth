import { z } from "zod";

export const createInvitationSchema = z.object({
  companyId: z.string().min(1, "Company ID is required"),
  email: z.string().email("Invalid email address"),
  roleId: z.number().int().positive().optional(),
  expiresInDays: z.number().int().min(1).max(30).default(7), // Default 7 days
});

export const acceptInvitationSchema = z.object({
  token: z.string().min(1, "Token is required"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  firstName: z.string().min(1, "First name is required"),
  lastName: z.string().min(1, "Last name is required"),
});

export type CreateInvitationInput = z.infer<typeof createInvitationSchema>;
export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;

