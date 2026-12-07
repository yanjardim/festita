import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import { MAX_CARD_INSTALLMENTS, sandboxTokenizeCardSchema, type CardBrand } from "@festita/shared";
import {
  PaymentProviderError,
  type CreatePayoutAccountInput,
  type CreateProviderPaymentInput,
  type NormalizedWebhookEvent,
  type PaymentProvider,
  type ProviderCard,
  type ProviderPaymentResult,
  type ProviderPayoutAccount,
  type ProviderRefundResult,
  type RefundProviderPaymentInput,
} from "./types.js";

/**
 * A realistic stand-in for a Brazilian marketplace payment provider.
 *
 * It behaves like the real thing where it matters for Festita's code paths:
 * - card payments come back `processing` and confirm later through a signed webhook;
 * - test card numbers drive approvals, declines and 3-D Secure challenges;
 * - Pix returns a QR code + copy-paste code and confirms when the buyer "pays";
 * - refunds are asynchronous; payout onboarding happens on a hosted page.
 *
 * Card data never reaches Festita's payment core: the card form posts to the sandbox's own
 * tokenize endpoint and Festita only ever sees opaque tokens, like with Stripe/Mercado Pago.
 */

const SCENARIOS: Record<string, CardScenario> = {
  "4242424242424242": "approve",
  "5555555555554444": "approve",
  "4000000000003220": "challenge",
  "4000000000000002": "decline",
  "4000000000009995": "insufficient_funds",
};
type CardScenario = "approve" | "challenge" | "decline" | "insufficient_funds";

/** Monthly interest the buyer pays on 2x+ installments (sandbox rate). */
const INSTALLMENT_MONTHLY_RATE = 0.0249;

interface SandboxPayment {
  externalPaymentId: string;
  status: "processing" | "requires_action" | "succeeded" | "failed" | "cancelled";
  method: "card" | "pix" | "boleto";
  amountCents: number;
  returnUrl: string | null;
}

interface SandboxAccount {
  externalAccountId: string;
  status: ProviderPayoutAccount["status"];
  displayName: string;
}

interface TokenPayload {
  brand: CardBrand;
  last4: string;
  expMonth: number;
  expYear: number;
  holderName: string;
  scenario: CardScenario;
}

export interface SandboxProviderOptions {
  secret: string;
  publicApiUrl: string;
  /** Delay before the sandbox "bank" confirms a card payment or refund. */
  confirmDelayMs?: number;
}

type WebhookDeliverer = (input: { headers: Headers; rawBody: string }) => Promise<void>;

export class SandboxPaymentProvider implements PaymentProvider {
  readonly id = "sandbox";
  readonly isSandbox = true;
  readonly capabilities = {
    methods: ["card", "pix", "boleto"] as Array<"card" | "pix" | "boleto">,
    currencies: ["BRL"],
    maxInstallments: MAX_CARD_INSTALLMENTS,
    savedCards: true,
    marketplaceSplit: true,
  };

  private readonly secret: string;
  private readonly publicApiUrl: string;
  private readonly confirmDelayMs: number;
  private readonly payments = new Map<string, SandboxPayment>();
  private readonly accounts = new Map<string, SandboxAccount>();
  private readonly inflight = new Set<Promise<void>>();
  private deliver: WebhookDeliverer | null = null;

  constructor(options: SandboxProviderOptions) {
    this.secret = createHash("sha256").update(`sandbox-payments:${options.secret}`).digest("hex");
    this.publicApiUrl = options.publicApiUrl.replace(/\/+$/, "");
    this.confirmDelayMs = options.confirmDelayMs ?? 1500;
  }

  /** The payments core registers itself here; the sandbox posts signed webhooks to it. */
  setWebhookDeliverer(deliver: WebhookDeliverer) {
    this.deliver = deliver;
  }

  /** Test helper: wait until every scheduled webhook has been delivered. */
  async settle(): Promise<void> {
    while (this.inflight.size > 0) {
      await Promise.all([...this.inflight]);
    }
  }

  private get baseUrl() {
    return `${this.publicApiUrl}/api/v1/payments/sandbox`;
  }

