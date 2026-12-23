/**
 * COD Flow Server - Cloudflare Worker
 * 
 * Main entry point for the backend API.
 */

import { OpenAPIHono } from "@hono/zod-openapi";
import type { AppContext, Env } from "@/types";
import { corsMiddleware } from "@/middleware/cors";
import { authMiddleware } from "@/middleware/auth";
import { storeAuthMiddleware } from "@/middleware/storeAuth";
import { errorHandler } from "@/middleware/error";

// Import routes
import storeRoutes from "@/endpoints/store/routes";
import { extensionBlocksRouter } from "@/endpoints/store/extension-blocks";
import webhooksRouter from "@/endpoints/webhooks/routes";
import ordersRoutes from "@/endpoints/orders/routes";
import shipmentsRoutes from "@/endpoints/shipments/routes";
import { INBOUND_CRON, runInboundCron } from "@/inbound/cron";
import usersRoutes from "@/endpoints/users/routes";
import teamRoutes from "@/endpoints/team/routes";
import financeRoutes from "@/endpoints/finance/routes";
import marketingRoutes from "@/endpoints/marketing/routes";
import { runMetaSync } from "@/marketing/meta-runner";
import customersRoutes from "@/endpoints/customers/routes";
import customerGroupsRoutes from "@/endpoints/customer-groups/routes";
import customerTagsRoutes from "@/endpoints/customer-tags/routes";
import driversRoutes from "@/endpoints/drivers/routes";
import wilayasRoutes from "@/endpoints/wilayas/routes";
import deliveryCompaniesRoutes from "@/endpoints/delivery-companies/routes";
import productsRoutes from "@/endpoints/products/routes";
import productGroupsRoutes from "@/endpoints/product-groups/routes";
import landingPagesRoutes from "@/endpoints/landing-pages/routes";
import storePagesRoutes from "@/endpoints/store-pages/routes";
import menusRoutes from "@/endpoints/menus/routes";
import collectionsRoutes from "@/endpoints/collections/routes";
import checkoutFormRoutes from "@/endpoints/checkout-form/routes";
import appsRoutes from "@/endpoints/apps/routes";
import shippingLabelRoutes from "@/endpoints/shipping-labels/routes";
import shippingProfilesRoutes from "@/endpoints/shipping-profiles/routes";
import driverPaymentsRoutes from "@/endpoints/driver-payments/routes";
import { mediaRouter, serveRouter as mediaServeRouter } from "@/endpoints/media/routes";
import activityLogsRoutes from "@/endpoints/activity-logs/routes";
import eventsRoutes from "@/endpoints/events/routes";
import eventConsumersRoutes from "@/endpoints/event-consumers/routes";
import eventDeliveriesRoutes from "@/endpoints/event-deliveries/routes";
import pushRoutes from "@/endpoints/push/routes";
import storesRoutes from "@/endpoints/stores/routes";
import reviewsRoutes from "@/endpoints/reviews/routes";
import offersRoutes from "@/endpoints/offers/routes";
import couponsRoutes from "@/endpoints/coupons/routes";
import { stockRouter, productStockRouter } from "@/endpoints/stock/routes";
import { registerSpecEndpoint } from "@/openapi/serve";
import { openApiValidationHook } from "@/openapi/validation-hook";
import mcpManagementRoutes from "@/endpoints/mcp/routes";
import analyticsRoutes from "@/endpoints/analytics/routes";
import abandonedOrdersRoutes from "@/endpoints/abandoned-orders/routes";
import storeAbandonedRoutes from "@/endpoints/abandoned-orders/store-routes";
import storeOtpRoutes from "@/endpoints/store-otp/store-routes";

import { runDueSchedule } from "@/extensions/schedules";
import { drainAndContinue, wake, type DrainMessage } from "@/events/drain";
import { pruneEventLog } from "../../cod-shared/events/deliveries";
import { pruneGoneDevices } from "../../cod-shared/push/devices";
import { getDb } from "@/db";
import { sweepAbandonedOrders } from "@/cron/sweep-abandoned-orders";
import { sweepOrderAttempts } from "../../cod-shared/queries/order-protection";
import { refreshCarrierPlaces } from "@/cron/refresh-carrier-places";
import { pruneSignInRateLimits } from "../../cod-shared/queries/sign-in-rate-limits";
import { signInRoutes } from "@/auth/routes";

