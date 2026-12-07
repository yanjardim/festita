import { z } from "zod";

// --- Constants -------------------------------------------------------------

/** Festita's platform fee in basis points (500 = 5%). The API may override it via config. */
export const DEFAULT_PLATFORM_FEE_BPS = 500;
export const TICKET_CURRENCIES = ["BRL"] as const;
export type TicketCurrency = (typeof TICKET_CURRENCIES)[number];
export const TICKET_MIN_PRICE_CENTS = 500;
export const TICKET_MAX_PRICE_CENTS = 500_000;
export const TICKET_HOLD_MINUTES = 15;
export const WAITLIST_OFFER_HOURS = 24;
export const MAX_CARD_INSTALLMENTS = 12;

export const TICKETING_MODES = ["free", "paid"] as const;
export type TicketingMode = (typeof TICKETING_MODES)[number];

export const REFUND_POLICIES = ["none", "until_7d", "until_48h"] as const;
export type RefundPolicy = (typeof REFUND_POLICIES)[number];

/** How long before the event start a refund policy allows cancellation, in hours (null = never). */
export const REFUND_POLICY_WINDOW_HOURS: Record<RefundPolicy, number | null> = {
  none: null,
  until_7d: 7 * 24,
  until_48h: 48,
};

/**
 * Every method the payments core understands. Which ones are offered at checkout is decided by
 * the active provider's capabilities intersected with `ENABLED_PAYMENT_METHODS`.
 */
export const PAYMENT_METHODS = ["card", "pix", "boleto"] as const;
export type PaymentMethodType = (typeof PAYMENT_METHODS)[number];
export const ENABLED_PAYMENT_METHODS: readonly PaymentMethodType[] = ["card", "pix"];

