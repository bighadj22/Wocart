-- Each commune's orders, by when they were placed. An order's page shows how
-- deliveries to its commune went over the last months (delivered against
-- returned), and that read scanned every order of the store: on D1, rows
-- read are what a query costs. Partial: an order without a commune is never
-- read this way.
--
-- Additive: an index writes no row and changes no value.
CREATE INDEX IF NOT EXISTS orders_commune_created ON orders (commune_id, created_at) WHERE commune_id IS NOT NULL;