// MCP remote server (remote Model Context Protocol endpoint for Claude / AI agents).
// The OAuthProvider owns OAuth (discovery, client registration, tokens, revocation)
// and the `/mcp` protected route; the Hono app below is its defaultHandler.
import { OAuthProvider, type OAuthProviderOptions, type TokenExchangeCallbackOptions } from "@cloudflare/workers-oauth-provider";
import { createCodMcpHandler } from "@/mcp/server-factory";
import { authorizeGet, authorizePost } from "@/mcp/authorize";
import { recordMcpLastUsed } from "@/mcp/last-used";
import { mcpResourceMetadata } from "@/mcp/resource-metadata";
import { BUILT, EXTENSIONS, EXTENSION_PACKAGES, PERMISSIONS, mountExtensionRoutes } from "@/extensions";
import extensionsRoutes from "@/endpoints/extensions/routes";
import profileRoutes from "@/endpoints/profile/routes";
import searchRoutes from "@/endpoints/search/routes";

// OpenAPIHono extends Hono: existing routes/middleware keep working, and
// routes registered via app.openapi() validate requests and feed the
// generated spec. The default hook keeps framework validation errors in
// the platform error envelope.
const app = new OpenAPIHono<AppContext>({ defaultHook: openApiValidationHook });

// Global middleware
app.use("*", corsMiddleware);
app.onError(errorHandler);

// Media the store server serves itself (`direct` delivery) — public, cacheable
app.route("/media", mediaServeRouter);

// OpenAPI documentation — no auth required (public)
// Must be mounted BEFORE app.use("/api/*", authMiddleware)
registerSpecEndpoint(app);

// Webhook receivers — public, no auth, signature-verified internally
// MUST be mounted BEFORE app.use("/api/*", authMiddleware)
app.route("/webhooks", webhooksRouter);

// Store API — separate auth (must be before /api/* authMiddleware)
app.use("/store/*", storeAuthMiddleware);
app.route("/store", storeRoutes);
app.route("/store", storeAbandonedRoutes);
app.route("/store", storeOtpRoutes);
app.route("/store/extension-blocks", extensionBlocksRouter(BUILT));

// OAuth authorization endpoint — routed here by the OAuthProvider's
// defaultHandler. Implements the Better Auth login-ticket bridge + consent.
app.get("/authorize", authorizeGet);
app.post("/authorize", authorizePost);

// Sign-in, for the dashboard's forwarder only — before the /api/* API auth.
app.route("/api/auth", signInRoutes);

// Health check (no auth required)
app.get("/", (c) => {
  return c.json({
    service: "COD Flow API",
    version: "1.0.0",
    status: "healthy",
    environment: c.env.ENVIRONMENT
  });
});

app.get("/health", (c) => {
  return c.json({ status: "ok" });
});

// Protected routes (require authentication)
app.use("/api/*", authMiddleware);

// Mount endpoint routes
app.route("/api/media", mediaRouter);
app.route("/api/activity-logs", activityLogsRoutes);
app.route("/api/events", eventsRoutes);
app.route("/api/event-consumers", eventConsumersRoutes);
app.route("/api/event-deliveries", eventDeliveriesRoutes);
app.route("/api/push", pushRoutes);
app.route("/api/profile", profileRoutes);
app.route("/api/search", searchRoutes);
app.route("/api/orders", ordersRoutes);
app.route("/api/shipments", shipmentsRoutes);
app.route("/api/users", usersRoutes);
app.route("/api/team", teamRoutes);
app.route("/api/finance", financeRoutes);
app.route("/api/marketing", marketingRoutes);
app.route("/api/customers", customersRoutes);
app.route("/api/customer-groups", customerGroupsRoutes);
app.route("/api/customer-tags", customerTagsRoutes);
app.route("/api/drivers", driversRoutes);
app.route("/api/wilayas", wilayasRoutes);
app.route("/api/delivery-companies", deliveryCompaniesRoutes);
app.route("/api/products", productsRoutes);
app.route("/api/product-groups", productGroupsRoutes);
app.route("/api/landing-pages", landingPagesRoutes);
app.route("/api/store-pages", storePagesRoutes);
app.route("/api/menus", menusRoutes);
app.route("/api/collections", collectionsRoutes);
app.route("/api/checkout-form", checkoutFormRoutes);
app.route("/api/apps", appsRoutes);
app.route("/api/shipping-labels", shippingLabelRoutes);
app.route("/api/shipping-profiles", shippingProfilesRoutes);
app.route("/api/driver-payments", driverPaymentsRoutes);
app.route("/api/stores", storesRoutes);
app.route("/api/reviews", reviewsRoutes);
app.route("/api/offers", offersRoutes);
app.route("/api/coupons", couponsRoutes);
app.route("/api/stock", stockRouter);
app.route("/api/products", productStockRouter);
app.route("/api/mcp", mcpManagementRoutes);
app.route("/api/analytics", analyticsRoutes);
app.route("/api/abandoned-orders", abandonedOrdersRoutes);
app.route("/api/extensions", extensionsRoutes);
mountExtensionRoutes(app, EXTENSIONS, EXTENSION_PACKAGES);