  cardCollector() {
    return { kind: "sandbox_fields" as const, tokenizeUrl: `${this.baseUrl}/tokenize` };
  }

  estimateProcessingFeeCents({ method, amountCents }: { method: string; amountCents: number }) {
    if (method === "pix") return Math.round(amountCents * 0.0099);
    if (method === "boleto") return 349;
    return Math.round(amountCents * 0.0399) + 39;
  }

  installmentInterestCents({ amountCents, installments }: { amountCents: number; installments: number }) {
    if (installments <= 1) return 0;
    const i = INSTALLMENT_MONTHLY_RATE;
    const installment = Math.ceil((amountCents * i) / (1 - Math.pow(1 + i, -installments)));
    return installment * installments - amountCents;
  }

  // --- Payout accounts ---

  async createPayoutAccount(input: CreatePayoutAccountInput): Promise<ProviderPayoutAccount> {
    const externalAccountId = `acct_sbx_${randomBytes(8).toString("hex")}`;
    const account: SandboxAccount = { externalAccountId, status: "onboarding", displayName: input.displayName };
    this.accounts.set(externalAccountId, account);
    return this.toAccount(account);
  }

  async createOnboardingLink({ externalAccountId, returnUrl }: { externalAccountId: string; returnUrl: string }) {
    if (!this.accounts.has(externalAccountId)) {
      this.accounts.set(externalAccountId, { externalAccountId, status: "onboarding", displayName: "Organizer" });
    }
    const url = new URL(`${this.baseUrl}/onboarding/${encodeURIComponent(externalAccountId)}`);
    url.searchParams.set("return", returnUrl);
    return { url: url.toString() };
  }

  async getPayoutAccount(externalAccountId: string): Promise<ProviderPayoutAccount> {
    const account = this.accounts.get(externalAccountId);
    if (!account) throw new PaymentProviderError("Unknown sandbox account.", "account_not_found");
    return this.toAccount(account);
  }

  private toAccount(account: SandboxAccount): ProviderPayoutAccount {
    const active = account.status === "active";
    return {
      externalAccountId: account.externalAccountId,
      status: account.status,
      chargesEnabled: active,
      payoutsEnabled: active,
      displayName: account.displayName,
    };
  }

  // --- Buyers & cards ---

  async ensureCustomer({ userId }: { userId: string }) {
    return { externalCustomerId: `cus_sbx_${createHash("sha256").update(userId).digest("hex").slice(0, 16)}` };
  }

  async saveCard({ cardToken }: { externalCustomerId: string; cardToken: string }): Promise<ProviderCard> {
    const payload = this.readToken(cardToken, "tok");
    return { ...this.cardFromPayload(payload), externalPaymentMethodId: this.sign("pm", payload) };
  }

  async describeCardToken(cardToken: string): Promise<ProviderCard> {
    const payload = this.readToken(cardToken, "tok");
    return { ...this.cardFromPayload(payload), externalPaymentMethodId: cardToken };
  }

  async detachCard() {
    // Stateless tokens: nothing to delete on the sandbox side.
  }

  private cardFromPayload(p: TokenPayload): Omit<ProviderCard, "externalPaymentMethodId"> {
    return { brand: p.brand, last4: p.last4, expMonth: p.expMonth, expYear: p.expYear, holderName: p.holderName };
  }

  // --- Payments ---

