# Paid events

Organizers can charge for an event. Festita takes a platform fee (5% by default) through the
payment provider's marketplace split, so Festita never holds organizer money.

## Product rules

| Topic | Rule |
| --- | --- |
| Money flow | Provider split: organizer's connected payout account receives `price − platform fee − processing fee`; Festita receives the platform fee. |
| Fees | Organizer absorbs both fees. Buyer pays the listed price (plus installment interest, if any). Fee rate is config (`PLATFORM_FEE_BPS`, default `500`) and snapshotted on every order. |
| Payout onboarding | The **host** must have an active payout account before an event can be switched to paid. Co-hosts can view sales but cannot change pricing. |
| Pricing | `event_ticket_types` supports many tiers per event. v1 UI exposes one price ("General admission"). BRL only, R$5–R$5,000. Price changes only affect new orders. |
| Buyers | Signed-in users only. No +1s: one ticket per person. No "Maybe" on paid events. |
| Seats | Checkout holds a seat for 15 minutes. Held seats count against capacity. Sales close when the event starts. |
| Waitlist | When a paid event is full, people join the waitlist. A freed seat becomes a time-limited **offer** to the next person (24h, or until the event starts if sooner). Expired offers move on to the next person. |
| Methods | Card (saved or new), card installments (up to 12x, buyer pays interest, organizer is paid upfront), Pix. Boleto is modelled but not offered. |
| Cards | Entered only in the provider's collector. Festita stores the provider's customer/payment-method ids plus brand, last 4 and expiry. Saving is opt-in. |
| Refunds | Organizer picks `none`, `until_7d` or `until_48h`. In-window cancellation refunds 100% to the buyer; Festita returns its fee; the organizer absorbs the non-refundable processing fee. Cancelling or deleting the event refunds everyone. Switching paid → free requires refunding everyone. |
| Transfers | Not in v1. |

## Architecture

```
apps/api/src/payments/
  types.ts              Provider contract (PaymentProvider) + normalized results/webhooks
  sandbox-provider.ts   Realistic stand-in provider (async confirm, test cards, Pix, 3DS, refunds, onboarding)
  registry.ts           Active provider selection (PAYMENT_PROVIDER env); providers by id for refunds/webhooks
  service.ts            Payments core: payments, refunds, saved cards, customers, payout accounts,
                        idempotent webhook processing, purpose handlers ("ticket_order", "promotion")
  fees.ts               Platform fee, installment interest and payout math
apps/api/src/services/ticketing.ts
                        Ticket types, orders, seat holds, waitlist offers, refunds, sales summary
```

* **One active provider at a time** (config). Every payment row records its `provider`, so
  refunds and webhooks always go back to the provider that took the payment, even after a swap.
* Providers declare **capabilities** (methods, currencies, installments, saved cards, split
  support) and a **card collector** descriptor the clients use to pick a card form:
  `sandbox_fields` today; `hosted_page` / provider SDK descriptors for real providers.
* Payment state only advances through **normalized webhooks**, deduplicated in
  `payment_webhook_events`. The sandbox delivers its webhooks through the same code path.
* Purpose handlers decouple domains from payments: ticketing reacts to `ticket_order`
  payments; promotions record their (demo-credited) charge as a `promotion` payment.

### Adding a real provider

1. Implement `PaymentProvider` (`types.ts`) — map the provider's API onto the normalized
   payment/refund/account/webhook shapes.
2. Register it in `registry.ts` and select it with `PAYMENT_PROVIDER=<id>`.
3. Add a card collector for its descriptor kind on web (`apps/web/src/components/payments`)
   and mobile (`apps/mobile/components/payments`).
4. Point the provider's webhook at `POST /api/v1/payments/webhooks/<id>`.

## Sandbox test data

| Card number | Result |
| --- | --- |
| `4242 4242 4242 4242` | Approved |
| `5555 5555 5555 4444` | Approved (Mastercard) |
| `4000 0000 0000 3220` | Requires 3-D Secure authentication |
| `4000 0000 0000 0002` | Declined |
| `4000 0000 0000 9995` | Declined — insufficient funds |

Any future expiry and any 3-digit CVC. Pix payments show a QR code and a **Simulate payment**
button. Payout onboarding opens a sandbox verification page.
