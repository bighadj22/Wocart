# Abandoned Orders Context

Rescuing checkouts that died halfway: capturing shoppers who typed their contact details but never ordered, aging them into recoverable leads, following them up, and measuring what came back.

## Language

### Capture

**Abandoned Checkout**:
A storefront visit where the customer entered contact details (at minimum name and phone) without placing an order. One record per browser session.
_Avoid_: Lost order, dead cart, incomplete order

**Session Upsert**:
The storefront reports progress silently as fields are typed; the record is created once per session ID and refreshed in place afterwards, keeping whatever recovery status it already earned.
_Avoid_: Re-creation, duplicate tracking

**Attribution Capture**:
Meta click identifiers, the touches that brought the shopper, client IP and user agent are stored alongside the checkout. The order made from it carries them.
_Avoid_: Marketing pixels, tracking cookies

### Lifecycle

**Pending**:
Being filled in: its last change is less than thirty minutes old. Never listed unless asked for by status.
_Avoid_: New, open

**Abandoned**:
Thirty minutes passed since the last change with no order. `abandoned_at` dates it at that last change, once and for good: it is what makes a checkout count here, whatever its status becomes.
_Avoid_: Expired, lost

**Contacted**:
A member called or wrote. Recording a contact moves an abandoned checkout here and counts the attempt, with who made it, when and how.
_Avoid_: In progress, follow-up

**Converted**:
The checkout became an order: its shopper came back to it, or a member made the order from it. The link stores the order and its customer-facing number, and one checkout makes one order. Deleting that order frees the link and keeps the number.
_Avoid_: Completed

**Lost**:
The shopper no longer wants it, so nobody calls again.
_Avoid_: Cancelled, archived

**Recovery Sweep**:
The five-minute cron that turns untouched pending checkouts into abandoned ones.

### Follow-up

**View**:
What the page lists: to contact, contacted, recovered, lost, all. Each holds only checkouts that were abandoned.

**Ordered Since**:
The first order the same phone placed after the checkout, another way. It recovers nothing, but the shopper no longer needs a call: the checkout leaves "to contact" and names that order.
_Avoid_: Converted, recovered

**Left Again**:
A checkout whose phone started a later one, other than one that became an order. The shopper is followed up once, from the latest: this one leaves "to contact" and stays in "all" as an older try.
_Avoid_: Duplicate

**Still Ordering**:
A shopper whose checkout is not abandoned yet, counted by phone and never listed: they may finish by themselves.
_Avoid_: Pending order

**Follower**:
The member a checkout is given to: an active one holding `abandoned_orders:manage`. Turning a member off releases theirs.
_Avoid_: Owner, agent

### Measurement

**Recovered**:
Checkouts that were abandoned, then became an order. An order placed in one go is an ordinary order and never counts.

**Recovered Lately**:
The orders recovered in the last 30 days that are not cancelled, with their price: money of real orders, delivery left out. A basket's own value is what the shopper's browser reported, never a figure to add up.
_Avoid_: Lost revenue, potential revenue

## Boundaries

Terms owned by neighboring contexts: use them, don't redefine them here:

- **Placement of the real order**: Orders context. `POST /api/orders` with `abandonedOrderId` closes the checkout in the order's own write
- **Storefront auth**: the capture endpoints ride the Store API key, mounted under `/store`; merchant management lives behind dashboard scopes at `/api/abandoned-orders`
- **Product data on the record**: copied display strings from Products context, snapshots. An order made from the checkout takes the catalog's names and prices of today

## Edge Cases

**Conversion never fails loudly**: The storefront's convert endpoint answers success even for unknown sessions and swallows its own database errors. Recovery tracking must never break checkout.

**One checkout, one order**: while the order it became exists, a second is refused (409 `CHECKOUT_ALREADY_ORDERED`), even when two members press at the same moment.

**Status moves are unguarded**: the API lets a merchant set any status from any other. The dashboard offers only those that make sense where the checkout stands.

**Upserts respect earned status**: Refreshing a session's details never resets its lifecycle.

**The ad is judged as of when the shopper left**: an order made days later keeps the attribution the shopper would have had then.
