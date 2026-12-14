/**
 * Scope-gated tool registry.
 *
 * `buildToolsForUser()` is the only function the MCP agent calls during
 * `init()`. It returns the exact set of Vercel-AI-SDK tools this user is
 * allowed to use, based on the scopes their OAuth grant holds.
 *
 * Two invariants the rest of the MCP layer relies on:
 *
 *   1. A tool never reaches the LLM if the user lacks the scope.
 *      This is enforced at registration time — not at execute time — so
 *      the MCP client (Claude, ChatGPT, etc.) literally cannot see tools
 *      it has no permission to call. That's a stronger guarantee than
 *      per-call scope checks would give.
 *
 *   2. A grant holds exactly the scopes its member ticked on the consent
 *      screen, admin or not (as EmDash bounds every token by its scopes).
 *      An admin may tick any scope; by default every box is ticked, so an
 *      admin who keeps the defaults sees every tool. The member as they
 *      stand now is checked on every request (`./live-grant.ts`).
 *
 * The `PLATFORM_TOOLS` array below holds one entry per scope requirement. Each
 * entry picks a subset of tools from one of the ai-tools factories. Adding a
 * new tool domain is a single `PLATFORM_TOOLS` entry — no other
 * file needs to change.
 */

import type { Tool } from "ai";
import { hasPermission } from "../../../cod-shared/rbac/utils";
import { SCOPES } from "../../../cod-shared/rbac/scopes";
import { consumerOwnerPermissions } from "../../../cod-shared/apps/catalog";
import { getDb } from "@/db";
import type { Env } from "@/types/env";
import { actorOf, type McpProps } from "./props";

// Factories from the existing ai-tools files. These are Vercel-AI-SDK
// tool bundles — NOT MCP tools yet. The server factory (src/mcp/server-factory.ts)
// translates each to an MCP-SDK v2 tool at registration time.
import { getCustomerTools }      from "@/endpoints/customers/ai-tools";
import { getDriverTools }        from "@/endpoints/drivers/ai-tools";
import { getDriverPaymentTools } from "@/endpoints/driver-payments/ai-tools";
import { getProductTools }       from "@/endpoints/products/ai-tools";
import { getProductGroupTools }  from "@/endpoints/product-groups/ai-tools";
import { getOfferTools }         from "@/endpoints/offers/ai-tools";
import { getCouponTools }        from "@/endpoints/coupons/ai-tools";
import { getLandingPageTools }  from "@/endpoints/landing-pages/ai-tools";
import { getVariantTools }       from "@/endpoints/variants/ai-tools";
import { getWilayaTools }        from "@/endpoints/wilayas/ai-tools";
import { getStockTools }         from "@/endpoints/stock/ai-tools";
import { getShippingProfileTools } from "@/endpoints/shipping-profiles/ai-tools";
import { getReviewTools }        from "@/endpoints/reviews/ai-tools";
import { getCustomerGroupTools } from "@/endpoints/customer-groups/ai-tools";
import { getCustomerTagTools }   from "@/endpoints/customer-tags/ai-tools";
import { getOrderTools }         from "@/endpoints/orders/ai-tools";
import { getShipmentTools }      from "@/endpoints/shipments/ai-tools";
import { getDeliveryCompanyTools } from "@/endpoints/delivery-companies/ai-tools";
import { getEventTools }         from "@/endpoints/events/ai-tools";
import { getMarketingTools }     from "@/endpoints/marketing/ai-tools";
import { getCollectionTools }    from "@/endpoints/collections/ai-tools";
import { getMediaTools }         from "@/endpoints/media/ai-tools";
import { getStoreTools }         from "@/endpoints/stores/ai-tools";
import { getMenuTools }          from "@/endpoints/menus/ai-tools";
import { getStorePageTools }     from "@/endpoints/store-pages/ai-tools";
import { getTranslationTools, TRANSLATION_READ_SCOPES, TRANSLATION_WRITE_SCOPES } from "@/endpoints/translations/ai-tools";

type ToolFactory = (
  db: ReturnType<typeof getDb>,
  env: Env,
  props: McpProps,
) => Record<string, Tool>;

export interface ToolRegistryEntry {
  /**
   * Scopes required to register this entry's tools. Semantics: ALL scopes
   * in the array must match (AND). Keep this short — 1 or 2 scopes.
   * For "any of these scopes" semantics split into multiple entries.
   */
  requires: string[];
  /**
   * Whether the entry's tools change the store. Derived from `requires` (a
   * read or view scope reads); set it when a viewing scope offers a tool that
   * writes, such as an admin-only change.
   */
  writes?: boolean;
  /**
   * Factory that returns one or more tool definitions. Called only when
   * scopes pass. Receives the Worker env so tool domains can reach bindings
   * (R2, workflows) and deployment vars (STOREFRONT_URL) without
   * restructuring.
   */
  build: ToolFactory;
}

