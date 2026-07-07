import type { DayOfWeek, EntityId, IsoDateString, Uuid } from "./common";

/** Shift row from `GET /api/shifts`. */
export interface Shift {
  id: EntityId;
  name: string;
  startTime: string;
  endTime: string;
  description?: string | null;
  clockInLateMargin: number;
  clockOutEarlyMargin: number;
  daysOfWeek: DayOfWeek[];
  crossesMidnight: boolean;
  gracePeriod?: number;
  halfDayLimit?: number;
  tenantId?: Uuid;
  createdAt?: IsoDateString | Date;
  updatedAt?: IsoDateString | Date;
  /** Normalized alias used by some frontend views. */
  workingDays?: DayOfWeek[];
}
