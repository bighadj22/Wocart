# Analytics Context

Ready-computed answers for dashboards: the store's orders counted by the
stage the merchant sees, the orders placed day by day, the store's money over
its last days, how the parcels sent end, and what waits for the member besides
the orders.

## Language

### Metrics

**Order Stages**:
A published metric set (`GET /analytics/order-stages`): orders counted by stage — their processing, then their shipment's delivery, the same stage as `GET /orders` — and how many need the merchant's attention. Powers the overview and the order list's queue counts.
_Avoid_: KPIs, reports, status breakdown

**Order Activity**:
Orders placed per store day over the last 7, 30 or 90 days, today included (`GET /analytics/order-activity?days=`), each day's count and Order Value, how many came in each four-hour span of the week, and the totals of the same number of days just before for comparison. Powers the overview's trend.
_Avoid_: Revenue, traffic

**Store Day**:
A calendar day in Algeria, which keeps UTC+1 all year: a day starts at 23:00 UTC the evening before. Order activity buckets by it, never by the UTC date.
_Avoid_: UTC day, server day

**Order Value**:
What placed orders are worth to the store — price plus delivery fee, the total the order list shows. Cancelled orders are left out; a placed order counts whether or not it was delivered yet. It is not money received.
_Avoid_: Sales, revenue, collected cash

**Store Money**:
What came in and what it went to over the last 7, 30 or 90 days (`GET /analytics/money?days=`), each part on the store day it happened, whenever its order was placed: the cash of the parcels delivered, the parcels returned (both also day by day), what the units kept cost, what their delivery and the returns cost, the ads (followed Meta accounts, and the ads entered as costs) and the store's other costs. Each part follows its owner's rule: the order's page and the Ads report for a parcel's price (`orders/delivery-cost-sql.ts` says `deliveryCostFor` in SQL), the Costs page for the rest. What nothing prices is counted apart, never at zero, and the team's pay is not in it, so no line is called profit.
_Avoid_: Profit, margin, revenue

**Delivery Results**:
What became of the parcels sent over the last 30, 90 or 180 days (`GET /analytics/deliveries?days=`), by who carries them — a carrier or one of the store's drivers — and by wilaya: delivered, returned, still on the way, and the days the delivered ones took. A parcel counts on the store day it was handed off, whenever its order was placed or its delivery ended, so a carrier is judged on everything it took. A handoff not accepted and a parcel the carrier cancelled never left, and are not counted. The two are compared on their Delivery Rate, from five ended parcels. The same parcels by the day they were handed off, for one carrier, one wilaya or all, with those of the days before, are `GET /analytics/deliveries/days`; its days add up to the results.
_Avoid_: Carrier score, ranking

**To Do**:
What waits besides the orders (`GET /analytics/to-do`): items low or out of stock, abandoned checkouts nobody contacted, reviews to approve. Each is counted by its own page's rule, and is null for who may not open that page.
_Avoid_: Notifications, alerts

**Delivery Rate**:
Of the parcels whose delivery ended — delivered or returned — the share delivered. A return under way can still end delivered, and a parcel the carrier cancelled never reached the customer: neither counts. Archiving an order never changes it.
_Avoid_: Success rate, refusal rate

**Sparse Results**:
Only stages, or days, holding at least one order appear; a missing one means zero, and filling the gaps (or summing stages into queues) is the caller's job.
_Avoid_: Zero-filled series

**Needs Attention**:
Orders whose delivery needs the merchant whatever their stage: a handoff the carrier never confirmed, a parcel the carrier cancelled, or one it flagged.
_Avoid_: Alerts, problems

**Aggregated By The Database**:
Every count and sum is a grouped query — a metric never reads its orders or parcels to add them up. What is also shown day by day, or valued so (ads and costs, at each day's rate), is added up in code from daily totals.
_Avoid_: Multi-pass computation

**Who May Read**:
`dashboard:view` or `orders:read` for the orders — counting orders is reading them; `finance:read` for the money; `delivery:read` for the delivery results; `dashboard:view` for what waits, each count only with its page's own permission.

### Growth Rule

**Query Home**:
New reporting metrics belong as named functions in shared code (`cod-shared/queries/`, or `cod-shared/finance/` for money) — each self-contained, read-only, and individually testable.
_Avoid_: Inline SQL in handlers, cross-module metric mixing

## Boundaries

Terms owned by neighboring contexts — use them, don't redefine them here:

- **Stages, statuses and their rules**: Orders (`cod-shared/orders/stage.ts`, `lifecycle.ts`) — this module counts, never judges or moves
- **Money**: what a cost is and when it counts belongs to Finance, what an ad cost to Marketing; what drivers owe belongs to Driver Payments
- **What is low or out**: Stock's rule (`queries/stock-list.ts`); this module only counts it

## Edge Cases

**Stage counts are lifetime**: they take no date range — every order ever created. Only order activity is windowed.

**Deleted orders vanish**: a hard-deleted order leaves these counts with no trace.

**Zeros are absent**: a new store receives no stage rows and `needsAttention: 0`.
