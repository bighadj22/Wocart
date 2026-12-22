-- The customer list opens on the newest customers and pages through them on the
-- server (cod-shared/queries/customers.ts), instead of the dashboard reading
-- every customer. One index; no row changes.
CREATE INDEX customers_created ON customers (created_at DESC, id DESC);