  async createPayment(input: CreateProviderPaymentInput): Promise<ProviderPaymentResult> {
    if (!this.capabilities.currencies.includes(input.currency)) {
      throw new PaymentProviderError(`Currency ${input.currency} is not supported.`, "unsupported_currency");
    }
    const externalPaymentId = `pay_sbx_${createHash("sha256").update(input.paymentId).digest("hex").slice(0, 20)}`;
    const existing = this.payments.get(externalPaymentId);
    if (existing) return this.resultFor(existing, null);

    const source = input.source;
    if (source.method === "boleto") {
      throw new PaymentProviderError("Boleto is not enabled for this account.", "method_unavailable");
    }

    if (source.method === "pix") {
      const payment: SandboxPayment = {
        externalPaymentId,
        status: "requires_action",
        method: "pix",
        amountCents: input.amountCents,
        returnUrl: input.returnUrl,
      };
      this.payments.set(externalPaymentId, payment);
      const expiresAt = input.expiresAt ?? new Date(Date.now() + 15 * 60 * 1000);
      this.scheduleExpiry(externalPaymentId, expiresAt);
      const copyPasteCode = buildPixCopyPaste(externalPaymentId, input.amountCents);
      return {
        externalPaymentId,
        status: "requires_action",
        failureCode: null,
        failureMessage: null,
        card: null,
        nextAction: {
          type: "pix",
          pix: { qrCodeSvg: pseudoQrSvg(copyPasteCode), copyPasteCode, expiresAt: expiresAt.toISOString() },
          sandboxSimulateUrl: `${this.baseUrl}/payments/${externalPaymentId}/simulate`,
        },
      };
    }

    const payload =
      "cardToken" in source
        ? this.readToken(source.cardToken, "tok")
        : this.readToken(source.externalPaymentMethodId, "pm");
    const card = { brand: payload.brand, last4: payload.last4 };
    const expiry = new Date(payload.expYear, payload.expMonth, 1);
    if (expiry.getTime() <= Date.now()) {
      return this.record(externalPaymentId, input, "failed", card, "expired_card", "This card has expired.");
    }

    switch (payload.scenario) {
      case "decline":
        return this.record(externalPaymentId, input, "failed", card, "card_declined", "The card was declined.");
      case "insufficient_funds":
        return this.record(
          externalPaymentId,
          input,
          "failed",
          card,
          "insufficient_funds",
          "The card has insufficient funds.",
        );
      case "challenge": {
        const result = this.record(externalPaymentId, input, "requires_action", card, null, null);
        const challengeUrl = new URL(`${this.baseUrl}/challenge/${externalPaymentId}`);
        if (input.returnUrl) challengeUrl.searchParams.set("return", input.returnUrl);
        result.nextAction = {
          type: "redirect",
          url: challengeUrl.toString(),
          sandboxSimulateUrl: `${this.baseUrl}/payments/${externalPaymentId}/simulate`,
        };
        return result;
      }
      default: {
        const result = this.record(externalPaymentId, input, "processing", card, null, null);
        this.later(() => this.transition(externalPaymentId, "succeeded"));
        return result;
      }
    }
  }

  private record(
    externalPaymentId: string,
    input: CreateProviderPaymentInput,
    status: SandboxPayment["status"],
    card: { brand: CardBrand; last4: string },
    failureCode: string | null,
    failureMessage: string | null,
  ): ProviderPaymentResult {
    const payment: SandboxPayment = {
      externalPaymentId,
      status,
      method: "card",
      amountCents: input.amountCents,
      returnUrl: input.returnUrl,
    };
    this.payments.set(externalPaymentId, payment);
    return this.resultFor(payment, card, failureCode, failureMessage);
  }

  private resultFor(
    p: SandboxPayment,
    card: { brand: CardBrand; last4: string } | null,
    failureCode: string | null = null,
    failureMessage: string | null = null,
  ): ProviderPaymentResult {
    return {
      externalPaymentId: p.externalPaymentId,
      status: p.status === "cancelled" ? "failed" : p.status,
      nextAction: null,
      failureCode,
      failureMessage,
      card,
    };
  }

  async cancelPayment(externalPaymentId: string) {
    const p = this.payments.get(externalPaymentId);
    if (p && (p.status === "requires_action" || p.status === "processing")) {
      p.status = "cancelled";
    }
  }

  async refundPayment(input: RefundProviderPaymentInput): Promise<ProviderRefundResult> {
    const externalRefundId = `re_sbx_${createHash("sha256").update(input.refundId).digest("hex").slice(0, 20)}`;
    this.later(() => this.emit({ externalEventId: newEventId(), type: "refund.succeeded", externalRefundId }));
    return { externalRefundId, status: "pending", failureMessage: null };
  }