/**
 * Sub-selects named keys from a domain's full ai-tools bundle.
 * Returns a fresh object so other entries can't see our selection.
 */
function pick<K extends string, T extends Record<string, Tool>>(
  source: T,
  keys: readonly K[],
): Record<string, Tool> {
  const out: Record<string, Tool> = {};
  for (const key of keys) {
    if (key in source) out[key] = source[key as keyof T];
  }
  return out;
}

/**
 * Source of truth for which tools exist at MCP level and what scope gates them.
 * Order does not matter — entries are additive. Duplicates between entries
 * are silently deduped by Object.assign in buildToolsForUser().
 *
 * Keep this table readable: one row per {scope × tool-group}. If a tool
 * requires TWO scopes (rare), put all required scopes in `requires`.
 * No row is special for admins: their grant names the scopes they ticked.

 */
const PLATFORM_TOOLS: ToolRegistryEntry[] = [
  // ─── Ads reporting (spend and profit: finance) ────────────────────────────
  {
    requires: [SCOPES.FINANCE_READ],
    build: (db) => pick(getMarketingTools(db), ["getAdsReport"]),
  },
  // ─── Customers ────────────────────────────────────────────────────────────
  {
    requires: [SCOPES.CUSTOMERS_READ],
    build: (db) => pick(getCustomerTools(db), [
      "listCustomers",
      "getCustomerDetails",
      "findCustomerByPhone",
      "getCustomerOrderHistory",
      "getCustomerMemberships",
    ]),
  },
  {
    requires: [SCOPES.CUSTOMERS_CREATE],
    build: (db) => pick(getCustomerTools(db), ["createNewCustomer"]),
  },
  {
    requires: [SCOPES.CUSTOMERS_UPDATE],
    build: (db) => pick(getCustomerTools(db), ["updateCustomerProfile"]),
  },
  {
    requires: [SCOPES.CUSTOMERS_DELETE],
    build: (db) => pick(getCustomerTools(db), ["deleteCustomer"]),
  },

  // ─── Drivers (scope family is "delivery:*") ───────────────────────────────
  {
    requires: [SCOPES.DELIVERY_READ],
    build: (db) => pick(getDriverTools(db), ["listDrivers", "getDriverDetails"]),
  },
  {
    requires: [SCOPES.DELIVERY_CREATE],
    build: (db) => pick(getDriverTools(db), ["createNewDriver"]),
  },
  {
    requires: [SCOPES.DELIVERY_UPDATE],
    build: (db) => pick(getDriverTools(db), [
      "updateDriverProfile",
      "updateDriverStatus",
    ]),
  },
  {
    requires: [SCOPES.DELIVERY_DELETE],
    build: (db) => pick(getDriverTools(db), ["deleteDriver"]),
  },

  // ─── Driver payments ──────────────────────────────────────────────────────
  // Scope semantics match the REST routes: list + pending-settlements reads
  // require delivery:read; the risky `createDriverSettlement` write requires
  // delivery:manage and is in DANGEROUS_TOOLS, so the client asks the
  // merchant before running it.
  {
    requires: [SCOPES.DELIVERY_READ],
    build: (db, _env, props) => pick(getDriverPaymentTools(db, props), [
      "listDriverPayments",
      "getPendingSettlements",
    ]),
  },
  {
    requires: [SCOPES.DELIVERY_MANAGE],
    build: (db, _env, props) => pick(getDriverPaymentTools(db, props), [
      "createDriverSettlement",
    ]),
  },

  // ─── Products ─────────────────────────────────────────────────────────────
  {
    requires: [SCOPES.PRODUCTS_READ],
    build: (db, env) => pick(getProductTools(db, env), [
      "listProducts",
      "getProductDetails",
    ]),
  },
  {
    requires: [SCOPES.PRODUCTS_MANAGE],
    build: (db, env) => pick(getProductTools(db, env), [
      "createNewProduct",
      "updateProductDetails",
      "updateProductStatus",
      "deleteProduct",
      "uploadProductImage",
      "removeProductImage",
      "updateProductImage",
      "reorderProductImages",
    ]),
  },

  // ─── Collections (curated lists themes show; not categories) ─────────────
  {
    requires: [SCOPES.COLLECTIONS_READ],
    build: (db, env, props) => pick(getCollectionTools(db, env, props), ["listCollections", "getCollectionDetails"]),
  },
  {
    requires: [SCOPES.COLLECTIONS_MANAGE],
    build: (db, env, props) => pick(getCollectionTools(db, env, props), [
      "createCollection",
      "updateCollection",
      "deleteCollection",
      "addProductsToCollection",
      "removeProductsFromCollection",
      "setCollectionProducts",
    ]),
  },

  // ─── Media Library (theme pictures; the same permission as the dashboard's uploads) ─
  {
    requires: [SCOPES.PRODUCTS_READ],
    build: (db, env) => pick(getMediaTools(db, env), ["listStoreImages"]),
  },
  {
    requires: [SCOPES.PRODUCTS_MANAGE],
    build: (db, env) => pick(getMediaTools(db, env), ["uploadStoreImage"]),
  },

  // ─── Store overview ───────────────────────────────────────────────────────
  {
    requires: [SCOPES.SETTINGS_VIEW],
    build: (db, env, props) => pick(getStoreTools(db, env, props), ["getStoreOverview"]),
  },
  {
    requires: [SCOPES.SETTINGS_VIEW],
    writes: true,
    build: (db, env, props) => pick(getStoreTools(db, env, props), ["updateStoreSettings"]),
  },

  // ─── Menus (navigation the header and footer show) ────────────────────────
  {
    requires: [SCOPES.NAVIGATION_READ],
    build: (db, _env, props) => pick(getMenuTools(db, props), ["listMenus", "getMenu", "findMenuDestinations"]),
  },
  {
    requires: [SCOPES.NAVIGATION_MANAGE],
    build: (db, _env, props) => pick(getMenuTools(db, props), ["createMenu", "saveMenuItems"]),
  },

  // ─── Store pages (legal and the merchant's own) and the legal profile ─────
  {
    requires: [SCOPES.STORE_PAGES_READ],
    build: (db, env, props) => pick(getStorePageTools(db, env, props), ["listStorePages", "getStorePage", "getLegalProfile"]),
  },
  {
    requires: [SCOPES.STORE_PAGES_MANAGE],
    build: (db, env, props) => pick(getStorePageTools(db, env, props), [
      "writeStorePage",
      "createStorePage",
      "updateStorePageSettings",
      "resetStorePageText",
      "saveLegalProfile",
    ]),
  },

  // ─── Translations: offered under each translatable resource's permission; each call checks its own ─
  ...TRANSLATION_READ_SCOPES.map((scope) => ({
    requires: [scope],
    build: ((db, env, props) => pick(getTranslationTools(db, env, props), ["getTranslations"])) satisfies ToolFactory,
  })),
  ...TRANSLATION_WRITE_SCOPES.map((scope) => ({
    requires: [scope],
    writes: true,
    build: ((db, env, props) => pick(getTranslationTools(db, env, props), ["translateContent"])) satisfies ToolFactory,
  })),

  // ─── Product Groups ───────────────────────────────────────────────────────
  {
    requires: [SCOPES.PRODUCT_GROUPS_READ],
    build: (db, env) => pick(getProductGroupTools(db, env), [
      "listProductGroups",
      "getProductGroupDetails",
    ]),
  },
  {
    requires: [SCOPES.PRODUCT_GROUPS_MANAGE],
    build: (db, env) => pick(getProductGroupTools(db, env), [
      "createProductGroup",
      "updateProductGroup",
      "deleteProductGroup",
    ]),
  },

  // ─── Offers ───────────────────────────────────────────────────────────────
  {
    requires: [SCOPES.OFFERS_READ],
    build: (db) => pick(getOfferTools(db), [
      "listOffers",
      "getOfferDetails",
    ]),
  },
  {
    requires: [SCOPES.OFFERS_MANAGE],
    build: (db) => pick(getOfferTools(db), [
      "createOffer",
      "updateOffer",
      "deleteOffer",
    ]),
  },

  // ─── Coupons ──────────────────────────────────────────────────────────────
  {
    requires: [SCOPES.COUPONS_READ],
    build: (db) => pick(getCouponTools(db), [
      "listCoupons",
      "getCouponDetails",
    ]),
  },
  {
    requires: [SCOPES.COUPONS_MANAGE],
    build: (db) => pick(getCouponTools(db), [
      "createCoupon",
      "updateCoupon",
      "deleteCoupon",
    ]),
  },

  // ─── Landing Pages ────────────────────────────────────────────────────────
  {
    requires: [SCOPES.LANDING_PAGES_READ],
    build: (db, env) => pick(getLandingPageTools(db, env), [
      "listLandingPages",
      "getLandingPageDetails",
    ]),
  },
  {
    requires: [SCOPES.LANDING_PAGES_MANAGE],
    build: (db, env, props) => pick(getLandingPageTools(db, env, props), [
      "createLandingPage",
      "updateLandingPage",
      "publishLandingPage",
      "deleteLandingPage",
      "uploadLandingPageImage",
      "removeLandingPageImage",
      "reorderLandingPageImages",
      "duplicateLandingPage",
      "unpublishLandingPage",
      "archiveLandingPage",
    ]),
  },

  // ─── Variants ─────────────────────────────────────────────────────────────
  // Variants are sub-resources of products and share the same scope family.
  {
    requires: [SCOPES.PRODUCTS_READ],
    build: (db) => pick(getVariantTools(db), [
      "listProductVariants",
      "getVariantDetails",
    ]),
  },
  {
    requires: [SCOPES.PRODUCTS_MANAGE],
    build: (db) => pick(getVariantTools(db), [
      "createProductVariant",
      "updateVariant",
      "deleteProductVariant",
    ]),
  },

  // ─── Wilayas (read-only reference data) ──────────────────────────────────
  // Wilaya/commune lookups are needed by any agent working with customers,
  // drivers, or orders. Register under both CUSTOMERS_READ and DELIVERY_READ
  // so the tools appear for either scope — Object.assign in buildToolsForUser
  // deduplicates if both scopes are present.
  {
    requires: [SCOPES.CUSTOMERS_READ],
    build: (db) => pick(getWilayaTools(db), ["listWilayas", "listWilayaCommunes"]),
  },
  {
    requires: [SCOPES.DELIVERY_READ],
    build: (db) => pick(getWilayaTools(db), ["listWilayas", "listWilayaCommunes"]),
  },

  // ─── Stock ────────────────────────────────────────────────────────────────
  // Scope semantics match the REST /api/stock/* routes, which gate reads with
  // products:read and adjustments/thresholds with products:manage. (The
  // stock:read/stock:manage scopes exist in cod-shared but no REST route
  // uses them; MCP now follows the REST family.)
  {
    requires: [SCOPES.PRODUCTS_READ],
    build: (db, _env, props) => pick(getStockTools(db, props), [
      "getStockOverview",
      "getStockAlerts",
      "getProductStockHistory",
    ]),
  },
  {
    requires: [SCOPES.PRODUCTS_MANAGE],
    build: (db, _env, props) => pick(getStockTools(db, props), [
      "adjustProductStock",
      "adjustVariantStock",
      "updateProductStockThreshold",
      "updateVariantStockThreshold",
    ]),
  },

  // ─── Shipping Profiles ────────────────────────────────────────────────────
  {
    requires: [SCOPES.DELIVERY_READ],
    build: (db) => pick(getShippingProfileTools(db), [
      "listShippingProfiles",
      "getShippingProfile",
      "getDefaultShippingRules",
      "listCommuneOverrides",
    ]),
  },
  {
    requires: [SCOPES.DELIVERY_MANAGE],
    build: (db) => pick(getShippingProfileTools(db), [
      "createShippingProfile",
      "updateShippingProfile",
      "deleteShippingProfile",
      "setShippingProfileRules",
      "setShippingCommuneOverride",
      "resetShippingCommuneOverride",
    ]),
  },

  // ─── Reviews ──────────────────────────────────────────────────────────────
  {
    requires: [SCOPES.REVIEWS_READ],
    build: (db, env) => pick(getReviewTools(db, env), ["listReviews"]),
  },
  {
    requires: [SCOPES.REVIEWS_MANAGE],
    build: (db, env) => pick(getReviewTools(db, env), [
      "moderateReview",
      "deleteReview",
    ]),
  },

  // ─── Customer Groups ──────────────────────────────────────────────────────
  {
    requires: [SCOPES.CUSTOMER_GROUPS_READ],
    build: (db) => pick(getCustomerGroupTools(db), [
      "listCustomerGroups",
      "getCustomerGroupDetails",
    ]),
  },
  {
    requires: [SCOPES.CUSTOMER_GROUPS_MANAGE],
    build: (db) => pick(getCustomerGroupTools(db), [
      "createCustomerGroup",
      "updateCustomerGroup",
      "deleteCustomerGroup",
      "addCustomerToGroup",
      "removeCustomerFromGroup",
    ]),
  },

  // ─── Customer Tags ────────────────────────────────────────────────────────
  {
    requires: [SCOPES.CUSTOMER_TAGS_READ],
    build: (db) => pick(getCustomerTagTools(db), [
      "listCustomerTags",
      "getCustomerTagDetails",
    ]),
  },
  {
    requires: [SCOPES.CUSTOMER_TAGS_MANAGE],
    build: (db) => pick(getCustomerTagTools(db), [
      "createCustomerTag",
      "updateCustomerTag",
      "deleteCustomerTag",
      "assignTagToCustomer",
      "unassignTagFromCustomer",
    ]),
  },

  // ─── Orders ───────────────────────────────────────────────────────────────
  {
    requires: [SCOPES.ORDERS_READ],
    build: (db, env, props) => pick(getOrderTools(db, env, props), [
      "listOrders",
      "getOrderDetails",
    ]),
  },
  // A confirmation team member who sees only their own orders reads them the same way; the tools hold them to theirs.
  {
    requires: [SCOPES.ORDERS_READ_ASSIGNED],
    build: (db, env, props) => pick(getOrderTools(db, env, props), [
      "listOrders",
      "getOrderDetails",
    ]),
  },
  {
    requires: [SCOPES.ORDERS_CREATE],
    build: (db, env, props) => pick(getOrderTools(db, env, props), ["createOrder"]),
  },
  {
    requires: [SCOPES.ORDERS_UPDATE],
    build: (db, env, props) => pick(getOrderTools(db, env, props), [
      "updateOrderStatus",
      "recordOrderProductReturn",
      "archiveOrder",
      "unarchiveOrder",
    ]),
  },
  {
    requires: [SCOPES.ORDERS_DELETE],
    build: (db, env, props) => pick(getOrderTools(db, env, props), ["deleteOrder"]),
  },

  // ─── Delivery: an order's shipment ────────────────────────────────────────
  // Acting on a shipment takes the permission of its kind, as on the routes:
  // a carrier's is dispatch work, the store's driver's is assignment work.
  // A report's kind is known only from the shipment, so the tool is offered
  // under both and checks the shipment's kind when it runs.
  {
    requires: [SCOPES.ORDERS_READ],
    build: (db, env, props) => pick(getShipmentTools(db, env, props), ["getShipment"]),
  },
  {
    requires: [SCOPES.ORDERS_READ_ASSIGNED],
    build: (db, env, props) => pick(getShipmentTools(db, env, props), ["getShipment"]),
  },
  {
    requires: [SCOPES.DELIVERY_READ],
    build: (db) => pick(getDeliveryCompanyTools(db), ["listDeliveryCompanies"]),
  },
  {
    requires: [SCOPES.DELIVERY_DISPATCH],
    build: (db, env, props) => pick(getShipmentTools(db, env, props), ["handOffOrderToCarrier", "reportShipmentEvent"]),
  },
  {
    requires: [SCOPES.ORDERS_ASSIGN],
    build: (db, env, props) => pick(getShipmentTools(db, env, props), ["handOffOrderToDriver", "reportShipmentEvent"]),
  },

  // ─── Business Events ──────────────────────────────────────────────────────
  // The Event Log is order history, read like orders. A Consumer and its
  // Deliveries are seen with their owner's permission: Integrations' for
  // webhooks, the Meta App's for Meta conversions — offered under either,
  // each tool lists only what its caller may see.
  {
    requires: [SCOPES.ORDERS_READ],
    build: (db) => pick(getEventTools(db, []), ["listBusinessEvents"]),
  },
  ...consumerOwnerPermissions("read").map((permission) => ({
    requires: [permission],
    build: ((db, _env, props) => pick(getEventTools(db, actorOf(props).scopes), ["listEventConsumers", "listEventDeliveries"])) satisfies ToolFactory,
  })),
];

/** The platform's tools. Extensions' tools join per request, behind the owner's switch (`@/extensions/tools`). */
export const TOOL_REGISTRY: ToolRegistryEntry[] = PLATFORM_TOOLS;

/**
 * Compose the tool map Claude / any MCP client will see for this session.
 * Pure function over `TOOL_REGISTRY` + caller's scopes — safe to call
 * many times; `getDb` returns the same Drizzle wrapper for a given env.
 */
export function buildToolsForUser(env: Env, props: McpProps): Record<string, Tool> {
  const db = getDb(env.DB);
  const out: Record<string, Tool> = {};

  for (const entry of TOOL_REGISTRY) {
    const allowed = entry.requires.every((s) => hasPermission(props.scopes, s));
    if (!allowed) continue;
    Object.assign(out, entry.build(db, env, props));
  }

  return out;
}
