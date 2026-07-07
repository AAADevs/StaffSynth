import { z } from "zod";

/**
 * Department create/update validation.
 * Mirrors `createDepartmentSchema` in backend/src/common/validation.ts.
 */
export const createDepartmentSchema = z.object({
  name: z.string().min(2, "Department name must be at least 2 characters"),
  isActive: z.boolean().optional(),
  /** Legacy UI field — accepted by forms, ignored by API if sent. */
  description: z.string().nullable().optional(),
});

export const updateDepartmentSchema = createDepartmentSchema.partial();

export type CreateDepartmentInput = z.infer<typeof createDepartmentSchema>;
export type UpdateDepartmentInput = z.infer<typeof updateDepartmentSchema>;

/** @deprecated Use `createDepartmentSchema`. */
export const insertDepartmentSchema = createDepartmentSchema;

/** @deprecated Use `CreateDepartmentInput`. */
export type InsertDepartment = CreateDepartmentInput;