  /** Moves a payment to a final state and notifies Festita through a signed webhook. */
  async transition(
    externalPaymentId: string,
    outcome: "succeeded" | "failed" | "cancelled",
    failure?: { code: string; message: string },
  ) {
    const p = this.payments.get(externalPaymentId);
    if (!p || p.status === "succeeded" || p.status === "failed" || p.status === "cancelled") return false;
    p.status = outcome;
    const type =
      outcome === "succeeded" ? "payment.succeeded" : outcome === "failed" ? "payment.failed" : "payment.cancelled";
    await this.emit({
      externalEventId: newEventId(),
      type,
      externalPaymentId,
      failureCode: failure?.code ?? null,
      failureMessage: failure?.message ?? null,
    });
    return true;
  }

  private scheduleExpiry(externalPaymentId: string, expiresAt: Date) {
    const ms = Math.max(0, expiresAt.getTime() - Date.now());
    const timer = setTimeout(() => {
      void this.transition(externalPaymentId, "cancelled", { code: "expired", message: "The Pix code expired." });
    }, Math.min(ms, 2 ** 31 - 1));
    timer.unref?.();
  }

  private later(fn: () => Promise<unknown>) {
    const task = new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        fn()
          .catch((err) => console.error("[payments:sandbox] webhook delivery failed", err))
          .finally(() => resolve());
      }, this.confirmDelayMs);
      timer.unref?.();
    });
    this.inflight.add(task);
    void task.finally(() => this.inflight.delete(task));
  }

  // --- Webhooks ---

  private async emit(event: NormalizedWebhookEvent) {
    if (!this.deliver) return;
    const rawBody = JSON.stringify({ id: event.externalEventId, data: event });
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = createHmac("sha256", this.secret).update(`${timestamp}.${rawBody}`).digest("hex");
    const headers = new Headers({
      "content-type": "application/json",
      "x-sandbox-signature": `t=${timestamp},v1=${signature}`,
    });
    await this.deliver({ headers, rawBody });
  }

  async parseWebhook({ headers, rawBody }: { headers: Headers; rawBody: string }): Promise<NormalizedWebhookEvent[]> {
    const header = headers.get("x-sandbox-signature") ?? "";
    const parts = Object.fromEntries(header.split(",").map((kv) => kv.split("=", 2) as [string, string]));
    const timestamp = parts.t;
    const provided = parts.v1;
    if (!timestamp || !provided) throw new PaymentProviderError("Missing webhook signature.", "invalid_signature");
    const expected = createHmac("sha256", this.secret).update(`${timestamp}.${rawBody}`).digest("hex");
    const a = Buffer.from(expected);
    const b = Buffer.from(provided);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new PaymentProviderError("Invalid webhook signature.", "invalid_signature");
    }
    if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) {
      throw new PaymentProviderError("Stale webhook.", "invalid_signature");
    }
    const parsed = JSON.parse(rawBody) as { data: NormalizedWebhookEvent };
    return [parsed.data];
  }

  // --- Tokens (stateless, signed; never contain the full card number) ---

  private sign(prefix: "tok" | "pm", payload: TokenPayload): string {
    const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
    const mac = createHmac("sha256", this.secret).update(`${prefix}.${body}`).digest("base64url").slice(0, 22);
    return `${prefix}_sbx_${body}.${mac}`;
  }

  private readToken(token: string, prefix: "tok" | "pm"): TokenPayload {
    const match = new RegExp(`^${prefix}_sbx_([A-Za-z0-9_-]+)\\.([A-Za-z0-9_-]+)$`).exec(token);
    if (!match) throw new PaymentProviderError("Invalid card token.", "invalid_card_token");
    const [, body, mac] = match;
    const expected = createHmac("sha256", this.secret).update(`${prefix}.${body}`).digest("base64url").slice(0, 22);
    if (expected !== mac) throw new PaymentProviderError("Invalid card token.", "invalid_card_token");
    return JSON.parse(Buffer.from(body!, "base64url").toString("utf8")) as TokenPayload;
  }

  // --- Hosted sandbox surfaces (the "provider's" own endpoints and pages) ---

  routes() {
    const app = new Hono();

    // Card collector endpoint: the only place a card number is ever accepted.
    app.post("/tokenize", async (c) => {
      const parsed = sandboxTokenizeCardSchema.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) {
        return c.json({ error: parsed.error.issues[0]?.message ?? "Check the card details." }, 400);
      }
      const number = parsed.data.number.replace(/\D/g, "");
      if (number.length < 12 || !luhnValid(number)) {
        return c.json({ error: "Check the card number.", field: "number" }, 400);
      }
      const now = new Date();
      const exp = new Date(parsed.data.expYear, parsed.data.expMonth, 1);
      if (exp.getTime() <= new Date(now.getFullYear(), now.getMonth(), 1).getTime()) {
        return c.json({ error: "This card has expired.", field: "expiry" }, 400);
      }
      const payload: TokenPayload = {
        brand: detectCardBrand(number),
        last4: number.slice(-4),
        expMonth: parsed.data.expMonth,
        expYear: parsed.data.expYear,
        holderName: parsed.data.holderName,
        scenario: SCENARIOS[number] ?? "approve",
      };
      return c.json({
        token: this.sign("tok", payload),
        card: { brand: payload.brand, last4: payload.last4, expMonth: payload.expMonth, expYear: payload.expYear },
      });
    });

    app.post("/payments/:externalPaymentId/simulate", async (c) => {
      const id = c.req.param("externalPaymentId");
      const body = (await c.req.json().catch(() => ({}))) as { outcome?: string };
      const outcome = body.outcome === "fail" ? "failed" : "succeeded";
      const changed = await this.transition(
        id,
        outcome,
        outcome === "failed" ? { code: "authentication_failed", message: "Authentication failed." } : undefined,
      );
      return c.json({ ok: changed });
    });

    app.get("/challenge/:externalPaymentId", (c) => {
      const id = c.req.param("externalPaymentId");
      const back = safeReturn(c.req.query("return"));
      return c.html(
        sandboxPage(
          "Confirm your purchase",
          `<p>Your bank wants to confirm this payment. This is the sandbox: choose how the bank responds.</p>
           <form method="post" action="${this.baseUrl}/challenge/${esc(id)}?return=${encodeURIComponent(back ?? "")}">
             <button name="outcome" value="approve" class="primary">Approve payment</button>
             <button name="outcome" value="fail">Fail authentication</button>
           </form>`,
        ),
      );
    });

    app.post("/challenge/:externalPaymentId", async (c) => {
      const id = c.req.param("externalPaymentId");
      const form = await c.req.parseBody();
      const approved = form.outcome === "approve";
      await this.transition(
        id,
        approved ? "succeeded" : "failed",
        approved ? undefined : { code: "authentication_failed", message: "Authentication failed." },
      );
      const back = safeReturn(c.req.query("return"));
      if (back) return c.redirect(back, 303);
      return c.html(sandboxPage(approved ? "Payment approved" : "Authentication failed", "<p>You can close this window.</p>"));
    });

    app.get("/onboarding/:externalAccountId", (c) => {
      const id = c.req.param("externalAccountId");
      const back = safeReturn(c.req.query("return"));
      return c.html(
        sandboxPage(
          "Set up payouts",
          `<p>In production the payment provider verifies your identity and bank account here.
           In the sandbox you can approve it straight away.</p>
           <form method="post" action="${this.baseUrl}/onboarding/${esc(id)}?return=${encodeURIComponent(back ?? "")}">
             <label>Legal name<input name="legalName" required placeholder="Your name or company" /></label>
             <label>CPF or CNPJ<input name="document" required placeholder="000.000.000-00" /></label>
             <label>Pix key for payouts<input name="pixKey" required placeholder="email, phone or random key" /></label>
             <button class="primary">Submit and verify</button>
           </form>`,
        ),
      );
    });

    app.post("/onboarding/:externalAccountId", async (c) => {
      const id = c.req.param("externalAccountId");
      const form = await c.req.parseBody();
      const account = this.accounts.get(id) ?? { externalAccountId: id, status: "onboarding" as const, displayName: "" };
      account.status = "active";
      if (typeof form.legalName === "string" && form.legalName.trim()) account.displayName = form.legalName.trim();
      this.accounts.set(id, account);
      await this.emit({ externalEventId: newEventId(), type: "account.updated", account: this.toAccount(account) });
      const back = safeReturn(c.req.query("return"));
      if (back) return c.redirect(back, 303);
      return c.html(sandboxPage("Payouts ready", "<p>You can close this window and return to Festita.</p>"));
    });

    return app;
  }
}

