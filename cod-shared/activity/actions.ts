/**
 * The Activity Log's vocabulary: every action a member can be recorded doing,
 * and every kind of thing they do it to. The server writes from it, the log
 * is filtered by its areas, and the dashboard has a text for each action (a
 * test refuses one without).
 */

export const ACTIONS = {
  // Orders
  ORDER_CREATED:           "order.created",
  ORDER_UPDATED:           "order.updated",
  ORDER_STATUS_CHANGED:    "order.status_changed",
  ORDER_DRIVER_ASSIGNED:   "order.driver_assigned",
  ORDER_DISPATCHED:        "order.dispatched",
  ORDER_PRODUCT_RETURNED:  "order.product_returned",
  ORDER_DELETED:           "order.deleted",
  ORDER_ARCHIVED:          "order.archived",
  ORDER_UNARCHIVED:        "order.unarchived",
  ORDER_CALLBACK_SET:      "order.callback_set",
  ORDER_ASSIGNED:          "order.assigned",
  ORDER_EXPORTED:          "order.exported",
  ORDER_REFUND_RECORDED:   "order.refund_recorded",

  // Abandoned checkouts
  CHECKOUT_CONTACTED:      "abandoned_order.contacted",
  CHECKOUT_ASSIGNED:       "abandoned_order.assigned",
  CHECKOUT_STATUS_CHANGED: "abandoned_order.status_changed",
  CHECKOUT_DELETED:        "abandoned_order.deleted",

  // Confirmation team
  TEAM_MEMBER_ADDED:       "team.member_added",
  TEAM_MEMBER_REMOVED:     "team.member_removed",
  TEAM_RECEIVING_CHANGED:  "team.receiving_changed",
  TEAM_SETTINGS_UPDATED:   "team.settings_updated",
  TEAM_PAY_SET:            "team.pay_set",
  TEAM_PAY_REMOVED:        "team.pay_removed",
  FINANCE_COST_ADDED:      "finance.cost_added",
  FINANCE_COST_CHANGED:    "finance.cost_changed",
  FINANCE_COST_REMOVED:    "finance.cost_removed",
  FINANCE_RATE_SET:        "finance.rate_set",
  FINANCE_RATE_REMOVED:    "finance.rate_removed",

  // Ads reporting
  ADS_CONNECTED:           "ads.connected",
  ADS_TOKEN_REPLACED:      "ads.token_replaced",
  ADS_DISCONNECTED:        "ads.disconnected",
  ADS_ACCOUNT_FOLLOWED:    "ads.account_followed",
  ADS_ACCOUNT_UNFOLLOWED:  "ads.account_unfollowed",
  ADS_REAL_COST_SET:       "ads.real_cost_set",
  ADS_REAL_COST_REMOVED:   "ads.real_cost_removed",

  // Shipments
  SHIPMENT_VOIDED:         "shipment.voided",
  SHIPMENT_RELEASED:       "shipment.released",
  SHIPMENT_VALIDATED:      "shipment.validated",
  SHIPMENT_UPDATED:        "shipment.updated",
  SHIPMENT_REPORTED:       "shipment.reported",
  SHIPMENT_RETURN_ASKED:   "shipment.return_asked",
  SHIPMENT_ATTEMPT_ASKED:  "shipment.attempt_asked",
  SHIPMENT_RETURN_CONFIRMED: "shipment.return_confirmed",

  // Customers
  CUSTOMER_CREATED:        "customer.created",
  CUSTOMER_UPDATED:        "customer.updated",
  CUSTOMER_DELETED:        "customer.deleted",
  CUSTOMER_EXPORTED:       "customer.exported",

  // Customer Groups
  CUSTOMER_GROUP_CREATED:        "customer_group.created",
  CUSTOMER_GROUP_UPDATED:        "customer_group.updated",
  CUSTOMER_GROUP_DELETED:        "customer_group.deleted",
  CUSTOMER_GROUP_MEMBER_ADDED:   "customer_group.member_added",
  CUSTOMER_GROUP_MEMBER_REMOVED: "customer_group.member_removed",

  // Customer Tags
  CUSTOMER_TAG_CREATED:          "customer_tag.created",
  CUSTOMER_TAG_UPDATED:          "customer_tag.updated",
  CUSTOMER_TAG_DELETED:          "customer_tag.deleted",
  CUSTOMER_TAG_ASSIGNED:         "customer_tag.assigned",
  CUSTOMER_TAG_UNASSIGNED:       "customer_tag.unassigned",

  // Drivers
  DRIVER_CREATED:          "driver.created",
  DRIVER_UPDATED:          "driver.updated",
  DRIVER_STATUS_CHANGED:   "driver.status_changed",
  DRIVER_DELETED:          "driver.deleted",
  DRIVER_PAID:             "driver.paid",

  // Delivery companies, and what delivery costs the shopper
  COMPANY_CREATED:         "delivery_company.created",
  COMPANY_UPDATED:         "delivery_company.updated",
  COMPANY_DELETED:         "delivery_company.deleted",
  SHIPPING_PROFILE_CREATED: "shipping_profile.created",
  SHIPPING_PROFILE_UPDATED: "shipping_profile.updated",
  SHIPPING_PROFILE_DELETED: "shipping_profile.deleted",
  SHIPPING_PRICES_SAVED:   "shipping_profile.prices_saved",

  // Products
  PRODUCT_CREATED:         "product.created",
  PRODUCT_UPDATED:         "product.updated",
  PRODUCT_STATUS_CHANGED:  "product.status_changed",
  PRODUCT_DELETED:         "product.deleted",
  PRODUCT_VARIANTS_SAVED:  "product.variants_saved",
  PRODUCT_GROUP_CREATED:   "product_group.created",
  PRODUCT_GROUP_UPDATED:   "product_group.updated",
  PRODUCT_GROUP_DELETED:   "product_group.deleted",

  // Offers and coupons
  OFFER_CREATED:           "offer.created",
  OFFER_UPDATED:           "offer.updated",
  OFFER_DELETED:           "offer.deleted",
  COUPON_CREATED:          "coupon.created",
  COUPON_UPDATED:          "coupon.updated",
  COUPON_DELETED:          "coupon.deleted",

  // Landing Pages
  LANDING_PAGE_CREATED:    "landing_page.created",
  LANDING_PAGE_UPDATED:    "landing_page.updated",
  LANDING_PAGE_PUBLISHED:  "landing_page.published",
  LANDING_PAGE_UNPUBLISHED: "landing_page.unpublished",
  LANDING_PAGE_ARCHIVED:   "landing_page.archived",
  LANDING_PAGE_DELETED:    "landing_page.deleted",

  // Store Pages (legal pages + custom pages) — "who rewrote our refund
  // policy, and when" is a question a merchant with staff will ask.
  STORE_PAGE_CREATED:      "store_page.created",
  STORE_PAGE_UPDATED:      "store_page.updated",
  STORE_PAGE_TRANSLATION_SAVED: "store_page.translation_saved",
  STORE_PAGE_TRANSLATION_RESET: "store_page.translation_reset",
  STORE_PAGE_DELETED:      "store_page.deleted",
  STORE_PAGES_SEEDED:      "store_page.seeded",
  STORE_LEGAL_PROFILE_UPDATED: "store_page.legal_profile_updated",

  // Collections
  COLLECTION_CREATED:      "collection.created",
  COLLECTION_UPDATED:      "collection.updated",
  COLLECTION_PRODUCTS_SAVED: "collection.products_saved",
  COLLECTION_DELETED:      "collection.deleted",

  // Navigation menus
  MENU_CREATED:            "menu.created",
  MENU_UPDATED:            "menu.updated",
  MENU_ITEMS_SAVED:        "menu.items_saved",
  MENU_DELETED:            "menu.deleted",

  // A resource's words in another language of the store
  TRANSLATION_SAVED:       "translation.saved",

  // The store's own settings
  SETTINGS_UPDATED:        "settings.updated",
  CHECKOUT_FORM_UPDATED:   "settings.checkout_form_updated",
  LABELS_UPDATED:          "settings.labels_updated",

  // Apps
  APP_CHANGED:             "app.changed",
  APP_REMOVED:             "app.removed",

  // Stock
  STOCK_ADJUSTED:          "stock.adjusted",

  // Reviews
  REVIEW_APPROVED:         "review.approved",
  REVIEW_REJECTED:         "review.rejected",
  REVIEW_DELETED:          "review.deleted",
  REVIEW_CREATED:          "review.created",
  REVIEW_MEDIA_REMOVED:    "review.media_removed",

  // Media Library
  MEDIA_DELETED:           "media.deleted",
  MEDIA_FOLDER_DELETED:    "media.folder_deleted",

  // Business Events: the merchant's word on who receives them
  EVENT_CONSUMER_ENABLED:  "event_consumer.enabled",
  EVENT_CONSUMER_DISABLED: "event_consumer.disabled",
  EVENT_CONSUMER_REPLAYED: "event_consumer.replayed",
  EVENT_CONSUMER_CREATED:  "event_consumer.created",
  EVENT_CONSUMER_UPDATED:  "event_consumer.updated",
  EVENT_CONSUMER_DELETED:  "event_consumer.deleted",
  EVENT_CONSUMER_SECRET_ROTATED: "event_consumer.secret_rotated",
  EVENT_CONSUMER_TESTED:   "event_consumer.tested",
  EVENT_DELIVERY_RETRIED:  "event_delivery.retried",

  // Users / Team
  USER_CREATED:            "user.created",
  USER_UPDATED:            "user.updated",
  USER_ROLE_CHANGED:       "user.role_changed",
  USER_DEACTIVATED:        "user.deactivated",
  USER_REACTIVATED:        "user.reactivated",
  USER_SCOPE_GRANTED:      "user.scope_granted",
  USER_SCOPE_REVOKED:      "user.scope_revoked",
  USER_KEY_ROTATED:        "user.api_key_generated",

  // MCP — one row per remote MCP tool call (success or failure). Lets ops
  // audit exactly what each AI agent did. `mcp.tool_declined` is no longer
  // written (the client confirms, not the server); it stays for older rows.
  MCP_TOOL_CALLED:         "mcp.tool_called",
  MCP_TOOL_DECLINED:       "mcp.tool_declined",
  /** User or admin revoked an MCP client's access from the /mcp page. */
  MCP_CONNECTION_REVOKED:  "mcp.connection_revoked",
  /** Admin deleted a registered MCP client and revoked all its grants. */
  MCP_CLIENT_DELETED:      "mcp.client_deleted",
  /** Admin turned an extension's MCP tools on (for the tool list shown) or off. */
  EXTENSION_ENABLED: "extension.enabled",
  EXTENSION_DISABLED: "extension.disabled",
  EXTENSION_SETTINGS_SAVED: "extension.settings_saved",
  EXTENSION_DATA_DELETED: "extension.data_deleted",
  EXTENSION_TOOLS_ENABLED: "extension.tools_enabled",
  EXTENSION_TOOLS_DISABLED: "extension.tools_disabled",
} as const;

