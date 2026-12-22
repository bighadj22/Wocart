/**
 * Delivery Company Webhook Management Handlers
 *
 * Handles registration, unregistration, and configuration of webhooks
 * for ZR Express and E-com Delivery (programmatic) and Yalidine (manual setup).
 *
 * All handlers require delivery:manage scope (enforced in routes.ts).
 */

import type { Context } from "hono";
import type { AppContext } from "@/types";
import { getDb } from "@/db";
import { ACTIONS, logActivity } from "@/lib/activity";
import { eq } from "drizzle-orm";
import { deliveryCompanies } from "@/db/schema";
import { getDeliveryCompanyRaw } from "./queries";
import { AppError, ConflictError, NotFoundError, ValidationError, ExternalApiError } from "@/lib/errors/classes";
import { callCarrier } from "@/carriers/app-errors";
import { ecomHttp } from "@/carriers/ecom_delivery/adapter";
import { EcomWebhookSubscriptions } from "@/carriers/ecom_delivery/webhook";
import { ERROR_CATEGORIES, ERROR_CODES } from "../../../../cod-shared/errors/codes";
import type { Env } from "@/types/env";

const ZR_BASE_URL = "https://api.zrexpress.app";

/** Our valid order status strings — used to validate custom mapping keys. */

// ─── ZR Express — Register ────────────────────────────────────────────────────

/**
 * POST /api/delivery-companies/:id/webhook/register
 *
 * Registers a webhook endpoint with ZR Express via their API.
 * Stores the endpointId and signing secret in the DB.
 *
 * Auth: X-Api-Key + X-Tenant (same credential as the ZR Express parcel API).
 * ZR docs show "Authorization: Bearer" in examples but the stored apiToken
 * is an API key used consistently as X-Api-Key across all ZR endpoints.
 */