export const PAYMENT_STATUSES = [
  "processing",
  "requires_action",
  "succeeded",
  "failed",
  "cancelled",
  "refunded",
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_PURPOSES = ["ticket_order", "promotion"] as const;
export type PaymentPurpose = (typeof PAYMENT_PURPOSES)[number];

export const TICKET_ORDER_STATUSES = [
  "pending",
  "paid",
  "expired",
  "cancelled",
  "refund_pending",
  "refunded",
] as const;
export type TicketOrderStatus = (typeof TICKET_ORDER_STATUSES)[number];

export const PAYOUT_ACCOUNT_STATUSES = ["onboarding", "pending_review", "active", "restricted"] as const;
export type PayoutAccountStatus = (typeof PAYOUT_ACCOUNT_STATUSES)[number];

export const CARD_BRANDS = ["visa", "mastercard", "amex", "elo", "hipercard", "unknown"] as const;
export type CardBrand = (typeof CARD_BRANDS)[number];

// --- Input schemas -----------------------------------------------------------

export const updateTicketingSchema = z
  .object({
    mode: z.enum(TICKETING_MODES),
    priceCents: z
      .number()
      .int()
      .min(TICKET_MIN_PRICE_CENTS, "Ticket price must be at least R$5.")
      .max(TICKET_MAX_PRICE_CENTS, "Ticket price must be at most R$5,000.")
      .optional(),
    currency: z.enum(TICKET_CURRENCIES).default("BRL"),
    refundPolicy: z.enum(REFUND_POLICIES).optional(),
    /** Required when switching a paid event with sold tickets back to free. */
    confirmRefundAll: z.boolean().default(false),
  })
  .refine((v) => v.mode === "free" || v.priceCents !== undefined, {
    message: "Set a ticket price.",
    path: ["priceCents"],
  });
/** Optional ticketing on event creation: the event starts out paid. */
export const createEventTicketingSchema = z.object({
  priceCents: z
    .number()
    .int()
    .min(TICKET_MIN_PRICE_CENTS, "Ticket price must be at least R$5.")
    .max(TICKET_MAX_PRICE_CENTS, "Ticket price must be at most R$5,000."),
  currency: z.enum(TICKET_CURRENCIES).default("BRL"),
  refundPolicy: z.enum(REFUND_POLICIES).default("until_48h"),
});
export type CreateEventTicketingInput = z.infer<typeof createEventTicketingSchema>;

export type UpdateTicketingInput = z.infer<typeof updateTicketingSchema>;
export type UpdateTicketingRequest = z.input<typeof updateTicketingSchema>;

export const startCheckoutSchema = z.object({
  ticketTypeId: z.string().min(1).optional(),
});
export type StartCheckoutInput = z.infer<typeof startCheckoutSchema>;

export const payTicketOrderSchema = z.discriminatedUnion("method", [
  z.object({
    method: z.literal("card"),
    /** Single-use token from the provider's card collector. */
    cardToken: z.string().min(4).max(4000).optional(),
    savedPaymentMethodId: z.string().min(1).optional(),
    saveCard: z.boolean().default(false),
    installments: z.number().int().min(1).max(MAX_CARD_INSTALLMENTS).default(1),
    /** Where the provider should send the buyer back after a 3-D Secure / hosted step. */
    returnUrl: z.string().url().max(600).optional(),
  }),
  z.object({
    method: z.literal("pix"),
  }),
]);
export type PayTicketOrderInput = z.infer<typeof payTicketOrderSchema>;
export type PayTicketOrderRequest = z.input<typeof payTicketOrderSchema>;

export const startPayoutOnboardingSchema = z.object({
  returnUrl: z.string().url().max(600).optional(),
});

export const sandboxTokenizeCardSchema = z.object({
  number: z.string().trim().min(12).max(23),
  expMonth: z.number().int().min(1).max(12),
  expYear: z.number().int().min(2000).max(2100),
  cvc: z.string().trim().regex(/^\d{3,4}$/, "Enter the 3 or 4 digit security code."),
  holderName: z.string().trim().min(2).max(80),
});
export type SandboxTokenizeCardInput = z.infer<typeof sandboxTokenizeCardSchema>;

// --- DTOs --------------------------------------------------------------------

export interface TicketTypeDto {
  id: string;
  name: string;
  priceCents: number;
  currency: string;
  capacity: number | null;
  isActive: boolean;
}

/** Compact pricing info that travels with every event card. */
export interface EventTicketingSummaryDto {
  mode: TicketingMode;
  priceCents: number | null;
  currency: string | null;
  soldOut: boolean;
}

export interface EventTicketingDto extends EventTicketingSummaryDto {
  refundPolicy: RefundPolicy;
  ticketTypes: TicketTypeDto[];
  seatsAvailable: number | null;
  salesOpen: boolean;
  /** Whether a refund is still possible right now under the policy. */
  refundWindowOpen: boolean;
  refundDeadline: string | null;
  /** The viewer's ticket for this event, if they bought one. */
  myTicket: TicketDto | null;
  /** The viewer's open checkout, if any. */
  myPendingOrder: TicketOrderDto | null;
  /** The viewer's time-limited waitlist offer, if any. */
  myWaitlistOffer: { expiresAt: string } | null;
}

export interface InstallmentOptionDto {
  count: number;
  installmentCents: number;
  totalCents: number;
  interestCents: number;
}

export interface PaymentNextActionDto {
  type: "redirect" | "pix";
  /** Hosted page to open (3-D Secure challenge, hosted checkout). */
  url?: string;
  pix?: {
    qrCodeSvg: string;
    copyPasteCode: string;
    expiresAt: string;
  };
  /** Sandbox only: lets the UI simulate the buyer completing the step. */
  sandboxSimulateUrl?: string;
}

export interface PaymentDto {
  id: string;
  provider: string;
  method: PaymentMethodType;
  status: PaymentStatus;
  amountCents: number;
  currency: string;
  installments: number;
  card: { brand: CardBrand; last4: string } | null;
  nextAction: PaymentNextActionDto | null;
  failureCode: string | null;
  failureMessage: string | null;
  createdAt: string;
}

export interface TicketOrderDto {
  id: string;
  eventId: string | null;
  eventSlug: string | null;
  eventTitle: string;
  ticketTypeId: string | null;
  ticketTypeName: string;
  status: TicketOrderStatus;
  quantity: number;
  unitPriceCents: number;
  subtotalCents: number;
  currency: string;
  holdExpiresAt: string | null;
  paidAt: string | null;
  refundedAt: string | null;
  installmentOptions: InstallmentOptionDto[];
  payment: PaymentDto | null;
  createdAt: string;
}

export interface TicketDto {
  orderId: string;
  status: TicketOrderStatus;
  ticketTypeName: string;
  pricePaidCents: number;
  currency: string;
  checkInToken: string | null;
  checkedInAt: string | null;
  paidAt: string | null;
  refundable: boolean;
  refundDeadline: string | null;
}

export interface MyTicketDto extends TicketDto {
  event: {
    id: string;
    slug: string;
    title: string;
    startsAt: string;
    endsAt: string | null;
    venueName: string;
    neighborhood: string;
    coverUrl: string | null;
    coverPreset: string;
    status: string;
  } | null;
  eventTitle: string;
}

export interface SavedPaymentMethodDto {
  id: string;
  provider: string;
  type: "card";
  brand: CardBrand;
  last4: string;
  expMonth: number;
  expYear: number;
  holderName: string | null;
  createdAt: string;
}

export interface PayoutAccountDto {
  id: string;
  provider: string;
  status: PayoutAccountStatus;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  displayName: string | null;
  onboardingUrl: string | null;
  updatedAt: string;
}

export type CardCollectorDto =
  | { kind: "sandbox_fields"; tokenizeUrl: string }
  | { kind: "hosted_page" }
  | { kind: "provider_sdk"; sdk: string; publishableKey: string };

export interface PaymentsConfigDto {
  provider: string;
  isSandbox: boolean;
  platformFeeBps: number;
  methods: PaymentMethodType[];
  maxInstallments: number;
  supportsSavedCards: boolean;
  cardCollector: CardCollectorDto;
  currencies: string[];
}

export interface TicketSalesOrderDto {
  id: string;
  buyer: { id: string; displayName: string; handle: string; avatarUrl: string | null } | null;
  status: TicketOrderStatus;
  method: PaymentMethodType | null;
  subtotalCents: number;
  platformFeeCents: number;
  processingFeeCents: number;
  netCents: number;
  paidAt: string | null;
  refundedAt: string | null;
  checkedInAt: string | null;
}

export interface TicketSalesSummaryDto {
  currency: string;
  ticketsSold: number;
  capacity: number | null;
  grossCents: number;
  platformFeeCents: number;
  processingFeeCents: number;
  refundedCents: number;
  netCents: number;
  platformFeeBps: number;
  pendingHolds: number;
  waitlistCount: number;
  orders: TicketSalesOrderDto[];
}

export interface PayoutEstimateDto {
  priceCents: number;
  platformFeeCents: number;
  processingFeeCents: number;
  netCents: number;
}

// --- Pure helpers shared by API and clients -----------------------------------

/** Parses a typed price ("40", "40,50", "1.200,00", "40.5") into cents; null when it isn't a number. */
export function parsePriceInputToCents(raw: string): number | null {
  const normalized = raw.trim().replace(/\s/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  if (!normalized) return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? Math.round(value * 100) : null;
}

/** Formats cents for a price input in Brazilian style ("40", "40,50"). */
export function centsToPriceInput(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "";
  return (cents / 100).toFixed(2).replace(".", ",").replace(/,00$/, "");
}

export function isValidTicketPrice(cents: number | null): cents is number {
  return cents !== null && cents >= TICKET_MIN_PRICE_CENTS && cents <= TICKET_MAX_PRICE_CENTS;
}

export function computePlatformFeeCents(amountCents: number, feeBps: number): number {
  return Math.round((amountCents * feeBps) / 10_000);
}

export function refundDeadlineFor(policy: RefundPolicy, startsAt: Date | string): Date | null {
  const hours = REFUND_POLICY_WINDOW_HOURS[policy];
  if (hours === null) return null;
  const start = typeof startsAt === "string" ? new Date(startsAt) : startsAt;
  return new Date(start.getTime() - hours * 60 * 60 * 1000);
}

export function formatMoneyCents(cents: number, currency: string, locale: string = "pt-BR"): string {
  try {
    return new Intl.NumberFormat(locale.startsWith("en") ? "en-US" : "pt-BR", {
      style: "currency",
      currency,
      minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(cents / 100);
  } catch {
    return `${currency} ${(cents / 100).toFixed(2)}`;
  }
}
