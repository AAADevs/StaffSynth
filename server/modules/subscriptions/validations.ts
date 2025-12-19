import { z } from "zod";

export const createSubscriptionSchema = z.object({
  companyId: z.string().min(1, "Company ID is required"),
  planId: z.string().min(1, "Plan ID is required"),
  status: z.enum(['active', 'expired', 'cancelled', 'suspended']).optional(),
  startDate: z.date().or(z.string().transform((str) => new Date(str))),
  expiryDate: z.date().or(z.string().transform((str) => new Date(str))),
});

export const updateSubscriptionSchema = z.object({
  planId: z.string().optional(),
  status: z.enum(['active', 'expired', 'cancelled', 'suspended']).optional(),
  expiryDate: z.date().or(z.string().transform((str) => new Date(str))).optional(),
  cancelledAt: z.date().or(z.string().transform((str) => new Date(str))).optional(),
  cancelledReason: z.string().optional(),
});

export type CreateSubscriptionInput = z.infer<typeof createSubscriptionSchema>;
export type UpdateSubscriptionInput = z.infer<typeof updateSubscriptionSchema>;

