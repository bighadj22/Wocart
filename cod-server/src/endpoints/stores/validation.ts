import { z } from "zod";
import { STORE_LOCALES } from "../../../../cod-shared/i18n/locales";
import { MediaKeySchema } from "@/openapi/schemas/media";

const storeLocale = z.enum(STORE_LOCALES);

/**
 * The store's whole language list. Each language once; whether the primary is
 * in it and published is checked against the primary the save leaves behind
 * (`planStoreLanguages`), since `lang` may change in the same save.
 */
const storeLanguages = z
  .array(z.object({ locale: storeLocale, published: z.boolean() }))
  .min(1)
  .max(STORE_LOCALES.length)
  .refine((rows) => new Set(rows.map((row) => row.locale)).size === rows.length, {
    message: "Each language may appear once",
  });

/** A public hostname, or this machine (`localhost`, `127.0.0.1`, a port allowed) for a store run locally. */
export const STOREFRONT_HOST = /^(?:[a-z0-9][a-z0-9.-]*\.[a-z]{2,}|(?:localhost|127\.0\.0\.1)(?::\d{1,5})?)$/i;

export const updateStoreSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  /** The logo's Media Key, from a completed upload; null removes it. */
  logoKey: MediaKeySchema.nullable().optional(),
  /**
   * The storefront's custom domain (e.g. "demo.codflow.store"). Merchants
   * connect their own domain and set it here; landing page links and share
   * URLs are built from it. No scheme — https is always assumed, except for a
   * local store's `localhost:<port>`. null clears it (links fall back to the
   * deployment's storefront URL or relative paths).
   */
  domain: z
    .string()
    .regex(STOREFRONT_HOST, "Domain must be a valid hostname like example.com or store.example.com, or localhost:<port> for a local store")
    .max(200)
    .nullable()
    .optional(),
  /** The primary language. Changing it alone also adds and publishes it. */
  lang: storeLocale.optional(),
  /** Replaces the store's languages; must publish the primary. */
  languages: storeLanguages.optional(),
  currencySymbol: z.string().min(1).max(10).optional(),
  metaTitle: z.string().max(200).nullable().optional(),
  metaDescription: z.string().max(500).nullable().optional(),
  /** The share image's Media Key, from a completed upload; null removes it. */
  ogImageKey: MediaKeySchema.nullable().optional(),
  /**
   * Shopping cart opt-in. Strictly boolean: a form posting the string "false"
   * is truthy in JS, so the schema is what has to refuse it. Omit the field to
   * leave the setting unchanged; null is not a way to say "off".
   */
  cartEnabled: z.boolean().optional(),
  /**
   * Order subtotal (DZD) at or above which delivery is free.
   * null turns the feature OFF. A minimum of 1 is deliberate: 0 would mean
   * every order ships free, which is a different intention and must be
   * expressed by setting the threshold to 1, not by a value that reads as
   * "unset". Guarding it here keeps the ambiguity out of the database.
   */
  freeShippingThreshold: z
    .number()
    .int()
    .min(1, "Threshold must be at least 1 DZD — use null to turn it off")
    .max(10_000_000)
    .nullable()
    .optional(),
  /** Which rate a basket spanning several shipping profiles pays. */
  cartShippingMode: z.enum(["highest", "default_profile"]).optional(),
});

export type UpdateStoreInput = z.infer<typeof updateStoreSchema>;

/** How shoppers may pay. */
export const paymentChoiceSchema = z.object({
  cashOnDelivery: z.boolean(),
  /** Turn cash off although the store's site did not say whether it can take such orders. */
  uncheckedStorefront: z.boolean().default(false),
});
