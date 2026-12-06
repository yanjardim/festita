import type {
  CampaignBillingModel,
  CampaignPaymentStatus,
  CampaignStatus,
  CampaignTier,
} from "@festita/shared";
import { newId } from "../lib/auth.js";

export interface CheckoutSessionRequest {
  campaignId: string;
  eventId: string;
  ownerId: string;
  tier: CampaignTier;
  billingModel: CampaignBillingModel;
  amountCents: number;
  currency: string;
  activateImmediately: boolean;
}

export interface CheckoutSessionResult {
  provider: string;
  externalCheckoutId: string;
  externalPaymentRef: string | null;
  checkoutUrl: string | null;
  paymentStatus: CampaignPaymentStatus;
  resultingCampaignStatus: CampaignStatus;
  paidAt: Date | null;
}

/**
 * Payment provider boundary for self-serve promotion campaigns.
 *
 * Today Festita runs `SelfServeDemoBillingAdapter` so hosts can activate and
 * preview campaigns end-to-end without a credit card. When integrating Stripe,
 * Mercado Pago, or Pix later, implement this interface and swap it in
 * `createApp` — campaign lifecycle, ledger entries, and serving logic remain
 * completely untouched.
 */
export interface PaymentGatewayAdapter {
  readonly providerName: string;
  createCheckout(req: CheckoutSessionRequest): Promise<CheckoutSessionResult>;
}

export class SelfServeDemoBillingAdapter implements PaymentGatewayAdapter {
  readonly providerName = "self_serve_demo";

  async createCheckout(req: CheckoutSessionRequest): Promise<CheckoutSessionResult> {
    const checkoutId = newId("chk_demo");
    if (!req.activateImmediately) {
      return {
        provider: this.providerName,
        externalCheckoutId: checkoutId,
        externalPaymentRef: null,
        checkoutUrl: null,
        paymentStatus: "unpaid",
        resultingCampaignStatus: "draft",
        paidAt: null,
      };
    }

    return {
      provider: this.providerName,
      externalCheckoutId: checkoutId,
      externalPaymentRef: newId("pay_demo"),
      checkoutUrl: null,
      paymentStatus: "demo_credited",
      resultingCampaignStatus: "active",
      paidAt: new Date(),
    };
  }
}