function newEventId() {
  return `evt_sbx_${randomBytes(10).toString("hex")}`;
}

export function luhnValid(number: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = number.length - 1; i >= 0; i--) {
    let digit = Number(number[i]);
    if (double) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    double = !double;
  }
  return sum % 10 === 0;
}

export function detectCardBrand(number: string): CardBrand {
  if (/^(636368|438935|504175|451416|636297|5067|4576|4011|506699)/.test(number)) return "elo";
  if (/^(606282|3841)/.test(number)) return "hipercard";
  if (/^3[47]/.test(number)) return "amex";
  if (/^4/.test(number)) return "visa";
  if (/^(5[1-5]|2(2[2-9][1-9]|[3-6]\d{2}|7[01]\d|720))/.test(number)) return "mastercard";
  return "unknown";
}

function buildPixCopyPaste(externalPaymentId: string, amountCents: number) {
  const amount = (amountCents / 100).toFixed(2);
  return `00020126580014br.gov.bcb.pix0136festita-sandbox-${externalPaymentId.slice(-12)}5204000053039865406${amount}5802BR5907FESTITA6009SAO PAULO62070503***6304SBX0`;
}

/** A deterministic QR-looking SVG. Sandbox only — not scannable. */
function pseudoQrSvg(seed: string): string {
  const size = 25;
  const hash = createHash("sha256");
  let bits = "";
  let counter = 0;
  while (bits.length < size * size) {
    bits += [...hash.copy().update(`${seed}:${counter++}`).digest()].map((b) => b.toString(2).padStart(8, "0")).join("");
  }
  const finder = (x: number, y: number) =>
    (x < 7 && y < 7) || (x >= size - 7 && y < 7) || (x < 7 && y >= size - 7);
  const finderOn = (x: number, y: number) => {
    const fx = x >= size - 7 ? x - (size - 7) : x;
    const fy = y >= size - 7 ? y - (size - 7) : y;
    const edge = fx === 0 || fx === 6 || fy === 0 || fy === 6;
    const core = fx >= 2 && fx <= 4 && fy >= 2 && fy <= 4;
    return edge || core;
  };
  let rects = "";
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const on = finder(x, y) ? finderOn(x, y) : bits[y * size + x] === "1";
      if (on) rects += `<rect x="${x}" y="${y}" width="1" height="1"/>`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 ${size + 4} ${size + 4}" shape-rendering="crispEdges"><rect x="-2" y="-2" width="${size + 4}" height="${size + 4}" fill="#fff"/><g fill="#000">${rects}</g></svg>`;
}

