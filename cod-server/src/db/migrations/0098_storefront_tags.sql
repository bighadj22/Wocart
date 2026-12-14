-- The Clarity and PostHog Apps: storefront tags a merchant turns on
-- (cod-shared/tags). Each App's setup is one JSON blob on the store row,
-- as whatsapp_widget_json: `/store/config` already reads that row, so the
-- tags cost a storefront no extra query.
--
-- Two additive nullable columns, inert until a merchant sets an App up. NULL
-- is "not set up", which is what every store reads today; applying this
-- migration changes nothing for any store, and the running server never
-- reads them.
ALTER TABLE `stores` ADD COLUMN `clarity_json` text;
ALTER TABLE `stores` ADD COLUMN `posthog_json` text;
