import type { Uuid } from "./common";

/**
 * Authenticated user from `GET /api/auth/user`.
 * Shape follows `mapUser` in backend compat mapper.
 */
export interface AuthUser {
  id: Uuid;
  email: string;
  firstName: string;
  lastName: string;
  name: string;
  role: string;
  companyId: Uuid;
  tenantId: Uuid;
  employeeId: Uuid | null;
  isActive: boolean;
  customRoleId?: Uuid | null;
  companyName?: string;
  profileImageUrl?: string | null;
}

/** @deprecated Use `AuthUser`. Kept for gradual migration off `@shared/schema`. */
export type User = AuthUser;
