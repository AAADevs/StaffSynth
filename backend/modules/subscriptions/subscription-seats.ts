/** Seat / extra-user billing rules (pure business logic). */

export const MAX_EXTRA_USERS = 990;

export type SeatChangeKind = "noop" | "upgrade" | "downgrade";

export type SeatProrationMode =
  | "prorated_immediately"
  | "prorated_next_billing_period";

export function normalizeExtraUsers(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(Math.floor(n), MAX_EXTRA_USERS));
}

export function effectiveUserLimit(
  includedUsers: number,
  extraUsers: number,
): number {
  if (includedUsers < 0) return -1;
  const included = Math.max(0, Math.floor(includedUsers));
  return included + normalizeExtraUsers(extraUsers);
}

/** Upgrade charges now; downgrade bills next period (entitlement stays until then). */
export function resolveSeatChange(
  currentExtraUsers: number,
  requestedExtraUsers: unknown,
): {
  kind: SeatChangeKind;
  extraUsers: number;
  prorationBillingMode: SeatProrationMode;
} {
  const current = normalizeExtraUsers(currentExtraUsers);
  const next = normalizeExtraUsers(requestedExtraUsers);
  if (next === current) {
    return {
      kind: "noop",
      extraUsers: current,
      prorationBillingMode: "prorated_immediately",
    };
  }
  if (next > current) {
    return {
      kind: "upgrade",
      extraUsers: next,
      prorationBillingMode: "prorated_immediately",
    };
  }
  return {
    kind: "downgrade",
    extraUsers: next,
    prorationBillingMode: "prorated_next_billing_period",
  };
}

export type CheckoutPriceItem = { priceId: string; quantity: number };

/** Base plan (qty 1) + optional seat addon line. */
export function buildCheckoutItems(
  basePriceId: string,
  seatPriceId: string | null | undefined,
  extraUsers: number,
): CheckoutPriceItem[] {
  const base = basePriceId.trim();
  const items: CheckoutPriceItem[] = [{ priceId: base, quantity: 1 }];
  const extras = normalizeExtraUsers(extraUsers);
  const seat = seatPriceId?.trim();
  if (extras > 0) {
    if (!seat) {
      throw new Error(
        "Extra users require a Paddle seat price configured for this plan",
      );
    }
    items.push({ priceId: seat, quantity: extras });
  }
  return items;
}

export function seatQuantityFromItems(
  items: Array<{ priceId?: string | null; quantity?: number | null }> | null | undefined,
  seatPriceIds: Array<string | null | undefined>,
): number | null {
  if (!items?.length) return null;
  const seats = new Set(
    seatPriceIds.map((id) => id?.trim()).filter((id): id is string => Boolean(id)),
  );
  if (seats.size === 0) return 0;
  let total = 0;
  let found = false;
  for (const item of items) {
    const priceId = item.priceId?.trim();
    if (!priceId || !seats.has(priceId)) continue;
    found = true;
    total += Math.max(0, Math.floor(Number(item.quantity) || 0));
  }
  return found ? total : 0;
}

export function billingPeriodAdvanced(
  previousEnd: Date | null | undefined,
  nextEnd: Date | null | undefined,
): boolean {
  if (!previousEnd || !nextEnd) return false;
  return nextEnd.getTime() > previousEnd.getTime();
}
