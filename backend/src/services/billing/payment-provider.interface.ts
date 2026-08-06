import { PaymentProvider, SubscriptionStatus } from "@prisma/client";

export interface CreateCheckoutOptions {
  tenantId: string;
  email: string;
  priceId: string;
  /** When set, Overlay opens with these items (base + optional seats). */
  items?: Array<{ priceId: string; quantity: number }>;
  successUrl?: string;
  cancelUrl?: string;
  /** Existing Paddle customer — enables saved payment methods at checkout */
  providerCustomerId?: string;
}

export interface CheckoutResult {
  /** Paddle.js client token for Overlay / inline checkout */
  clientToken?: string;
  /** Hosted checkout URL when using transaction links */
  checkoutUrl?: string;
  /** Price the frontend should open with (base plan) */
  priceId: string;
  /** Full line items for Overlay (base + seats). Falls back to priceId qty 1. */
  items?: Array<{ priceId: string; quantity: number }>;
  /** Passed through to Paddle customData for webhook correlation */
  customData: { tenantId: string };
  /** Paddle: pass customer id OR email details — never both. */
  customer: { id: string } | { email: string };
  /** Auth token so Paddle Overlay can show saved payment methods */
  customerAuthToken?: string;
  /** sandbox | production — so the client can init Paddle correctly */
  environment?: "sandbox" | "production";
}

export interface WebhookEventResult {
  providerEventId: string;
  eventType: string;
  tenantId?: string;
  providerSubscriptionId: string;
  providerCustomerId?: string;
  providerPriceId?: string;
  /** Line items for seat quantity sync */
  items?: Array<{ priceId?: string; quantity?: number }>;
  status: SubscriptionStatus;
  currentPeriodEnd?: Date;
  rawPayload?: unknown;
}

export interface SavedPaymentMethod {
  brand: string;
  last4: string;
  expMonth?: number;
  expYear?: number;
  cardholderName?: string | null;
}

export type ProrationBillingMode =
  | "prorated_immediately"
  | "prorated_next_billing_period"
  | "full_immediately"
  | "full_next_billing_period"
  | "do_not_bill";

export interface UpdateSubscriptionPriceOptions {
  providerSubscriptionId: string;
  priceId: string;
  /** Full replacement items (base + seats). Defaults to [{ priceId, quantity: 1 }]. */
  items?: Array<{ priceId: string; quantity: number }>;
  /** Default: full_immediately — charge Starter now when leaving trial */
  prorationBillingMode?: ProrationBillingMode;
  /** Remove a scheduled cancel/pause so the upgrade can proceed */
  clearScheduledChange?: boolean;
}

export interface UpdateSubscriptionPriceResult {
  providerSubscriptionId: string;
  providerCustomerId?: string;
  providerPriceId?: string;
  items?: Array<{ priceId?: string; quantity?: number }>;
  status: SubscriptionStatus;
  currentPeriodEnd?: Date;
}


export abstract class PaymentProviderService {
  abstract readonly name: PaymentProvider;

  abstract createCheckout(options: CreateCheckoutOptions): Promise<CheckoutResult>;

  abstract handleWebhook(
    rawBody: Buffer | string,
    headers: Record<string, string | string[] | undefined>,
  ): Promise<WebhookEventResult | null>;

  abstract cancelSubscription(providerSubscriptionId: string): Promise<boolean>;

  async getCustomerPaymentMethod?(
    providerCustomerId: string,
  ): Promise<SavedPaymentMethod | null>;

  async resolveCheckoutTransaction?(transactionId: string): Promise<{
    providerSubscriptionId?: string;
    providerCustomerId?: string;
    providerPriceId?: string;
    items?: Array<{ priceId?: string; quantity?: number }>;
    currentPeriodEnd?: Date;
    status?: SubscriptionStatus;
  } | null>;

  /** Switch price on an existing subscription (uses card already on file). */
  async updateSubscriptionPrice?(
    options: UpdateSubscriptionPriceOptions,
  ): Promise<UpdateSubscriptionPriceResult>;

  async createCustomerAuthToken?(
    providerCustomerId: string,
  ): Promise<string | null>;

  /**
   * Recover an active/trialing/past_due subscription for a customer when local
   * providerSubscriptionId was lost (e.g. confirm-checkout race).
   */
  async findActiveSubscriptionForCustomer?(providerCustomerId: string): Promise<{
    providerSubscriptionId: string;
    providerCustomerId?: string;
    providerPriceId?: string;
    items?: Array<{ priceId?: string; quantity?: number }>;
    status: SubscriptionStatus;
    currentPeriodEnd?: Date;
  } | null>;

  async findCustomerIdByEmail?(email: string): Promise<string | null>;
}