// 404 handler
app.notFound((c) => {
  return c.json({ error: "Not found" }, 404);
});

// ─── MCP OAuth provider ──────────────────────────────────────────────────────
// The `@cloudflare/workers-oauth-provider` owns the MCP OAuth surface:
//   • serves RFC 9728 protected-resource + RFC 8414 authorization-server
//     discovery, the token/revocation endpoints, and dynamic client
//     registration (DCR) / Client ID Metadata Documents (CIMD);
//   • guards `/mcp` (apiRoute): validates the opaque access token against
//     OAUTH_KV, binds the audience to the configured resource, decrypts the
//     application props into `ctx.props`, and hands the request to the MCP
//     handler; invalid/missing tokens get the spec `WWW-Authenticate` challenge;
//   • routes everything else — including `/authorize` — to `defaultHandler`
//     (this Hono app).
//
// Built lazily on first request because `resourceMetadata.resource` derives
// from `WORKER_SELF_URL`; `env` is constant per deployment, so the singleton
// never needs to be rebuilt.
let oauthProviderInstance: OAuthProvider<Env> | undefined;

function oauthProviderOptions(env: Env): OAuthProviderOptions<Env> {
  return {
    apiRoute: "/mcp",
    apiHandler: {
      fetch: (request, requestEnv, ctx) => createCodMcpHandler(requestEnv)(request, requestEnv, ctx),
    },
    defaultHandler: {
      fetch: (request, requestEnv, ctx) => app.fetch(request, requestEnv, ctx),
    },
    authorizeEndpoint: "/authorize",
    tokenEndpoint: "/oauth/token",
    clientRegistrationEndpoint: "/oauth/register",
    clientIdMetadataDocumentEnabled: true,
    scopesSupported: PERMISSIONS,
    resourceMetadata: mcpResourceMetadata(env.WORKER_SELF_URL),
    accessTokenTTL: 60 * 60,
    refreshTokenTTL: 60 * 60 * 24 * 30,
    tokenExchangeCallback: (options: TokenExchangeCallbackOptions) =>
      recordMcpLastUsed(env.OAUTH_KV, options.userId, options.grantId),
  };
}

function getOAuthProvider(env: Env): OAuthProvider<Env> {
  if (!oauthProviderInstance) {
    oauthProviderInstance = new OAuthProvider<Env>(oauthProviderOptions(env));
  }
  return oauthProviderInstance;
}

/** Requests that only read never record work; every other one may have, so it wakes the drain. */
const READS = new Set(["GET", "HEAD", "OPTIONS"]);

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const response = await getOAuthProvider(env).fetch(request, env, ctx);
    if (!READS.has(request.method)) {
      ctx.waitUntil(wake(env).catch((error: unknown) => console.error("[events] wake failed (the schedule drains instead):", (error as Error)?.message)));
    }
    return response;
  },
  /** The events queue says "work is due": drain, or run an extension's job. A drain that throws is retried by the queue, then by the schedule. */
  async queue(batch: MessageBatch<DrainMessage>, env: Env): Promise<void> {
    if (batch.messages.some((message) => message.body?.kind === "schedules")) await runDueSchedule(env, BUILT);
    else await drainAndContinue(env);
  },
  async scheduled(
    event: ScheduledEvent,
    env: Env,
    ctx: ExecutionContext
  ): Promise<void> {
    if (event.cron === INBOUND_CRON) {
      ctx.waitUntil(runInboundCron(env));
      ctx.waitUntil(sweepAbandonedOrders(env));
      return;
    }
    ctx.waitUntil(getOAuthProvider(env).purgeExpiredData(env, { batchSize: 50 }));
    ctx.waitUntil(pruneEventLog(getDb(env.DB), new Date()));
    ctx.waitUntil(pruneGoneDevices(getDb(env.DB), new Date()));
    ctx.waitUntil(sweepOrderAttempts(getDb(env.DB), new Date()));
    ctx.waitUntil(pruneSignInRateLimits(getDb(env.DB), new Date()));
    ctx.waitUntil(refreshCarrierPlaces(env));
    ctx.waitUntil(runMetaSync(env, { cause: "schedule" }).catch((error: unknown) => console.error("[ads] scheduled sync failed:", (error as Error)?.message)));
  },
};
