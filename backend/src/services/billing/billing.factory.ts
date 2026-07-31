import { PaymentProvider } from "@prisma/client";
import { PaymentProviderService } from "./payment-provider.interface";
import { PaddleProviderService } from "./paddle.provider";

export class BillingFactory {
  static getProvider(
    providerName: string | PaymentProvider | undefined = process.env
      .ACTIVE_PAYMENT_PROVIDER,
  ): PaymentProviderService {
    const name = (providerName ?? PaymentProvider.PADDLE).toString().toUpperCase();

    switch (name) {
      case PaymentProvider.PADDLE:
      case "PADDLE":
        return new PaddleProviderService();
      // case PaymentProvider.STRIPE:
      //   return new StripeProviderService();
      default:
        throw new Error(`Unsupported payment provider: ${name}`);
    }
  }
}
