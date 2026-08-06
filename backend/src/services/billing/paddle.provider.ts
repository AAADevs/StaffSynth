import { Environment, EventName, Paddle } from "@paddle/paddle-node-sdk";
import { PaymentProvider, SubscriptionStatus } from "@prisma/client";
import {
  CreateCheckoutOptions,
  CheckoutResult,
  PaymentProviderService,
  UpdateSubscriptionPriceOptions,
  UpdateSubscriptionPriceResult,
  WebhookEventResult,
} from "./payment-provider.interface";

function headerValue(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | undefined {
  const value = headers[name] ?? headers[name.toLowerCase()];
  return Array.isArray(value) ? value[0] : value;
}

function mapPaddleStatus(status: string | undefined): SubscriptionStatus {
  switch (status) {
    case "active":
      return SubscriptionStatus.ACTIVE;
    case "trialing":
      return SubscriptionStatus.TRIALING;
    case "past_due":
      return SubscriptionStatus.PAST_DUE;
    case "canceled":
      return SubscriptionStatus.CANCELED;
    default:
      return SubscriptionStatus.PAST_DUE;
  }
}

export class PaddleProviderService extends PaymentProviderService {
  readonly name = PaymentProvider.PADDLE;
  private readonly paddle: Paddle;

  constructor() {
    super();
    const apiKey = process.env.PADDLE_API_KEY;
    if (!apiKey) {
      throw new Error("PADDLE_API_KEY is not configured");
    }
    const env =
      process.env.PADDLE_ENVIRONMENT === "production"
        ? Environment.production
        : Environment.sandbox;
    this.paddle = new Paddle(apiKey, { environment: env });
  }

  async createCheckout(options: CreateCheckoutOptions): Promise<CheckoutResult> {
    const clientToken = process.env.PADDLE_CLIENT_TOKEN;
    if (!clientToken) {
      throw new Error("PADDLE_CLIENT_TOKEN is not configured");
    }

    let customerAuthToken: string | undefined;
    if (options.providerCustomerId) {
      try {
        const token = await this.createCustomerAuthToken(
          options.providerCustomerId,
        );
        if (token) customerAuthToken = token;
      } catch {
        // Checkout still works without saved-method auth; user re-enters card
      }
    }

    return {
      clientToken,
      priceId: options.priceId,
      ...(options.items?.length ? { items: options.items } : {}),
      customData: { tenantId: options.tenantId },
      // Paddle rejects payloads that include both customer.id and email/details.
      customer: options.providerCustomerId
        ? { id: options.providerCustomerId }
        : { email: options.email },
      ...(customerAuthToken ? { customerAuthToken } : {}),
      environment:
        process.env.PADDLE_ENVIRONMENT === "production" ||
        process.env.PADDLE_ENV === "production"
          ? "production"
          : "sandbox",
      ...(options.successUrl ? { checkoutUrl: options.successUrl } : {}),
    };
  }

  async updateSubscriptionPrice(
    options: UpdateSubscriptionPriceOptions,
  ): Promise<UpdateSubscriptionPriceResult> {
    const items = (
      options.items?.length
        ? options.items
        : [{ priceId: options.priceId, quantity: 1 }]
    ).map((item) => ({
      priceId: item.priceId,
      quantity: item.quantity,
    }));

    // Paddle rejects combining scheduled_change with other fields in one update.
    if (options.clearScheduledChange !== false) {
      try {
        const current = await this.paddle.subscriptions.get(
          options.providerSubscriptionId,
        );
        if (current.scheduledChange) {
          await this.paddle.subscriptions.update(
            options.providerSubscriptionId,
            { scheduledChange: null },
          );
        }
      } catch (error) {
        console.warn(
          "[billing] Could not clear scheduled change before subscription update:",
          error instanceof Error ? error.message : error,
        );
      }
    }

    const updated = await this.paddle.subscriptions.update(
      options.providerSubscriptionId,
      {
        items,
        prorationBillingMode: options.prorationBillingMode ?? "full_immediately",
        onPaymentFailure: "prevent_change",
      },
    );

    const mappedItems = (updated.items ?? []).map((item) => ({
      priceId: item.price?.id,
      quantity: item.quantity,
    }));

    return {
      providerSubscriptionId: updated.id,
      providerCustomerId: updated.customerId,
      providerPriceId: updated.items?.[0]?.price?.id,
      items: mappedItems,
      status: mapPaddleStatus(updated.status),
      currentPeriodEnd: updated.currentBillingPeriod?.endsAt
        ? new Date(updated.currentBillingPeriod.endsAt)
        : undefined,
    };
  }

  async createCustomerAuthToken(
    providerCustomerId: string,
  ): Promise<string | null> {
    const token = await this.paddle.customers.generateAuthToken(
      providerCustomerId,
    );
    return token?.customerAuthToken ?? null;
  }

  async findActiveSubscriptionForCustomer(providerCustomerId: string) {
    const collection = this.paddle.subscriptions.list({
      customerId: [providerCustomerId],
      status: ["active", "trialing", "past_due"],
    } as any);

    const page = await collection.next();
    const sub = page?.[0] as
      | {
          id?: string;
          customerId?: string;
          status?: string;
          items?: Array<{
            quantity?: number | null;
            price?: { id?: string } | null;
          } | null>;
          currentBillingPeriod?: { endsAt?: string | null } | null;
        }
      | undefined;

    if (!sub?.id) return null;

    return {
      providerSubscriptionId: sub.id,
      providerCustomerId: sub.customerId ?? providerCustomerId,
      providerPriceId: sub.items?.[0]?.price?.id,
      items: (sub.items ?? [])
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
        .map((item) => ({
          priceId: item.price?.id,
          quantity: item.quantity ?? undefined,
        })),
      status: mapPaddleStatus(sub.status),
      currentPeriodEnd: sub.currentBillingPeriod?.endsAt
        ? new Date(sub.currentBillingPeriod.endsAt)
        : undefined,
    };
  }

  async findCustomerIdByEmail(email: string): Promise<string | null> {
    const trimmed = email?.trim();
    if (!trimmed) return null;
    try {
      const collection = this.paddle.customers.list({
        email: [trimmed],
      } as any);
      const page = await collection.next();
      const customer = page?.[0] as { id?: string } | undefined;
      return customer?.id ?? null;
    } catch {
      return null;
    }
  }

  async handleWebhook(
    rawBody: Buffer | string,
    headers: Record<string, string | string[] | undefined>,
  ): Promise<WebhookEventResult | null> {
    const secret = process.env.PADDLE_WEBHOOK_SECRET;
    if (!secret) {
      throw new Error("PADDLE_WEBHOOK_SECRET is not configured");
    }

    const signature = headerValue(headers, "paddle-signature");
    if (!signature) {
      throw new Error("Missing paddle-signature header");
    }

    const body = typeof rawBody === "string" ? rawBody : rawBody.toString("utf8");
    const event = await this.paddle.webhooks.unmarshal(body, secret, signature);

    const handled: EventName[] = [
      EventName.SubscriptionCreated,
      EventName.SubscriptionUpdated,
      EventName.SubscriptionCanceled,
      EventName.SubscriptionPastDue,
      EventName.SubscriptionActivated,
    ];

    if (!handled.includes(event.eventType)) {
      return null;
    }

    const sub = event.data as {
      id: string;
      status?: string;
      customerId?: string;
      customData?: { tenantId?: string } | null;
      items?: Array<{
        quantity?: number | null;
        price?: { id?: string } | null;
      } | null>;
      currentBillingPeriod?: { endsAt?: string | null } | null;
    };

    const tenantId = sub.customData?.tenantId;
    const providerPriceId = sub.items?.[0]?.price?.id;
    const items = (sub.items ?? [])
      .filter((item): item is NonNullable<typeof item> => Boolean(item))
      .map((item) => ({
        priceId: item.price?.id,
        quantity: item.quantity ?? undefined,
      }));

    return {
      providerEventId: event.eventId,
      eventType: event.eventType,
      tenantId,
      providerSubscriptionId: sub.id,
      providerCustomerId: sub.customerId,
      providerPriceId,
      items,
      status:
        event.eventType === EventName.SubscriptionCanceled
          ? SubscriptionStatus.CANCELED
          : mapPaddleStatus(sub.status),
      currentPeriodEnd: sub.currentBillingPeriod?.endsAt
        ? new Date(sub.currentBillingPeriod.endsAt)
        : undefined,
      rawPayload: event,
    };
  }

  async cancelSubscription(providerSubscriptionId: string): Promise<boolean> {
    await this.paddle.subscriptions.cancel(providerSubscriptionId, {
      effectiveFrom: "next_billing_period",
    });
    return true;
  }

  async getCustomerPaymentMethod(providerCustomerId: string) {
    try {
      const collection = this.paddle.paymentMethods.list(providerCustomerId);
      const methods = await collection.next();
      const method = methods?.[0] as
        | {
            type?: string;
            card?: {
              type?: string;
              last4?: string;
              expiryMonth?: number;
              expiry_month?: number;
              expiryYear?: number;
              expiry_year?: number;
              cardholderName?: string | null;
              cardholder_name?: string | null;
            };
          }
        | undefined;

      if (method?.card?.last4) {
        return {
          brand: method.card.type || method.type || "card",
          last4: method.card.last4,
          expMonth: method.card.expiryMonth ?? method.card.expiry_month,
          expYear: method.card.expiryYear ?? method.card.expiry_year,
          cardholderName:
            method.card.cardholderName ?? method.card.cardholder_name ?? null,
        };
      }
    } catch {
      // Fall through to transaction lookup
    }

    // Sandbox / some checkouts don't populate saved payment-methods list;
    // card details are still available on completed transactions.
    try {
      const txCollection = this.paddle.transactions.list({
        customerId: [providerCustomerId],
        status: ["completed", "billed", "paid"],
      } as any);
      const transactions = await txCollection.next();
      for (const txn of transactions ?? []) {
        const payments = (txn as { payments?: any[] }).payments ?? [];
        for (const payment of payments) {
          const card = payment?.methodDetails?.card;
          if (card?.last4) {
            return {
              brand: card.type || payment?.methodDetails?.type || "card",
              last4: String(card.last4),
              expMonth: card.expiryMonth ?? card.expiry_month,
              expYear: card.expiryYear ?? card.expiry_year,
              cardholderName:
                card.cardholderName ?? card.cardholder_name ?? null,
            };
          }
        }
      }
    } catch {
      return null;
    }

    return null;
  }

  async resolveCheckoutTransaction(transactionId: string) {
    // subscription_id is attached after Paddle finishes transaction processing —
    // retry briefly so confirm-checkout can persist the billed subscription id.
    const maxAttempts = 5;
    let last: Awaited<ReturnType<PaddleProviderService["readCheckoutTransaction"]>> | null =
      null;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      last = await this.readCheckoutTransaction(transactionId);
      if (last.providerSubscriptionId || attempt === maxAttempts - 1) {
        return last;
      }
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    }

    return last!;
  }

  private async readCheckoutTransaction(transactionId: string) {
    const txn = await this.paddle.transactions.get(transactionId);
    const raw = txn as {
      subscriptionId?: string | null;
      subscription_id?: string | null;
      customerId?: string | null;
      customer_id?: string | null;
      items?: Array<{ quantity?: number; price?: { id?: string } }>;
    };

    const subscriptionId =
      (typeof raw.subscriptionId === "string" && raw.subscriptionId) ||
      (typeof raw.subscription_id === "string" && raw.subscription_id) ||
      undefined;

    let currentPeriodEnd: Date | undefined;
    let status: SubscriptionStatus | undefined;
    let providerCustomerId =
      (typeof raw.customerId === "string" && raw.customerId) ||
      (typeof raw.customer_id === "string" && raw.customer_id) ||
      undefined;
    let providerPriceId: string | undefined;

    const txnItems = raw.items;
    providerPriceId = txnItems?.[0]?.price?.id;

    let lineItems = (txnItems ?? []).map((item) => ({
      priceId: item.price?.id,
      quantity: item.quantity,
    }));

    if (subscriptionId) {
      const sub = await this.paddle.subscriptions.get(subscriptionId);
      providerCustomerId = sub.customerId ?? providerCustomerId;
      providerPriceId = sub.items?.[0]?.price?.id ?? providerPriceId;
      currentPeriodEnd = sub.currentBillingPeriod?.endsAt
        ? new Date(sub.currentBillingPeriod.endsAt)
        : undefined;
      status = mapPaddleStatus(sub.status);
      if (sub.items?.length) {
        lineItems = sub.items.map((item) => ({
          priceId: item.price?.id,
          quantity: item.quantity,
        }));
      }
    }

    return {
      providerSubscriptionId: subscriptionId,
      providerCustomerId,
      providerPriceId,
      currentPeriodEnd,
      status: status ?? SubscriptionStatus.ACTIVE,
      items: lineItems,
    };
  }
}
