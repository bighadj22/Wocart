-- Paying an order online (cod-shared/payments), whatever the provider.
--
-- An order to be paid online waits in `pending_orders`, outside `orders`,
-- with its stock already taken and its rows ready; it becomes an order once
-- the store has read it as paid from the provider. `payments` holds one row
-- per attempt, written before the provider is called; `order_id` is the id
-- the order has while it waits and once it is placed, so it is no foreign key.
--
-- Additive: three new tables, and new columns whose default is what is true
-- today (every order is cash on delivery with nothing paid online). The
-- running server names its own columns when it writes and never reads these.
-- The coupon triggers are replaced to count the orders waiting for a payment
-- as uses, and to let a paid order in: its coupon was accepted before the
-- shopper paid.
--
-- `payments.payer_json` is who paid, as they told the provider; NULL while
-- the store has not read it. `stores.cash_on_delivery` off, shoppers pay
-- online only.
CREATE TABLE store_chargily_config (
  store_id TEXT PRIMARY KEY NOT NULL REFERENCES stores (id) ON DELETE CASCADE,
  secret_key TEXT NOT NULL,
  fee_payer TEXT NOT NULL CHECK (fee_payer IN ('store', 'shopper', 'shared')),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE pending_orders (
  id TEXT PRIMARY KEY NOT NULL,
  order_number TEXT NOT NULL,
  phone TEXT NOT NULL,
  provider TEXT NOT NULL,
  total INTEGER NOT NULL CHECK (total > 0),
  coupon_id TEXT,
  checkout_key TEXT,
  checkout_session TEXT,
  submission_json TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'placed', 'ended')),
  ends_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX pending_orders_number ON pending_orders (order_number);
CREATE UNIQUE INDEX pending_orders_checkout_key ON pending_orders (checkout_key) WHERE checkout_key IS NOT NULL;
CREATE UNIQUE INDEX pending_orders_one_per_phone ON pending_orders (phone) WHERE state = 'waiting';
CREATE INDEX pending_orders_due ON pending_orders (ends_at) WHERE state = 'waiting';
CREATE INDEX pending_orders_session ON pending_orders (checkout_session) WHERE state = 'waiting';
CREATE INDEX pending_orders_coupon ON pending_orders (coupon_id) WHERE state = 'waiting' AND coupon_id IS NOT NULL;

CREATE TABLE payments (
  id TEXT PRIMARY KEY NOT NULL,
  order_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  live INTEGER NOT NULL CHECK (live IN (0, 1)),
  state TEXT NOT NULL DEFAULT 'creating' CHECK (state IN ('creating', 'waiting', 'paid', 'failed', 'expired')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL,
  reference TEXT,
  pay_url TEXT,
  store_fee_minor INTEGER,
  shopper_fee_minor INTEGER,
  problem TEXT,
  payer_json TEXT,
  checked_at TEXT,
  paid_at TEXT,
  refunded_minor INTEGER NOT NULL DEFAULT 0 CHECK (refunded_minor BETWEEN 0 AND amount_minor),
  refunded_at TEXT,
  refunded_by TEXT REFERENCES users (id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK ((state = 'paid') = (paid_at IS NOT NULL)),
  CHECK (refunded_minor = 0 OR state = 'paid')
);
CREATE UNIQUE INDEX payments_reference ON payments (provider, reference) WHERE reference IS NOT NULL;
CREATE INDEX payments_order ON payments (order_id, created_at);
CREATE INDEX payments_open ON payments (checked_at) WHERE state IN ('creating', 'waiting');
CREATE INDEX payments_payer_unread ON payments (paid_at) WHERE state = 'paid' AND payer_json IS NULL;

ALTER TABLE orders ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'cod';
ALTER TABLE orders ADD COLUMN paid_online INTEGER NOT NULL DEFAULT 0 CHECK (paid_online >= 0);
ALTER TABLE orders ADD COLUMN refunded_online INTEGER NOT NULL DEFAULT 0 CHECK (refunded_online >= 0);
ALTER TABLE orders ADD COLUMN payment_test INTEGER NOT NULL DEFAULT 0 CHECK (payment_test IN (0, 1));
CREATE INDEX orders_paid_online ON orders (created_at) WHERE payment_method <> 'cod';

ALTER TABLE abandoned_orders ADD COLUMN payment_method TEXT;
ALTER TABLE stores ADD COLUMN confirm_paid_orders INTEGER NOT NULL DEFAULT 1 CHECK (confirm_paid_orders IN (0, 1));
ALTER TABLE stores ADD COLUMN cash_on_delivery INTEGER NOT NULL DEFAULT 1 CHECK (cash_on_delivery IN (0, 1));

DROP TRIGGER orders_coupon_usage_limit;
CREATE TRIGGER orders_coupon_usage_limit BEFORE INSERT ON orders
WHEN NEW.coupon_id IS NOT NULL
  AND NEW.payment_method = 'cod'
  AND (SELECT usage_limit FROM coupons WHERE id = NEW.coupon_id) IS NOT NULL
  AND (SELECT count(*) FROM orders WHERE coupon_id = NEW.coupon_id AND status <> 'cancelled')
    + (SELECT count(*) FROM pending_orders WHERE coupon_id = NEW.coupon_id AND state = 'waiting' AND id <> NEW.id)
      >= (SELECT usage_limit FROM coupons WHERE id = NEW.coupon_id)
BEGIN SELECT RAISE(ABORT, 'COUPON_USED_UP'); END;

DROP TRIGGER orders_coupon_once_per_customer;
CREATE TRIGGER orders_coupon_once_per_customer BEFORE INSERT ON orders
WHEN NEW.coupon_id IS NOT NULL
  AND NEW.payment_method = 'cod'
  AND (SELECT once_per_customer FROM coupons WHERE id = NEW.coupon_id) = 1
  AND EXISTS (SELECT 1 FROM orders WHERE coupon_id = NEW.coupon_id AND customer_id = NEW.customer_id AND status <> 'cancelled')
BEGIN SELECT RAISE(ABORT, 'COUPON_ALREADY_USED'); END;

CREATE TRIGGER pending_orders_coupon_usage_limit BEFORE INSERT ON pending_orders
WHEN NEW.coupon_id IS NOT NULL
  AND (SELECT usage_limit FROM coupons WHERE id = NEW.coupon_id) IS NOT NULL
  AND (SELECT count(*) FROM orders WHERE coupon_id = NEW.coupon_id AND status <> 'cancelled')
    + (SELECT count(*) FROM pending_orders WHERE coupon_id = NEW.coupon_id AND state = 'waiting')
      >= (SELECT usage_limit FROM coupons WHERE id = NEW.coupon_id)
BEGIN SELECT RAISE(ABORT, 'COUPON_USED_UP'); END;
