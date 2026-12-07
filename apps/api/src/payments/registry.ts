import { SandboxPaymentProvider } from "./sandbox-provider.js";
import type { PaymentProvider } from "./types.js";

/**
 * Holds every configured provider and the one that takes new payments.
 *
 * Only one provider is active at a time. Older payments keep pointing at the provider that took
 * them, so refunds and webhooks for those still resolve here after a swap.
 */
export class PaymentProviderRegistry {
  private readonly byId = new Map<string, PaymentProvider>();
  private readonly activeId: string;

  constructor(providers: PaymentProvider[], activeId: string) {
    for (const p of providers) this.byId.set(p.id, p);
    if (!this.byId.has(activeId)) {
      throw new Error(`[payments] PAYMENT_PROVIDER="${activeId}" is not configured.`);
    }
    this.activeId = activeId;
  }

  get active(): PaymentProvider {
    return this.byId.get(this.activeId)!;
  }

  find(id: string): PaymentProvider | null {
    return this.byId.get(id) ?? null;
  }

  get(id: string): PaymentProvider {
    const p = this.byId.get(id);
    if (!p) throw new Error(`[payments] Provider "${id}" is not configured.`);
    return p;
  }
}

export interface PaymentsEnvConfig {
  secret: string;
  publicApiUrl: string;
  /** Provider id that takes new payments. Defaults to PAYMENT_PROVIDER or "sandbox". */
  activeProvider?: string;
  sandboxConfirmDelayMs?: number;
}

/**
 * Builds the provider registry. Add real providers here, e.g.
 * `if (process.env.STRIPE_SECRET_KEY) providers.push(new StripeConnectProvider(...))`.
 */
export function createPaymentProviderRegistry(config: PaymentsEnvConfig) {
  const sandbox = new SandboxPaymentProvider({
    secret: config.secret,
    publicApiUrl: config.publicApiUrl,
    confirmDelayMs: config.sandboxConfirmDelayMs,
  });
  const providers: PaymentProvider[] = [sandbox];
  const registry = new PaymentProviderRegistry(
    providers,
    config.activeProvider ?? process.env.PAYMENT_PROVIDER ?? "sandbox",
  );
  return { registry, sandbox };
}
