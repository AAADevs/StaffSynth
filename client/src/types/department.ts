import type { EntityId, IsoDateString, Uuid } from "./common";

/** Department row from `GET /api/departments`. */
export interface Department {
  id: EntityId;
  name: string;
  isActive: boolean;
  policyId?: Uuid | null;
  tenantId?: Uuid;
  createdAt?: IsoDateString | Date;
  updatedAt?: IsoDateString | Date;
  /** Legacy UI field — not persisted by current Prisma model. */
  description?: string | null;
}
