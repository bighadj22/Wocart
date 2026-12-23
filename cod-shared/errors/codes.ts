/**
 * Shared Error Codes and Categories
 * 
 * Centralized error code registry for the COD platform.
 * Used by both backend (cod-server) and frontend (cod-client-astro).
 */

export const ERROR_CODES = {
  // ============================================================================
  // VALIDATION ERRORS (400, 422)
  // ============================================================================
  VALIDATION_FAILED: "VALIDATION_FAILED",
  REQUIRED_FIELD_MISSING: "REQUIRED_FIELD_MISSING",
  INVALID_FORMAT: "INVALID_FORMAT",
  VALUE_OUT_OF_RANGE: "VALUE_OUT_OF_RANGE",
  INVALID_UUID: "INVALID_UUID",
  INVALID_EMAIL_FORMAT: "INVALID_EMAIL_FORMAT",
  INVALID_PHONE_FORMAT: "INVALID_PHONE_FORMAT",
  
  // ============================================================================
  // AUTHENTICATION ERRORS (401, 403)
  // ============================================================================
  MISSING_API_KEY: "MISSING_API_KEY",
  INVALID_API_KEY: "INVALID_API_KEY",
  AUTHENTICATION_FAILED: "AUTHENTICATION_FAILED",
  USER_INACTIVE: "USER_INACTIVE",
  PERMISSION_DENIED: "PERMISSION_DENIED",
  SESSION_EXPIRED: "SESSION_EXPIRED",
  UNAUTHORIZED: "UNAUTHORIZED",
  SIGN_IN_NOT_FORWARDED: "SIGN_IN_NOT_FORWARDED",
  SIGN_IN_NOT_CONFIGURED: "SIGN_IN_NOT_CONFIGURED",
  
  // ============================================================================
  // BUSINESS LOGIC ERRORS - GENERAL (404, 409, 422)
  // ============================================================================
  ENTITY_NOT_FOUND: "ENTITY_NOT_FOUND",
  DUPLICATE_ENTITY: "DUPLICATE_ENTITY",

  // ============================================================================
  // BUSINESS LOGIC ERRORS - MCP MANAGEMENT
  // ============================================================================
  MCP_CONNECTION_NOT_FOUND: "MCP_CONNECTION_NOT_FOUND",
  MCP_CLIENT_NOT_FOUND: "MCP_CLIENT_NOT_FOUND",

  // ============================================================================
  // BUSINESS LOGIC ERRORS - CUSTOMERS
  // ============================================================================
  CUSTOMER_NOT_FOUND: "CUSTOMER_NOT_FOUND",
  CUSTOMER_HAS_ORDERS: "CUSTOMER_HAS_ORDERS",
  DUPLICATE_PHONE: "DUPLICATE_PHONE",
  
  // ============================================================================
  // BUSINESS EVENTS
  // ============================================================================
  BUSINESS_EVENT_NOT_FOUND: "BUSINESS_EVENT_NOT_FOUND",
  EVENT_CONSUMER_NOT_FOUND: "EVENT_CONSUMER_NOT_FOUND",
  EVENT_DELIVERY_NOT_FOUND: "EVENT_DELIVERY_NOT_FOUND",
  /** A disabled Consumer receives nothing: start it again before replaying to it. */
  EVENT_CONSUMER_DISABLED: "EVENT_CONSUMER_DISABLED",
  /** The Delivery is already on its way. */
  EVENT_DELIVERY_ALREADY_DUE: "EVENT_DELIVERY_ALREADY_DUE",
  /** A built-in Consumer is kept by its App: it can be started and stopped, nothing more. */
  EVENT_CONSUMER_BUILT_IN: "EVENT_CONSUMER_BUILT_IN",
  /** The store has as many webhook Consumers as it may. */
  EVENT_CONSUMER_LIMIT_REACHED: "EVENT_CONSUMER_LIMIT_REACHED",

  // ============================================================================
  // NOTIFICATIONS
  // ============================================================================
  /** The member has notifications on for as many devices as they may. */
  PUSH_DEVICE_LIMIT_REACHED: "PUSH_DEVICE_LIMIT_REACHED",

  // ============================================================================
  // TELEGRAM APP
  // ============================================================================
  /** Telegram does not know the token as a bot's, or it is not shaped like one. */
  TELEGRAM_TOKEN_REFUSED: "TELEGRAM_TOKEN_REFUSED",
  /** No bot is saved yet. */
  TELEGRAM_NOT_SET_UP: "TELEGRAM_NOT_SET_UP",
  /** The bot is saved, but no chat has pressed Start on a pairing link yet. */
  TELEGRAM_NOT_CONNECTED: "TELEGRAM_NOT_CONNECTED",
  /** Telegram only sends updates to https: the server's public URL (`TELEGRAM_UPDATES_ORIGIN`, else `WORKER_SELF_URL`) is not one. */
  TELEGRAM_NEEDS_PUBLIC_URL: "TELEGRAM_NEEDS_PUBLIC_URL",
  /** Telegram refused the call for good: what it said is in the error. */
  TELEGRAM_REFUSED: "TELEGRAM_REFUSED",

  // ============================================================================
  // BUSINESS LOGIC ERRORS - ORDERS
  // ============================================================================
  ORDER_NOT_FOUND: "ORDER_NOT_FOUND",
  INVALID_STATUS_TRANSITION: "INVALID_STATUS_TRANSITION",
  ORDER_NOT_READY_FOR_HANDOFF: "ORDER_NOT_READY_FOR_HANDOFF",
  /** Units refused at the door are recorded on a delivered order only. */
  ORDER_NOT_DELIVERED: "ORDER_NOT_DELIVERED",
  ORDER_HAS_SHIPMENT: "ORDER_HAS_SHIPMENT",
  ORDER_NOT_FINISHED: "ORDER_NOT_FINISHED",
  ORDER_CHANGED: "ORDER_CHANGED",
  /** A gift, or a line whose product was removed, can be kept or removed, never changed. */
  ORDER_LINE_LOCKED: "ORDER_LINE_LOCKED",
  /** A product sold by variant: its line names one of its active variants. */
  VARIANT_REQUIRED: "VARIANT_REQUIRED",
  /** A checkout key already placed an order for another phone: it is never merged into it. */
  CHECKOUT_KEY_IN_USE: "CHECKOUT_KEY_IN_USE",
  ABANDONED_ORDER_NOT_FOUND: "ABANDONED_ORDER_NOT_FOUND",
  /** The abandoned checkout already became an order; the context names it when it is known. */
  CHECKOUT_ALREADY_ORDERED: "CHECKOUT_ALREADY_ORDERED",
  /** An abandoned checkout is followed up by an active member who holds `abandoned_orders:manage`. */
  CANNOT_FOLLOW_UP: "CANNOT_FOLLOW_UP",
  MISSING_WILAYA_COMMUNE: "MISSING_WILAYA_COMMUNE",
  MISSING_STATION_CODE: "MISSING_STATION_CODE",
  MISSING_ADDRESS: "MISSING_ADDRESS",
  /** The delivery company's list of places has never been read, so no parcel can be addressed to it yet. */
  CARRIER_PLACES_NOT_READ: "CARRIER_PLACES_NOT_READ",
  /** The delivery company's places were read, but it gives no price for any of them: there is nothing to build a profile from. */
  CARRIER_RATES_MISSING: "CARRIER_RATES_MISSING",
  /** The delivery company does not deliver to the order's commune (or not to the door there). */
  PLACE_NOT_SERVED: "PLACE_NOT_SERVED",
  INSUFFICIENT_STOCK: "INSUFFICIENT_STOCK",

  // ============================================================================
  // BUSINESS LOGIC ERRORS - ONLINE PAYMENTS
  // ============================================================================
  /** The Payment Method is off, does not take this total, or is not for this order (`reason`: `off`, `amount`, `cash_only`; `online_only` for cash on delivery). */
  PAYMENT_METHOD_UNAVAILABLE: "PAYMENT_METHOD_UNAVAILABLE",
  /** The provider opened no payment: nothing was kept, and the shopper can pay in cash. */
  PAYMENT_PROVIDER_FAILED: "PAYMENT_PROVIDER_FAILED",
  /** The provider refuses the key. */
  PAYMENT_KEY_REFUSED: "PAYMENT_KEY_REFUSED",
  /** The order was made, or given up: there is nothing to pay any more. */
  PAYMENT_NOT_WAITING: "PAYMENT_NOT_WAITING",
  /** One order at a time waits for a phone's payment. */
  PAYMENT_ALREADY_WAITING: "PAYMENT_ALREADY_WAITING",
  /** Cash on delivery and online payment cannot both be off: nobody could order. */
  NO_WAY_TO_PAY: "NO_WAY_TO_PAY",
  /** The store's theme knows no way to order but cash on delivery. */
  STOREFRONT_TAKES_CASH_ONLY: "STOREFRONT_TAKES_CASH_ONLY",
  /** The store's site did not say whether its theme can take orders without cash on delivery. */
  STOREFRONT_NOT_CHECKED: "STOREFRONT_NOT_CHECKED",
  /** A provider's key cannot change, nor go, while shoppers are paying with it. */
  PAYMENTS_WAITING: "PAYMENTS_WAITING",
  /** Only money received can be recorded as given back. */
  PAYMENT_NOT_REFUNDABLE: "PAYMENT_NOT_REFUNDABLE",
  /** More than what is left of the payment. */
  REFUND_TOO_MUCH: "REFUND_TOO_MUCH",

  // ============================================================================
  // BUSINESS LOGIC ERRORS - LANDING PAGES
  // ============================================================================
  LANDING_PAGE_HAS_ORDERS: "LANDING_PAGE_HAS_ORDERS",

  // ============================================================================
  // BUSINESS LOGIC ERRORS - STORE PAGES
  // ============================================================================
  /** A legal page (terms/privacy/refund/shipping) can be unpublished but never deleted. */
  STORE_PAGE_CANNOT_DELETE_LEGAL: "STORE_PAGE_CANNOT_DELETE_LEGAL",
  /** "Reset to template" requested on a custom page, which has no template. */
  STORE_PAGE_NOT_LEGAL: "STORE_PAGE_NOT_LEGAL",

  // ============================================================================
  // BUSINESS LOGIC ERRORS - PRODUCTS
  // ============================================================================
  PRODUCT_NOT_FOUND: "PRODUCT_NOT_FOUND",
  DUPLICATE_SKU: "DUPLICATE_SKU",
  VARIANT_NOT_FOUND: "VARIANT_NOT_FOUND",
  VARIANT_HAS_ORDERS: "VARIANT_HAS_ORDERS",
  
  // ============================================================================
  // BUSINESS LOGIC ERRORS - DRIVERS
  // ============================================================================
  DRIVER_NOT_FOUND: "DRIVER_NOT_FOUND",
  DRIVER_HAS_ACTIVE_ORDERS: "DRIVER_HAS_ACTIVE_ORDERS",
  DRIVER_HAS_SHIPMENTS: "DRIVER_HAS_SHIPMENTS",
  DRIVER_UNAVAILABLE: "DRIVER_UNAVAILABLE",
  DRIVER_COMPENSATION_NOT_FOUND: "DRIVER_COMPENSATION_NOT_FOUND",
  PAYMENT_ALREADY_SETTLED: "PAYMENT_ALREADY_SETTLED",
  SHIPMENT_NOT_SETTLEABLE: "SHIPMENT_NOT_SETTLEABLE",
  
  // ============================================================================
  // BUSINESS LOGIC ERRORS - DELIVERY COMPANIES
  // ============================================================================
  COMPANY_NOT_FOUND: "COMPANY_NOT_FOUND",
  COMPANY_INACTIVE: "COMPANY_INACTIVE",
  COMPANY_HAS_ACTIVE_SHIPMENTS: "COMPANY_HAS_ACTIVE_SHIPMENTS",
  COMPANY_HAS_SHIPMENTS: "COMPANY_HAS_SHIPMENTS",
  PROVIDER_NOT_SUPPORTED: "PROVIDER_NOT_SUPPORTED",
  MISSING_API_CREDENTIALS: "MISSING_API_CREDENTIALS",
  SHIPMENT_CREATION_FAILED: "SHIPMENT_CREATION_FAILED",
  SHIPMENT_VALIDATION_FAILED: "SHIPMENT_VALIDATION_FAILED",
  SHIPMENT_UPDATE_FAILED: "SHIPMENT_UPDATE_FAILED",
  SHIPMENT_CANCEL_FAILED: "SHIPMENT_CANCEL_FAILED",
  SHIPMENT_NOT_FOUND: "SHIPMENT_NOT_FOUND",
  SHIPMENT_CLOSED: "SHIPMENT_CLOSED",
  SHIPMENT_NOT_VOIDABLE: "SHIPMENT_NOT_VOIDABLE",
  SHIPMENT_REPORT_NOT_ALLOWED: "SHIPMENT_REPORT_NOT_ALLOWED",
  SHIPMENT_HANDOFF_PENDING: "SHIPMENT_HANDOFF_PENDING",
  SHIPMENT_ACTION_NOT_AVAILABLE: "SHIPMENT_ACTION_NOT_AVAILABLE",
  OPERATION_NOT_SUPPORTED: "OPERATION_NOT_SUPPORTED",
  CARRIER_REJECTED: "CARRIER_REJECTED",
  /** The carrier refused the amount to collect: under its minimum for that destination (`context.minimum` in DZD, when the carrier says it). */
  CARRIER_AMOUNT_BELOW_MINIMUM: "CARRIER_AMOUNT_BELOW_MINIMUM",
  /** The carrier has stopped taking new parcels from this account; parcels already handed over can still be followed and printed. */
  CARRIER_ACCOUNT_BLOCKED: "CARRIER_ACCOUNT_BLOCKED",
  CARRIER_AUTH_FAILED: "CARRIER_AUTH_FAILED",
  CARRIER_RATE_LIMITED: "CARRIER_RATE_LIMITED",
  CARRIER_UNAVAILABLE: "CARRIER_UNAVAILABLE",
  CARRIER_OUTCOME_UNKNOWN: "CARRIER_OUTCOME_UNKNOWN",
  CARRIER_MISCONFIGURED: "CARRIER_MISCONFIGURED",
  /** A carrier sends webhooks only to a public https address: this server's (`CARRIER_WEBHOOKS_ORIGIN`, else `WORKER_SELF_URL`) is not one. */
  CARRIER_WEBHOOK_NEEDS_PUBLIC_URL: "CARRIER_WEBHOOK_NEEDS_PUBLIC_URL",
  /** The carrier account's one webhook already goes to another address; replacing it needs the merchant's say. */
  CARRIER_WEBHOOK_TAKEN: "CARRIER_WEBHOOK_TAKEN",

  // ============================================================================
  // BUSINESS LOGIC ERRORS - STOREFRONT OTP VERIFICATION (dzverify)
  // ============================================================================
  /** Store OTP verification is not enabled for this store. */
  OTP_NOT_ENABLED: "OTP_NOT_ENABLED",
  /** Order submission carried no OTP token while verification is enabled. */
  OTP_VERIFICATION_REQUIRED: "OTP_VERIFICATION_REQUIRED",
  /** OTP token failed signature/expiry verification. */
  OTP_TOKEN_INVALID: "OTP_TOKEN_INVALID",
  /** OTP token phone does not match the order phone (normalized E.164). */
  OTP_PHONE_MISMATCH: "OTP_PHONE_MISMATCH",
  /** dzverify balance too low — send failed (order proceeds unverified via bypass). */
  OTP_QUOTA_EXHAUSTED: "OTP_QUOTA_EXHAUSTED",
  /** dzverify rate limit hit — retry after the window in context. */
  OTP_RATE_LIMITED: "OTP_RATE_LIMITED",

  // ============================================================================
  // BUSINESS LOGIC ERRORS - STOREFRONT TURNSTILE (checkout bot protection)
  // ============================================================================
  /** Order submission carried no Turnstile token while Turnstile is enabled. */
  TURNSTILE_VERIFICATION_REQUIRED: "TURNSTILE_VERIFICATION_REQUIRED",
  /** Turnstile token failed siteverify (invalid, expired, or already redeemed). */
  TURNSTILE_TOKEN_INVALID: "TURNSTILE_TOKEN_INVALID",

  // ============================================================================
  // BUSINESS LOGIC ERRORS - STOCK
  // ============================================================================
  STOCK_RECORD_NOT_FOUND: "STOCK_RECORD_NOT_FOUND",
  NEGATIVE_STOCK_NOT_ALLOWED: "NEGATIVE_STOCK_NOT_ALLOWED",
  
  // ============================================================================
  // BUSINESS LOGIC ERRORS - CUSTOMER GROUPS
  // ============================================================================
  GROUP_NOT_FOUND: "GROUP_NOT_FOUND",
  GROUP_HAS_MEMBERS: "GROUP_HAS_MEMBERS",
  DUPLICATE_GROUP_NAME: "DUPLICATE_GROUP_NAME",
  
  // ============================================================================
  // BUSINESS LOGIC ERRORS - CUSTOMER TAGS
  // ============================================================================
  TAG_NOT_FOUND: "TAG_NOT_FOUND",
  TAG_HAS_ASSIGNMENTS: "TAG_HAS_ASSIGNMENTS",
  DUPLICATE_TAG_NAME: "DUPLICATE_TAG_NAME",
  
  // ============================================================================
  // BUSINESS LOGIC ERRORS - USERS
  // ============================================================================
  USER_NOT_FOUND: "USER_NOT_FOUND",
  DUPLICATE_EMAIL: "DUPLICATE_EMAIL",
  INVALID_ROLE: "INVALID_ROLE",
  /** An admin cannot turn off their own account or take away their own admin access. */
  OWN_ACCOUNT: "OWN_ACCOUNT",
  /** The store must keep at least one active admin. */
  LAST_ADMIN: "LAST_ADMIN",

  // ============================================================================
  // BUSINESS LOGIC ERRORS - CONFIRMATION TEAM
  // ============================================================================
  /** The member is already on the confirmation team. */
  ALREADY_TEAM_MEMBER: "ALREADY_TEAM_MEMBER",
  /** The person is not on the confirmation team. */
  NOT_TEAM_MEMBER: "NOT_TEAM_MEMBER",
  /** The member cannot see orders, so they cannot be given one. */
  NO_ORDER_ACCESS: "NO_ORDER_ACCESS",
  /** A callback is set only on an order still waiting: new, or the customer not reached. */
  ORDER_NOT_WAITING: "ORDER_NOT_WAITING",
  /** That pay rate does not exist. */
  PAY_RATE_NOT_FOUND: "PAY_RATE_NOT_FOUND",

  // ============================================================================
  // BUSINESS LOGIC ERRORS - THE STORE'S COSTS
  // ============================================================================
  /** That cost does not exist. */
  COST_NOT_FOUND: "COST_NOT_FOUND",
  /** That exchange rate does not exist. */
  EXCHANGE_RATE_NOT_FOUND: "EXCHANGE_RATE_NOT_FOUND",
  /** A cost with earlier amounts cannot become a one-time cost, nor stop being one. */
  COST_HAS_HISTORY: "COST_HAS_HISTORY",
  /** A cost's days must fit: it stops on or after it starts, and a change applies from today at the latest, while it runs. */
  COST_DATES_INVALID: "COST_DATES_INVALID",
  /** The cost was changed or deleted by someone else since it was read: nothing was written. */
  COST_CHANGED: "COST_CHANGED",

  // ============================================================================
  // BUSINESS LOGIC ERRORS - ADS REPORTING
  // ============================================================================
  /** Meta refused the token: expired, revoked, or not a token. */
  ADS_TOKEN_REFUSED: "ADS_TOKEN_REFUSED",
  /** Meta accepts the token, but it may not read ads (`ads_read`). */
  ADS_TOKEN_CANNOT_READ: "ADS_TOKEN_CANNOT_READ",
  /** Meta did not answer, or asked to wait: try again in a few minutes. */
  ADS_PLATFORM_UNAVAILABLE: "ADS_PLATFORM_UNAVAILABLE",
  /** That connection does not exist. */
  ADS_CONNECTION_NOT_FOUND: "ADS_CONNECTION_NOT_FOUND",
  /** That ad account is not one any connection has seen. */
  ADS_ACCOUNT_NOT_FOUND: "ADS_ACCOUNT_NOT_FOUND",
  /** The ad account's connection was removed: connect a token that sees it first. */
  ADS_ACCOUNT_NOT_CONNECTED: "ADS_ACCOUNT_NOT_CONNECTED",
  /** The ad account was synced moments ago. */
  ADS_SYNC_TOO_SOON: "ADS_SYNC_TOO_SOON",
  
  // ============================================================================
  // BUSINESS LOGIC ERRORS - OFFERS
  // ============================================================================
  OFFER_NOT_FOUND: "OFFER_NOT_FOUND",
  OFFER_EXPIRED: "OFFER_EXPIRED",
  OFFER_NOT_ACTIVE: "OFFER_NOT_ACTIVE",
  /** The offer the write would leave is incoherent: a gift with no gift, tiers out of bounds, a schedule ending before it starts, a variant of another product. */
  INVALID_OFFER: "INVALID_OFFER",
  /** Quantity pricing scheduled beside another live offer for the same product: a product gets one offer per order. */
  OFFER_CONFLICT: "OFFER_CONFLICT",
  /** The offer was switched off because a variant it was locked to was removed: switching it on needs its variants chosen again (`triggerVariantId`, and `rewardVariantId` for Buy X Get Y; null is "any variant"). */
  OFFER_VARIANT_REMOVED: "OFFER_VARIANT_REMOVED",

  // ============================================================================
  // BUSINESS LOGIC ERRORS - COUPONS
  // ============================================================================
  /** The coupon the write would leave is incoherent, or names a product, collection, customer or group that does not exist. */
  INVALID_COUPON: "INVALID_COUPON",
  /** Another coupon already has this code. */
  COUPON_CODE_TAKEN: "COUPON_CODE_TAKEN",
  /** The code the order carries does not apply to it; `reason` says why (`CouponRefusal`), with `shortBy` or `startsAt` when there is one. */
  COUPON_NOT_APPLICABLE: "COUPON_NOT_APPLICABLE",
  ORDER_RULE_NOT_FOUND: "ORDER_RULE_NOT_FOUND",
  ORDER_RULE_LIMIT_REACHED: "ORDER_RULE_LIMIT_REACHED",
  BLOCK_LIST_ENTRY_NOT_FOUND: "BLOCK_LIST_ENTRY_NOT_FOUND",
  BLOCK_LIST_LIMIT_REACHED: "BLOCK_LIST_LIMIT_REACHED",
  SPAM_ORDER_NOT_FOUND: "SPAM_ORDER_NOT_FOUND",
  SPAM_ORDER_ALREADY_RESCUED: "SPAM_ORDER_ALREADY_RESCUED",
  
  // ============================================================================
  // BUSINESS LOGIC ERRORS - REVIEWS
  // ============================================================================
  REVIEW_NOT_FOUND: "REVIEW_NOT_FOUND",
  ORDER_ALREADY_REVIEWED: "ORDER_ALREADY_REVIEWED",
  /** The product is not one the order may review: never in it, refused at the door, or no longer in the catalog. */
  PRODUCT_NOT_IN_ORDER: "PRODUCT_NOT_IN_ORDER",
  /** The store turned reviews off. */
  REVIEWS_DISABLED: "REVIEWS_DISABLED",
  /** The order has not reached its customer yet; it can be reviewed once delivered. */
  REVIEW_ORDER_NOT_DELIVERED: "REVIEW_ORDER_NOT_DELIVERED",
  /** Too many attempts for one order in a short time. */
  REVIEW_RATE_LIMITED: "REVIEW_RATE_LIMITED",
  /** Too many order look-ups for one order, or from one shopper, in a short time. */
  ORDER_LOOKUP_RATE_LIMITED: "ORDER_LOOKUP_RATE_LIMITED",
  /** The upload grant is missing, altered, for another order, or past its end. */
  REVIEW_UPLOAD_GRANT_INVALID: "REVIEW_UPLOAD_GRANT_INVALID",
  /** A named upload was never received, or was already cleaned away. */
  REVIEW_UPLOAD_NOT_FOUND: "REVIEW_UPLOAD_NOT_FOUND",
  /** More photos than the store allows, a second voice note, or a kind the store does not take. */
  REVIEW_MEDIA_LIMIT: "REVIEW_MEDIA_LIMIT",
  
  // ============================================================================
  // BUSINESS LOGIC ERRORS - SHIPPING PROFILES
  // ============================================================================
  PROFILE_NOT_FOUND: "PROFILE_NOT_FOUND",
  PROFILE_IN_USE: "PROFILE_IN_USE",
  DELIVERY_NOT_AVAILABLE: "DELIVERY_NOT_AVAILABLE",
  SHIPPING_PROFILE_NOT_FOUND: "SHIPPING_PROFILE_NOT_FOUND",
  SHIPPING_RULE_NOT_FOUND: "SHIPPING_RULE_NOT_FOUND",
  COMMUNE_OVERRIDE_NOT_FOUND: "COMMUNE_OVERRIDE_NOT_FOUND",
  DEFAULT_PROFILE_REQUIRED: "DEFAULT_PROFILE_REQUIRED",
  DUPLICATE_WILAYA_RULE: "DUPLICATE_WILAYA_RULE",
  
  // ============================================================================
  // BUSINESS LOGIC ERRORS - COLLECTIONS
  // ============================================================================
  COLLECTION_NOT_FOUND: "COLLECTION_NOT_FOUND",
  /** Another collection of the store already has this handle. */
  DUPLICATE_COLLECTION_HANDLE: "DUPLICATE_COLLECTION_HANDLE",
  /** Too many products, one product twice, or a product that does not exist. */
  INVALID_COLLECTION_PRODUCTS: "INVALID_COLLECTION_PRODUCTS",

  // ============================================================================
  // BUSINESS LOGIC ERRORS - NAVIGATION MENUS
  // ============================================================================
  MENU_NOT_FOUND: "MENU_NOT_FOUND",
  /** Another menu of the store already has this handle. */
  DUPLICATE_MENU_HANDLE: "DUPLICATE_MENU_HANDLE",
  /** Items nested deeper than a menu allows, or more items than it holds, or one item twice. */
  INVALID_MENU_ITEMS: "INVALID_MENU_ITEMS",
  
  // ============================================================================
  // BUSINESS LOGIC ERRORS - PRODUCT GROUPS
  // ============================================================================
  PRODUCT_GROUP_NOT_FOUND: "PRODUCT_GROUP_NOT_FOUND",
  PRODUCT_GROUP_HAS_PRODUCTS: "PRODUCT_GROUP_HAS_PRODUCTS",
  
  // ============================================================================
  // BUSINESS LOGIC ERRORS - WILAYAS
  // ============================================================================
  WILAYA_NOT_FOUND: "WILAYA_NOT_FOUND",
  COMMUNE_NOT_FOUND: "COMMUNE_NOT_FOUND",
  
  // ============================================================================
  // BUSINESS LOGIC ERRORS - STORES
  // ============================================================================
  STORE_NOT_FOUND: "STORE_NOT_FOUND",
  
  // ============================================================================
  // BUSINESS LOGIC ERRORS - IMAGES
  // ============================================================================
  IMAGE_NOT_FOUND: "IMAGE_NOT_FOUND",
  INVALID_FILE_TYPE: "INVALID_FILE_TYPE",
  FILE_TOO_LARGE: "FILE_TOO_LARGE",

  // ============================================================================
  // MEDIA (ADR 0021)
  // ============================================================================
  MEDIA_NOT_CONFIGURED: "MEDIA_NOT_CONFIGURED",
  MEDIA_NOT_FOUND: "MEDIA_NOT_FOUND",
  MEDIA_KEY_INVALID: "MEDIA_KEY_INVALID",
  MEDIA_NOT_READY: "MEDIA_NOT_READY",
  /** The merchant has no folder with this id: another member may have deleted it. */
  MEDIA_FOLDER_NOT_FOUND: "MEDIA_FOLDER_NOT_FOUND",
  /** Another folder has this name, whatever its case. */
  MEDIA_FOLDER_NAME_TAKEN: "MEDIA_FOLDER_NAME_TAKEN",
  MEDIA_FOLDER_LIMIT_REACHED: "MEDIA_FOLDER_LIMIT_REACHED",
  MEDIA_UPLOAD_UNKNOWN: "MEDIA_UPLOAD_UNKNOWN",
  MEDIA_UPLOAD_MISSING: "MEDIA_UPLOAD_MISSING",
  MEDIA_UPLOAD_MISMATCH: "MEDIA_UPLOAD_MISMATCH",
  MEDIA_HOST_REFUSED: "MEDIA_HOST_REFUSED",
  MEDIA_HOST_UNAVAILABLE: "MEDIA_HOST_UNAVAILABLE",
  
  // ============================================================================
  // BUSINESS LOGIC ERRORS - WEBHOOKS
  // ============================================================================
  INVALID_WEBHOOK_PAYLOAD: "INVALID_WEBHOOK_PAYLOAD",
  WEBHOOK_PROCESSING_FAILED: "WEBHOOK_PROCESSING_FAILED",
  
  // ============================================================================
  // BUSINESS LOGIC ERRORS - PAYMENTS
  // ============================================================================
  PAYMENT_NOT_FOUND: "PAYMENT_NOT_FOUND",
  
  // ============================================================================
  // EXTENSIONS
  // ============================================================================
  EXTENSION_FAILED: "EXTENSION_FAILED",
  EXTENSION_NOT_FOUND: "EXTENSION_NOT_FOUND",
  /** The extension's MCP tools are not the ones the owner was shown: read them again before turning them on. */
  EXTENSION_TOOLS_CHANGED: "EXTENSION_TOOLS_CHANGED",
  /** The store's owner has the extension off, or has not turned it on. */
  EXTENSION_OFF: "EXTENSION_OFF",
  /** The extension must be off for this. */
  EXTENSION_ON: "EXTENSION_ON",
  /** The platform could not prepare the extension's data; the message says why. */
  EXTENSION_NOT_READY: "EXTENSION_NOT_READY",
  /** What the extension asks for is not what the owner was shown: read it again before turning it on. */
  EXTENSION_ACCESS_CHANGED: "EXTENSION_ACCESS_CHANGED",
  /** A secret the extension declares is not set on this store. */
  EXTENSION_NOT_CONFIGURED: "EXTENSION_NOT_CONFIGURED",
  /** The extension has no storefront block or action by this name. */
  EXTENSION_BLOCK_NOT_FOUND: "EXTENSION_BLOCK_NOT_FOUND",
  /** This shopper used a storefront block's form too often. */
  EXTENSION_RATE_LIMITED: "EXTENSION_RATE_LIMITED",
  EXTENSION_REQUEST_TOO_LARGE: "EXTENSION_REQUEST_TOO_LARGE",
  EXTENSION_UNSUPPORTED_BODY: "EXTENSION_UNSUPPORTED_BODY",
  EXTENSION_INVALID_JSON: "EXTENSION_INVALID_JSON",
  EXTENSION_UNDECLARED_COLLECTION: "EXTENSION_UNDECLARED_COLLECTION",
  EXTENSION_UNINDEXED_QUERY: "EXTENSION_UNINDEXED_QUERY",
  EXTENSION_INVALID_QUERY: "EXTENSION_INVALID_QUERY",
  EXTENSION_INVALID_CURSOR: "EXTENSION_INVALID_CURSOR",
  EXTENSION_INVALID_ID: "EXTENSION_INVALID_ID",
  EXTENSION_INVALID_REVISION: "EXTENSION_INVALID_REVISION",
  EXTENSION_INVALID_DATA: "EXTENSION_INVALID_DATA",
  EXTENSION_TOO_LARGE: "EXTENSION_TOO_LARGE",
  EXTENSION_TOO_MANY: "EXTENSION_TOO_MANY",
  EXTENSION_UNIQUE: "EXTENSION_UNIQUE",
  EXTENSION_INDEX_FAILED: "EXTENSION_INDEX_FAILED",
  EXTENSION_INDEX_MISSING: "EXTENSION_INDEX_MISSING",

  // ============================================================================
  // SYSTEM ERRORS (500, 502, 503)
  // ============================================================================
  INTERNAL_SERVER_ERROR: "INTERNAL_SERVER_ERROR",
  DATABASE_ERROR: "DATABASE_ERROR",
  EXTERNAL_API_FAILURE: "EXTERNAL_API_FAILURE",
  NETWORK_TIMEOUT: "NETWORK_TIMEOUT",
  SERVICE_UNAVAILABLE: "SERVICE_UNAVAILABLE",
} as const;

export type ErrorCode = typeof ERROR_CODES[keyof typeof ERROR_CODES];

export const ERROR_CATEGORIES = {
  VALIDATION: "VALIDATION",
  AUTHENTICATION: "AUTHENTICATION",
  BUSINESS_LOGIC: "BUSINESS_LOGIC",
  SYSTEM: "SYSTEM",
} as const;

export type ErrorCategory = typeof ERROR_CATEGORIES[keyof typeof ERROR_CATEGORIES];
