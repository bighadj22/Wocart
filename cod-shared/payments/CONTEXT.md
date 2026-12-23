# Online Payment — Context

An order whose shopper pays it online, all of it, before it is made. Cash on
delivery is the store's own way, offered unless the merchant turns it off;
this context is about the other one. Settling drivers is another context, called Payments.

## Language

**Payment Method**:
How an order is paid: `cod`, or a Payment Provider's key. The merchant reads
it as "Cash on delivery" or the provider's name.
_Avoid_: Payment type, gateway

**Payment Provider**:
Who takes the money online — Chargily. One adapter
(`payments/providers/<key>.ts`) behind one contract (`provider.ts`), one App
where the merchant sets it up.
_Avoid_: Gateway, processor, PSP

**Pending Order**:
A checkout sent to be paid (`pending_orders`). It is priced, holds its stock
and its coupon's use, and is no order: nobody calls it, ships it or counts it.
It waits 30 minutes, an hour at most when the shopper tries again, then is
Placed or Ended.
_Avoid_: Draft order, unpaid order

**Payment**:
One attempt at paying one order at one provider (`payments`). An order may
have several; every one that was paid counts.
_Avoid_: Transaction, checkout (Chargily's word)

**Reference**:
The provider's own id of a Payment.

**Test Payment**:
One made with a provider's test key. It goes the whole way and is no money:
its order says Test, and the courier collects everything.

**Fee Payer**:
Who pays the provider's fee: the store, the shopper, or both. The merchant
chooses; the platform suggests nothing.

**Payer**:
Who paid, as they told the provider: a name, an email, a phone, each only when
given. Often not the Customer — a relative's card — so it stands beside the
order's customer and never replaces them.
_Avoid_: Customer, cardholder

**Online Only**:
A store that takes no cash on delivery (`stores.cash_on_delivery`). Shoppers
only: a member still makes a cash order by hand.
_Avoid_: Prepaid store, COD off

**Refund**:
Money the merchant gave back, at the provider or by hand, written down here.
The platform moves none.
_Avoid_: Chargeback, cancellation

## Rules

**Only reading a payment proves it.** A webhook, the shopper coming back and
the schedule are three reasons to ask the provider; what they say is never
written.

**An order is made once.** Every change is claimed on the state it was read
in, in one batch: ten webhooks at once make one order.

**Paid always becomes an order.** Even when the time was up, the stock was
sold meanwhile (`no_stock`) or the App was turned off since.

**The courier collects what is left**: the total, less what was paid online
and kept. `payments/money.ts` is the only place that says so, in SQL and in
code; the handoff, the costs, the ads report and the order's page read it.

**Nobody pays an order twice by accident.** Checking out again, changing the
basket or choosing cash closes the open Payment at the provider first. When
one was paid twice all the same, both are kept and the order says what to
give back.

**One order waits per phone**, so the same person's tries never hold a
shop's last unit twice.

**A store always keeps a way to be paid.** Cash goes off only while a provider
is on, and the last provider goes off only while cash is on. Each write
carries that condition, so two members at once cannot leave neither
(`queries/cash-on-delivery.ts`).

**Cash goes off only where the shop can show it.** The live theme is asked
(`abilities` in its `/wocart-theme.json`) when the merchant turns it off, never
on a shopper's request, and its answer is never stored. A theme that does not
say `online-only` refuses the change; one that cannot be reached is the
merchant's call.

**An order never waits for its Payer.** It is read once the payment is, and
asked again by the schedule for a day. It fills an empty email on the order;
on the customer, only when the payer gave the customer's own phone.

**No name but its own.** A provider is named in its adapter, its App and the
lists of `one-provider-one-place.test.ts`; everything else reads
`capabilities`.

## Adding a provider

1. Its key and name in `model.ts`; its adapter in `providers/`, passing
   `providers.test.ts` against a fake of its test mode.
2. Its setup table and config query (its secret never leaves the server), and
   one line in `IS_ON` (`queries/cash-on-delivery.ts`).
3. Its App: catalogue entry, two permissions, routes, dashboard page.
4. One line in `cod-server/src/payments/registry.ts`.

The storefront changes nothing: `/store/config` lists it in `payments`.