function safeReturn(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (["http:", "https:", "festita:", "exp:", "exps:"].includes(url.protocol)) return url.toString();
  } catch {
    // ignore
  }
  return null;
}

function esc(value: string) {
  return value.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

function sandboxPage(title: string, body: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · Payment sandbox</title>
<style>
  body{font:16px/1.5 system-ui,sans-serif;margin:0;background:#f3f1fb;color:#1d1530;display:grid;place-items:center;min-height:100vh;padding:16px;box-sizing:border-box}
  main{background:#fff;border-radius:18px;padding:28px;max-width:420px;width:100%;box-shadow:0 12px 40px rgba(40,20,90,.12)}
  .tag{display:inline-block;background:#ffe9a8;color:#5c4300;border-radius:999px;padding:2px 10px;font-size:13px;font-weight:600}
  h1{font-size:22px;margin:12px 0 8px}
  form{display:grid;gap:12px;margin-top:16px}
  label{display:grid;gap:4px;font-size:14px;font-weight:600}
  input{font:inherit;padding:10px 12px;border:1px solid #cfc8e6;border-radius:10px}
  button{font:inherit;font-weight:600;padding:12px;border-radius:12px;border:1px solid #cfc8e6;background:#fff;cursor:pointer}
  button.primary{background:#4b2bd6;color:#fff;border-color:#4b2bd6}
</style></head><body><main><span class="tag">Payment sandbox</span><h1>${esc(title)}</h1>${body}</main></body></html>`;
}