export type ActivityAction = (typeof ACTIONS)[keyof typeof ACTIONS];

/** The parts of a store the log is read by. */
export const ACTIVITY_AREAS = ["orders", "customers", "products", "delivery", "money", "store", "team", "apps"] as const;
export type ActivityArea = (typeof ACTIVITY_AREAS)[number];

/** What an action is done to, and the area it belongs to. */
export const ACTIVITY_ENTITIES = {
  order: "orders",
  abandoned_order: "orders",
  customer: "customers",
  customer_group: "customers",
  customer_tag: "customers",
  review: "customers",
  product: "products",
  stock: "products",
  product_group: "products",
  collection: "products",
  offer: "products",
  coupon: "products",
  media: "products",
  driver: "delivery",
  delivery_company: "delivery",
  shipping_profile: "delivery",
  cost: "money",
  exchange_rate: "money",
  ads_connection: "money",
  ad_account: "money",
  store: "store",
  store_page: "store",
  menu: "store",
  landing_page: "store",
  user: "team",
  app: "apps",
  extension: "apps",
  event_consumer: "apps",
  event_delivery: "apps",
  tool: "apps",
  oauthClient: "apps",
} as const satisfies Record<string, ActivityArea>;

export type ActivityEntityType = keyof typeof ACTIVITY_ENTITIES;

export const activityEntitiesOf = (area: ActivityArea): ActivityEntityType[] =>
  (Object.keys(ACTIVITY_ENTITIES) as ActivityEntityType[]).filter((type) => ACTIVITY_ENTITIES[type] === area);