export async function registerZrWebhook(c: Context<AppContext>) {
  const db = getDb(c.env.DB);
  const { id } = (c.req as any).valid?.("param") ?? { id: c.req.param("id")! };

  const company = await getDeliveryCompanyRaw(db, id);
  if (!company) throw new NotFoundError("Delivery company", id);
  if (company.provider !== "zr_express") {
    throw new ValidationError("Only ZR Express and E-com Delivery have a webhook Wocart registers", "OPERATION_NOT_SUPPORTED", { companyId: id });
  }
  if (!company.apiToken) {
    throw new ValidationError("ZR Express API token not configured", "MISSING_API_CREDENTIALS", { companyId: id });
  }
  if (!company.apiUserGuid) {
    throw new ValidationError("ZR Express tenant ID (apiUserGuid) not configured", "MISSING_API_CREDENTIALS", { companyId: id });
  }

  // Build the webhook URL from the incoming request host
  const workerUrl =
    c.req.header("X-Worker-URL") ||
    `https://${c.req.header("host")}`;
  const webhookUrl = `${workerUrl}/webhooks/zr_express`;

  // Shared headers for all ZR webhook management API calls.
  // ZR Express uses X-Api-Key + X-Tenant for all API calls (same credential as parcel API).
  // The docs show "Authorization: Bearer" but the apiToken stored is an API key
  // used as X-Api-Key — consistent with the ZR Express parcel adapter.
  const zrHeaders = {
    "X-Api-Key": company.apiToken,
    "X-Tenant": company.apiUserGuid,
    "Content-Type": "application/json",
    Accept: "application/json",
  };

  // If an existing endpoint is registered, delete it first (clean re-registration)
  if (company.webhookEndpointId) {
    try {
      await fetch(`${ZR_BASE_URL}/api/v1/webhooks/endpoints/${company.webhookEndpointId}`, {
        method: "DELETE",
        headers: zrHeaders,
      });
    } catch (err) {
      console.warn("[webhook][zr] Failed to delete existing endpoint:", err);
      // Continue — the old endpoint may already be gone
    }
  }

  // Register new endpoint with ZR.
  // Subscribe to ALL event types the receiver understands. The handler
  // processes parcel.state.updated (status mapping), parcel.isReturn.updated
  // (hardcoded → returned) and logs parcel.state.situation.created. Other ZR
  // consumers in this tenant register all three; with only state.updated
  // subscribed, return signals would never arrive.
  const registerRes = await fetch(`${ZR_BASE_URL}/api/v1/webhooks/endpoints`, {
    method: "POST",
    headers: zrHeaders,
    body: JSON.stringify({
      url: webhookUrl,
      description: "CodFlow — parcel status updates",
      eventTypes: [
        "parcel.state.updated",
        "parcel.isReturn.updated",
        "parcel.state.situation.created",
      ],
    }),
  });

  if (!registerRes.ok) {
    const errorBody = await registerRes.text().catch(() => "");
    console.error("[webhook][zr] Endpoint registration failed:", registerRes.status, errorBody);
    throw new ExternalApiError("ZR Express", `Webhook registration failed: ${errorBody}`, { companyId: id, hint: "Ensure your ZR API token has supplier admin permissions" });
  }

  const registerData = (await registerRes.json()) as { id?: string };
  const endpointId = registerData.id;
  if (!endpointId) {
    throw new ExternalApiError("ZR Express", "Did not return an endpoint ID", { companyId: id });
  }

  // Its signing secret: without it, nothing ZR sends could be verified, and
  // unsigned deliveries are refused — so an endpoint is never kept without one.
  const secretRes = await fetch(`${ZR_BASE_URL}/api/v1/webhooks/endpoints/${endpointId}/secret`, { headers: zrHeaders });
  const secret = secretRes.ok ? ((await secretRes.json().catch(() => ({}))) as { secret?: string }).secret?.trim() || null : null;
  if (!secret) {
    const errorBody = secretRes.ok ? "no secret in the answer" : await secretRes.text().catch(() => "");
    console.error("[webhook][zr] Failed to fetch endpoint secret:", secretRes.status, errorBody);
    // Undo the registration, and forget the endpoint replaced above: the
    // company has no working webhook until it is registered again.
    await fetch(`${ZR_BASE_URL}/api/v1/webhooks/endpoints/${endpointId}`, { method: "DELETE", headers: zrHeaders }).catch((err) =>
      console.warn("[webhook][zr] Failed to delete the endpoint whose secret could not be fetched:", err),
    );
    await db
      .update(deliveryCompanies)
      .set({ webhookEndpointId: null, webhookSecret: null, updatedAt: new Date().toISOString() })
      .where(eq(deliveryCompanies.id, id));
    throw new ExternalApiError("ZR Express", `The webhook's signing secret could not be fetched (${errorBody || `HTTP ${secretRes.status}`}); nothing was registered — try again`, { companyId: id });
  }

  await db
    .update(deliveryCompanies)
    .set({
      webhookEndpointId: endpointId,
      webhookSecret: secret,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(deliveryCompanies.id, id));

  return c.json({ success: true, webhookUrl, endpointId }, 200);
}

// ─── ZR Express — Unregister ──────────────────────────────────────────────────

/**
 * DELETE /api/delivery-companies/:id/webhook/register
 *
 * Deletes the registered webhook endpoint from ZR Express
 * and clears the endpointId + secret from the DB.
 */
export async function unregisterZrWebhook(c: Context<AppContext>) {
  const db = getDb(c.env.DB);
  const { id } = (c.req as any).valid?.("param") ?? { id: c.req.param("id")! };

  const company = await getDeliveryCompanyRaw(db, id);
  if (!company) throw new NotFoundError("Delivery company", id);
  if (company.provider !== "zr_express") {
    throw new ValidationError("Only ZR Express and E-com Delivery have a webhook Wocart registers", "OPERATION_NOT_SUPPORTED", { companyId: id });
  }
  if (!company.webhookEndpointId) {
    throw new ValidationError("No webhook endpoint is registered for this company", "OPERATION_NOT_SUPPORTED", { companyId: id });
  }
  if (!company.apiToken) {
    throw new ValidationError("ZR Express API token not configured", "MISSING_API_CREDENTIALS", { companyId: id });
  }
  if (!company.apiUserGuid) {
    throw new ValidationError("ZR Express tenant ID (apiUserGuid) not configured", "MISSING_API_CREDENTIALS", { companyId: id });
  }

  const deleteRes = await fetch(
    `${ZR_BASE_URL}/api/v1/webhooks/endpoints/${company.webhookEndpointId}`,
    {
      method: "DELETE",
      headers: {
        "X-Api-Key": company.apiToken,
        "X-Tenant": company.apiUserGuid,
      },
    }
  );

  if (!deleteRes.ok && deleteRes.status !== 404) {
    const errorBody = await deleteRes.text().catch(() => "");
    console.error("[webhook][zr] Endpoint deletion failed:", deleteRes.status, errorBody);
    throw new ExternalApiError("ZR Express", `Failed to delete webhook endpoint: ${errorBody}`, { companyId: id });
  }

  await db
    .update(deliveryCompanies)
    .set({
      webhookEndpointId: null,
      webhookSecret: null,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(deliveryCompanies.id, id));

  return c.json({ success: true }, 200);
}

// ─── Yalidine — Save Secret ───────────────────────────────────────────────────

/**
 * PATCH /api/delivery-companies/:id/webhook/secret
 *
 * Stores the Yalidine webhook secret key (entered manually by the admin
 * after setting up the webhook in the Yalidine dashboard).
 */
export async function saveYalidineSecret(c: Context<AppContext>) {
  const db = getDb(c.env.DB);
  const { id } = (c.req as any).valid?.("param") ?? { id: c.req.param("id")! };

  const company = await getDeliveryCompanyRaw(db, id);
  if (!company) throw new NotFoundError("Delivery company", id);
  if (company.provider !== "yalidine") {
    throw new ValidationError("This endpoint is only for Yalidine webhook secrets", "OPERATION_NOT_SUPPORTED", { companyId: id });
  }

  let body: { secret?: string };
  try {
    body = (c.req as any).valid?.("json") ?? await c.req.json();
  } catch {
    throw new ValidationError("Invalid JSON body", "VALIDATION_FAILED");
  }

  if (typeof body.secret !== "string" || body.secret.trim().length === 0) {
    throw new ValidationError("secret must be a non-empty string", "VALIDATION_FAILED");
  }

  await db
    .update(deliveryCompanies)
    .set({ webhookSecret: body.secret.trim(), updatedAt: new Date().toISOString() })
    .where(eq(deliveryCompanies.id, id));

  await logWebhook(c, company, true);
  return c.json({ success: true }, 200);
}

// ─── Register / unregister, by provider ───────────────────────────────────────

/** POST /api/delivery-companies/:id/webhook/register — ZR Express or E-com Delivery. */
export async function registerWebhook(c: Context<AppContext>) {
  const company = await webhookCompany(c);
  const answer = await (company.provider === "ecom_delivery" ? registerEcomWebhook(c, company) : registerZrWebhook(c));
  await logWebhook(c, company, true);
  return answer;
}

/** DELETE /api/delivery-companies/:id/webhook/register — ZR Express or E-com Delivery. */
export async function unregisterWebhook(c: Context<AppContext>) {
  const company = await webhookCompany(c);
  const answer = await (company.provider === "ecom_delivery" ? unregisterEcomWebhook(c, company) : unregisterZrWebhook(c));
  await logWebhook(c, company, false);
  return answer;
}

const logWebhook = (c: Context<AppContext>, company: { id: string; name: string }, webhook: boolean) =>
  logActivity(getDb(c.env.DB), c.get("user"), ACTIONS.COMPANY_UPDATED, { type: "delivery_company", id: company.id, label: company.name }, { webhook });

async function webhookCompany(c: Context<AppContext>) {
  const { id } = (c.req as any).valid?.("param") ?? { id: c.req.param("id")! };
  const company = await getDeliveryCompanyRaw(getDb(c.env.DB), id);
  if (!company) throw new NotFoundError("Delivery company", id);
  return company;
}

type CompanyRow = NonNullable<Awaited<ReturnType<typeof getDeliveryCompanyRaw>>>;

// ─── E-com Delivery ───────────────────────────────────────────────────────────

/**
 * Where E-com sends Wocart's webhook: `CARRIER_WEBHOOKS_ORIGIN` when set (a
 * tunnel to a local server), else this server's public origin. E-com takes
 * only a public https address.
 */
function ecomWebhookUrl(env: Env): string {
  let origin: URL | null = null;
  try {
    origin = new URL(env.CARRIER_WEBHOOKS_ORIGIN || env.WORKER_SELF_URL || "");
  } catch {
    origin = null;
  }
  const local = !origin || ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname) || origin.hostname.endsWith(".localhost");
  if (origin?.protocol !== "https:" || local) {
    throw new AppError(
      "E-com Delivery sends its webhook only to a public https address: set this server's public URL (WORKER_SELF_URL, or CARRIER_WEBHOOKS_ORIGIN for a tunnel)",
      ERROR_CODES.CARRIER_WEBHOOK_NEEDS_PUBLIC_URL,
      ERROR_CATEGORIES.BUSINESS_LOGIC,
      409,
    );
  }
  return `${origin!.origin}/webhooks/ecom_delivery`;
}

function ecomSubscriptions(company: CompanyRow): EcomWebhookSubscriptions {
  if (!company.apiToken || !company.apiUserGuid) {
    throw new ValidationError("E-com Delivery is not connected: add its KEY and Token first", "MISSING_API_CREDENTIALS", { companyId: company.id });
  }
  return new EcomWebhookSubscriptions(ecomHttp({ apiKey: company.apiUserGuid, apiToken: company.apiToken }));
}

function settingsWith(company: CompanyRow, webhook: boolean): string {
  let stored: Record<string, unknown> = {};
  try {
    stored = (JSON.parse(company.providerConfig ?? "{}") as Record<string, unknown> | null) ?? {};
  } catch {
    stored = {};
  }
  const { webhook: _previous, ...rest } = stored;
  return JSON.stringify(webhook ? { ...rest, webhook: true } : rest);
}

/** 48 hex characters: E-com takes a secret of at most 50. */
function newWebhookSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Turn Wocart's webhook on at E-com: the account's one subscription is set to
 * this server, every situation, signed with a new secret kept here. A
 * subscription already going to another address is replaced only when the
 * request says `replace: true`. A test event follows, and its outcome is in
 * the answer; updates are still pulled on schedule either way.
 */
async function registerEcomWebhook(c: Context<AppContext>, company: CompanyRow) {
  const db = getDb(c.env.DB);
  const context = { companyId: company.id };
  const body = ((await c.req.json().catch(() => ({}))) ?? {}) as { replace?: unknown };
  const url = ecomWebhookUrl(c.env);
  const subscriptions = ecomSubscriptions(company);

  const current = await callCarrier(context, () => subscriptions.current());
  if (current.url && current.url !== url && body.replace !== true) {
    throw new ConflictError(
      `This E-com Delivery account already sends its webhook to ${current.url}; it has only one`,
      ERROR_CODES.CARRIER_WEBHOOK_TAKEN,
      { ...context, url: current.url, active: current.actif },
    );
  }

  const secret = newWebhookSecret();
  await callCarrier(context, () => subscriptions.subscribe(url, secret));
  await db
    .update(deliveryCompanies)
    .set({ webhookEndpointId: url, webhookSecret: secret, providerConfig: settingsWith(company, true), updatedAt: new Date().toISOString() })
    .where(eq(deliveryCompanies.id, company.id));

  const test = await subscriptions.test().then(
    (result) => ({ ok: result.ok === true, detail: result.detail ?? null }),
    (error: unknown) => ({ ok: false, detail: (error as Error)?.message ?? String(error) }),
  );
  return c.json({ success: true, webhookUrl: url, endpointId: url, test }, 200);
}

/**
 * Turn it off: E-com's subscription is removed only while it still goes to
 * this server — one the merchant has since pointed elsewhere is left alone —
 * and the company goes back to being pulled only.
 */
async function unregisterEcomWebhook(c: Context<AppContext>, company: CompanyRow) {
  const db = getDb(c.env.DB);
  const context = { companyId: company.id };
  if (!company.webhookEndpointId) {
    throw new ValidationError("No webhook is registered for this company", "OPERATION_NOT_SUPPORTED", context);
  }
  const subscriptions = ecomSubscriptions(company);
  const current = await callCarrier(context, () => subscriptions.current());
  const removed = current.url === company.webhookEndpointId;
  if (removed) await callCarrier(context, () => subscriptions.remove());
  await db
    .update(deliveryCompanies)
    .set({ webhookEndpointId: null, webhookSecret: null, providerConfig: settingsWith(company, false), updatedAt: new Date().toISOString() })
    .where(eq(deliveryCompanies.id, company.id));
  return c.json({ success: true, removedAtCarrier: removed }, 200);
}
