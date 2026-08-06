export type PaddleCheckoutPayload = {
  clientToken?: string;
  priceId: string;
  items?: Array<{ priceId: string; quantity: number }>;
  customData: { tenantId: string };
  /** Paddle: customer id OR email — never both. */
  customer: { id: string } | { email: string };
  customerAuthToken?: string;
  environment?: "sandbox" | "production";
};

export type PaddleCheckoutCompleted = {
  transactionId?: string;
  providerSubscriptionId?: string;
};

type PaddleEvent = {
  name?: string;
  data?: {
    transaction_id?: string;
    id?: string;
    subscription_id?: string;
  };
};

type PaddleCheckoutApi = {
  Initialize: (opts: {
    token: string;
    eventCallback?: (event: PaddleEvent) => void;
  }) => void;
  Environment: { set: (env: "sandbox" | "production") => void };
  Checkout: {
    open: (opts: {
      items: Array<{ priceId: string; quantity: number }>;
      customer?: { id: string } | { email: string };
      customerAuthToken?: string;
      customData?: Record<string, string>;
    }) => void;
  };
};

declare global {
  interface Window {
    Paddle?: PaddleCheckoutApi;
  }
}

let paddleScriptPromise: Promise<void> | null = null;
let paddleInitialized = false;
let activeEventHandler: ((event: PaddleEvent) => void) | null = null;

function loadPaddleScript(): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Paddle checkout is browser-only"));
  }
  if (window.Paddle) return Promise.resolve();
  if (paddleScriptPromise) return paddleScriptPromise;

  paddleScriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-paddle-js="true"]',
    );
    if (existing) {
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () =>
        reject(new Error("Failed to load Paddle.js")),
      );
      return;
    }

    const script = document.createElement("script");
    script.src = "https://cdn.paddle.com/paddle/v2/paddle.js";
    script.async = true;
    script.dataset.paddleJs = "true";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Failed to load Paddle.js"));
    document.head.appendChild(script);
  });

  return paddleScriptPromise;
}

/** Opens Paddle Overlay checkout and resolves only after payment completes. */
export async function openPaddleCheckout(
  checkout: PaddleCheckoutPayload,
  onCompleted?: (result: PaddleCheckoutCompleted) => void | Promise<void>,
): Promise<void> {
  if (!checkout.clientToken) {
    throw new Error("Missing Paddle client token from checkout response");
  }

  const items =
    checkout.items?.length &&
    checkout.items.every((item) => item.priceId?.trim())
      ? checkout.items.map((item) => ({
          priceId: item.priceId.trim(),
          quantity: Math.max(1, Math.floor(item.quantity) || 1),
        }))
      : checkout.priceId
        ? [{ priceId: checkout.priceId.trim(), quantity: 1 }]
        : null;

  if (!items?.length) {
    throw new Error("Missing Paddle price id from checkout response");
  }

  await loadPaddleScript();
  if (!window.Paddle) {
    throw new Error("Paddle.js failed to initialize");
  }

  const environment = checkout.environment === "production" ? "production" : "sandbox";
  window.Paddle.Environment.set(environment);

  return new Promise<void>((resolve, reject) => {
    let settled = false;

    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      if (activeEventHandler === handleEvent) {
        activeEventHandler = null;
      }
      fn();
    };

    const handleEvent = (event: PaddleEvent) => {
      if (event?.name === "checkout.closed" && !settled) {
        settle(() =>
          reject(new Error("Checkout was closed before payment completed")),
        );
        return;
      }
      if (event?.name !== "checkout.completed") return;

      const data = event.data ?? {};
      const result: PaddleCheckoutCompleted = {
        transactionId: data.transaction_id ?? data.id,
        providerSubscriptionId: data.subscription_id,
      };

      void Promise.resolve(onCompleted?.(result))
        .then(() => settle(resolve))
        .catch((error) =>
          settle(() =>
            reject(error instanceof Error ? error : new Error(String(error))),
          ),
        );
    };

    activeEventHandler = handleEvent;

    if (!paddleInitialized) {
      window.Paddle!.Initialize({
        token: checkout.clientToken,
        eventCallback: (event) => {
          activeEventHandler?.(event);
        },
      });
      paddleInitialized = true;
    }

    const customer =
      "id" in checkout.customer && checkout.customer.id
        ? { id: checkout.customer.id }
        : "email" in checkout.customer && checkout.customer.email
          ? { email: checkout.customer.email }
          : undefined;

    window.Paddle!.Checkout.open({
      items,
      ...(customer ? { customer } : {}),
      ...(checkout.customerAuthToken
        ? { customerAuthToken: checkout.customerAuthToken }
        : {}),
      customData: { tenantId: checkout.customData.tenantId },
    });
  });
}
