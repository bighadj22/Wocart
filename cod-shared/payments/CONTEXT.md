# Online Payment — Context

An order whose shopper pays it online, all of it, before it is made. Cash on
delivery stays the store's own way and is always offered; this context is
about the other one. Settling drivers is another context, called Payments.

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

**No name but its own.** A provider is named in its adapter, its App and the
lists of `one-provider-one-place.test.ts`; everything else reads
`capabilities`.

## Adding a provider

1. Its key and name in `model.ts`; its adapter in `providers/`, passing
   `providers.test.ts` against a fake of its test mode.
2. Its setup table and config query (its secret never leaves the server).
3. Its App: catalogue entry, two permissions, routes, dashboard page.
4. One line in `cod-server/src/payments/registry.ts`.

The storefront changes nothing: `/store/config` lists it in `payments`.
