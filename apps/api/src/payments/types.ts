import type {
  CardBrand,
  CardCollectorDto,
  PaymentMethodType,
  PaymentNextActionDto,
  PayoutAccountStatus,
} from "@festita/shared";

/**
 * The contract every payment provider (sandbox, Stripe, Mercado Pago, Pagar.me, ...) implements.
 *
 * The payments core only ever talks to providers through this interface and only advances
 * payment state through normalized webhooks (`parseWebhook`). Swapping providers means writing a
 * new implementation and selecting it in `registry.ts`; nothing in ticketing or promotions changes.
 */
export interface PaymentProvider {
  /** Stable id stored on every payment row (e.g. "sandbox", "stripe"). */
  readonly id: string;
  readonly isSandbox: boolean;
  readonly capabilities: ProviderCapabilities;

  /** Tells clients which card form to render (provider-hosted fields, SDK or hosted page). */
  cardCollector(ctx: { publicApiUrl: string }): CardCollectorDto;

  /** Processing fee the provider will keep, used for payout estimates and sales reports. */
  estimateProcessingFeeCents(input: { method: PaymentMethodType; amountCents: number; installments: number }): number;
  /** Buyer-paid installment interest (organizer still receives the base amount upfront). */
  installmentInterestCents(input: { amountCents: number; installments: number }): number;

  // --- Organizer payout accounts (marketplace sub-accounts / connected accounts) ---
  createPayoutAccount(input: CreatePayoutAccountInput): Promise<ProviderPayoutAccount>;
  createOnboardingLink(input: { externalAccountId: string; returnUrl: string }): Promise<{ url: string }>;
  getPayoutAccount(externalAccountId: string): Promise<ProviderPayoutAccount>;

  // --- Buyers ---
  ensureCustomer(input: { userId: string; email: string; name: string }): Promise<{ externalCustomerId: string }>;
  /** Attaches a single-use card token to the customer so it can be reused. */
  saveCard(input: { externalCustomerId: string; cardToken: string }): Promise<ProviderCard>;
  /** Reads display info (brand, last4) for a single-use token without saving it. */
  describeCardToken(cardToken: string): Promise<ProviderCard>;
  detachCard(input: { externalPaymentMethodId: string }): Promise<void>;

  // --- Payments ---
  createPayment(input: CreateProviderPaymentInput): Promise<ProviderPaymentResult>;
  cancelPayment(externalPaymentId: string): Promise<void>;
  refundPayment(input: RefundProviderPaymentInput): Promise<ProviderRefundResult>;

  // --- Webhooks ---
  /** Verifies authenticity and translates the provider payload into normalized events. */
  parseWebhook(input: { headers: Headers; rawBody: string }): Promise<NormalizedWebhookEvent[]>;
}

export interface ProviderCapabilities {
  methods: PaymentMethodType[];
  currencies: string[];
  maxInstallments: number;
  savedCards: boolean;
  /** Can route the platform fee to Festita and the rest to the organizer in one charge. */
  marketplaceSplit: boolean;
}

export interface CreatePayoutAccountInput {
  userId: string;
  email: string;
  displayName: string;
  country: string;
}

export interface ProviderPayoutAccount {
  externalAccountId: string;
  status: PayoutAccountStatus;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  displayName: string | null;
}

export interface ProviderCard {
  externalPaymentMethodId: string;
  brand: CardBrand;
  last4: string;
  expMonth: number;
  expYear: number;
  holderName: string | null;
}

export type ProviderPaymentSource =
  | { method: "card"; cardToken: string }
  | { method: "card"; externalPaymentMethodId: string; externalCustomerId: string }
  | { method: "pix" }
  | { method: "boleto" };

export interface CreateProviderPaymentInput {
  /** Festita payment id; providers must use it as their idempotency key. */
  paymentId: string;
  amountCents: number;
  currency: string;
  installments: number;
  source: ProviderPaymentSource;
  description: string;
  payer: { userId: string; email: string; name: string; externalCustomerId: string | null };
  /** Marketplace split. Null when Festita itself is the payee (e.g. promotions). */
  split: { externalPayoutAccountId: string; platformFeeCents: number } | null;
  returnUrl: string | null;
  /** Pix / hosted steps must complete before this moment. */
  expiresAt: Date | null;
}

export interface ProviderPaymentResult {
  externalPaymentId: string;
  status: "processing" | "requires_action" | "succeeded" | "failed";
  nextAction: PaymentNextActionDto | null;
  failureCode: string | null;
  failureMessage: string | null;
  card: { brand: CardBrand; last4: string } | null;
}

export interface RefundProviderPaymentInput {
  refundId: string;
  externalPaymentId: string;
  amountCents: number;
  /** How much of the platform fee goes back (reverse application fee). */
  platformFeeRefundCents: number;
}

export interface ProviderRefundResult {
  externalRefundId: string;
  status: "pending" | "succeeded" | "failed";
  failureMessage: string | null;
}

export type NormalizedWebhookEvent =
  | {
      externalEventId: string;
      type: "payment.succeeded" | "payment.failed" | "payment.requires_action" | "payment.cancelled";
      externalPaymentId: string;
      failureCode?: string | null;
      failureMessage?: string | null;
      nextAction?: PaymentNextActionDto | null;
    }
  | {
      externalEventId: string;
      type: "refund.succeeded" | "refund.failed";
      externalRefundId: string;
      failureMessage?: string | null;
    }
  | {
      externalEventId: string;
      type: "account.updated";
      account: ProviderPayoutAccount;
    };

export class PaymentProviderError extends Error {
  constructor(
    message: string,
    public readonly code: string = "provider_error",
  ) {
    super(message);
    this.name = "PaymentProviderError";
  }
}
