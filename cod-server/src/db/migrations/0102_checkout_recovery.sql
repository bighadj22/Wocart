-- Winning back abandoned checkouts (cod-shared/queries/checkout-recovery.ts):
-- when a checkout was abandoned, who follows it up, who last reached out, and
-- a note. A checkout that became an order without ever being abandoned is an
-- ordinary order, and `abandoned_at` tells the two apart: before it, both read
-- as "converted" and an ordinary order counted as recovered.
--
-- Five additive nullable columns and two indexes. The running server never
-- reads them. The rows already there are given the one fact that can still be
-- known: a checkout left waiting or contacted was abandoned; so was one closed
-- by hand, with no order at all, and one whose order came at least the sweep's 30
-- minutes after it began. Every other column keeps its value.
-- data-safety: abandoned_orders.abandoned_at — a new column, filled for the checkouts known to have been abandoned; no stored value changes
ALTER TABLE abandoned_orders ADD COLUMN abandoned_at TEXT;
ALTER TABLE abandoned_orders ADD COLUMN assignee_id TEXT REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE abandoned_orders ADD COLUMN last_recovery_by TEXT REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE abandoned_orders ADD COLUMN last_recovery_channel TEXT;
ALTER TABLE abandoned_orders ADD COLUMN note TEXT;

UPDATE abandoned_orders SET abandoned_at = created_at
WHERE status IN ('abandoned', 'contacted')
   OR (status = 'converted' AND converted_order_id IS NULL AND converted_order_number IS NULL)
   OR (status = 'converted' AND EXISTS (
     SELECT 1 FROM orders o WHERE o.id = abandoned_orders.converted_order_id
       AND julianday(o.created_at) - julianday(abandoned_orders.created_at) >= 30.0 / 1440));

CREATE INDEX abandoned_orders_abandoned ON abandoned_orders (abandoned_at DESC, id DESC) WHERE abandoned_at IS NOT NULL;
CREATE INDEX abandoned_orders_status_abandoned ON abandoned_orders (status, abandoned_at DESC, id DESC) WHERE abandoned_at IS NOT NULL;
