-- Why the platform switched an offer off (cod-shared/offers/model.ts
-- OFFER_PAUSE_REASONS). Removing a variant an offer was locked to clears the
-- lock (ON DELETE SET NULL) and switches the offer off; this column remembers
-- why, so switching it back on waits until the merchant chooses its variants
-- again rather than applying it to every variant.
--
-- One additive nullable column. NULL is "no reason recorded", which every
-- offer reads today; applying this migration changes no row, and the running
-- server never reads it.
ALTER TABLE `offers` ADD COLUMN `paused_reason` text;
