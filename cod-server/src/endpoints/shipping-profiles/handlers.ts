/**
 * Shipping Profiles Route Handlers
 */

import { Context } from "hono";
import type { AppContext } from "@/types";
import { getDb } from "@/db";
import { ACTIONS, logActivity } from "@/lib/activity";
import * as queries from "./queries";
import * as validation from "./validation";
import { NotFoundError, BusinessLogicError, ValidationError } from "@/lib/errors/classes";
import { ERROR_CODES } from "../../../../cod-shared/errors/codes";
import { copyCarrierRates, planCarrierCopy, type CarrierCopyPlan } from "../../../../cod-shared/queries/profile-from-carrier";

/**
 * GET /shipping-profiles
 * List all shipping profiles with rule counts.
 */
export async function listProfiles(c: Context<AppContext>) {
  const db = getDb(c.env.DB);
  const data = await queries.getAllProfiles(db);
  return c.json({ success: true, data, count: data.length }, 200);
}

/**
 * GET /shipping-profiles/default/rules
 * Get all rules for the default profile (used by order form for auto-fill).
 */
export async function getDefaultRules(c: Context<AppContext>) {
  const db = getDb(c.env.DB);
  const data = await queries.getDefaultProfileRules(db);
  return c.json({ success: true, data }, 200);
}

/**
 * GET /shipping-profiles/:id
 * Get a single profile with all its wilaya rules.
 */
export async function getProfile(c: Context<AppContext>) {
  const db = getDb(c.env.DB);
  const profile = await queries.getProfileById(db, c.req.param("id")!);
  if (!profile) {
    throw new NotFoundError("shipping_profile", c.req.param("id")!);
  }
  return c.json({ success: true, data: profile }, 200);
}

/**
 * POST /shipping-profiles
 * Create a new shipping profile.
 */
export async function createProfile(c: Context<AppContext>) {
  const db = getDb(c.env.DB);
  const jsonBody: any = (c.req as any).valid?.("json");
  const body = jsonBody ?? validation.createProfileSchema.parse(await c.req.json());
  const profile = await queries.createProfile(db, body);
  await logActivity(db, c.get("user"), ACTIONS.SHIPPING_PROFILE_CREATED, { type: "shipping_profile", id: profile.id, label: profile.name });
  return c.json({ success: true, data: profile }, 201);
}

/**
 * PATCH /shipping-profiles/:id
 * Update profile name, notes, or set as default.
 */
export async function updateProfile(c: Context<AppContext>) {
  const db = getDb(c.env.DB);
  const id = c.req.param("id")!;
  const jsonBody: any = (c.req as any).valid?.("json");
  const body = jsonBody ?? validation.updateProfileSchema.parse(await c.req.json());
  const profile = await queries.updateProfile(db, id, body);
  if (!profile) {
    throw new NotFoundError("shipping_profile", id);
  }
  await logActivity(db, c.get("user"), ACTIONS.SHIPPING_PROFILE_UPDATED, { type: "shipping_profile", id, label: profile.name });
  return c.json({ success: true, data: profile }, 200);
}

/**
 * DELETE /shipping-profiles/:id
 * Delete a shipping profile and all its rules.
 */
export async function deleteProfile(c: Context<AppContext>) {
  const db = getDb(c.env.DB);
  const id = c.req.param("id")!;
  
  // Check if profile exists
  const profile = await queries.getProfileById(db, id);
  if (!profile) {
    throw new NotFoundError("shipping_profile", id);
  }
  
  // Check if profile is in use by products
  if (profile.productCount > 0) {
    throw new BusinessLogicError(
      "Cannot delete shipping profile that is in use",
      ERROR_CODES.PROFILE_IN_USE,
      {
        profileId: id,
        profileName: profile.name,
        productCount: profile.productCount,
      }
    );
  }

  // Can't delete the default profile — it's the fallback for products with no override
  if (profile.isDefault) {
    throw new BusinessLogicError(
      "Cannot delete the default shipping profile — there must always be a default",
      ERROR_CODES.DEFAULT_PROFILE_REQUIRED,
      { profileId: id, profileName: profile.name },
    );
  }
  
  await queries.deleteProfile(db, id);
  await logActivity(db, c.get("user"), ACTIONS.SHIPPING_PROFILE_DELETED, { type: "shipping_profile", id, label: profile.name });
  return c.json({ success: true }, 200);
}

/**
 * PUT /shipping-profiles/:id/rules
 * Replace all wilaya rules for a profile.
 */
export async function setProfileRules(c: Context<AppContext>) {
  const db = getDb(c.env.DB);
  const id = c.req.param("id")!;
  const jsonBody: any = (c.req as any).valid?.("json");
  const body = jsonBody ?? validation.bulkRulesSchema.parse(await c.req.json());
  const profile = await queries.setProfileRules(db, id, body);
  if (!profile) {
    throw new NotFoundError("shipping_profile", id);
  }
  await logActivity(db, c.get("user"), ACTIONS.SHIPPING_PRICES_SAVED, { type: "shipping_profile", id, label: profile.name });
  return c.json({ success: true, data: profile }, 200);
}

/**
 * GET /shipping-profiles/:id/rules/:wilayaId/communes
 * List all communes in a wilaya with their current override status for this rule.
 * Returns effective values (after applying wilaya rule defaults) for each commune.
 */
export async function listCommuneOverrides(c: Context<AppContext>) {
  const db = getDb(c.env.DB);
  const profileId = c.req.param("id")!;
  const wilayaId = parseInt(c.req.param("wilayaId")!, 10);

  const rule = await queries.getWilayaRule(db, profileId, wilayaId);
  if (!rule) {
    throw new NotFoundError("shipping_rule", `profile=${profileId} wilaya=${wilayaId}`);
  }

  const communes = await queries.getCommunesWithOverrides(db, rule.id, wilayaId, {
    homeEnabled: Boolean(rule.homeEnabled ?? true),
    stopDeskEnabled: Boolean(rule.stopDeskEnabled ?? false),
    homePrice: rule.homePrice ?? 0,
    stopDeskPrice: rule.stopDeskPrice ?? 0,
  });

  return c.json({ success: true, data: communes }, 200);
}

/**
 * PUT /shipping-profiles/:id/rules/:wilayaId/communes/:communeId
 * Set or update a commune-level delivery mode override.
 * Pass null for a field to reset it to wilaya rule default.
 * If both fields are null, the override row is deleted.
 */
export async function setCommuneOverride(c: Context<AppContext>) {
  const db = getDb(c.env.DB);
  const profileId = c.req.param("id")!;
  const wilayaId = parseInt(c.req.param("wilayaId")!, 10);
  const communeId = c.req.param("communeId")!;

  const rule = await queries.getWilayaRule(db, profileId, wilayaId);
  if (!rule) {
    throw new NotFoundError("shipping_rule", `profile=${profileId} wilaya=${wilayaId}`);
  }

  const body = validation.communeOverrideSchema.parse(
    (c.req as any).valid?.("json") ?? await c.req.json()
  );
  await queries.setCommuneOverride(db, rule.id, communeId, body);

  await logActivity(db, c.get("user"), ACTIONS.SHIPPING_PRICES_SAVED, { type: "shipping_profile", id: profileId }, { wilayaId, communeId });
  return c.json({ success: true }, 200);
}

/**
 * DELETE /shipping-profiles/:id/rules/:wilayaId/communes/:communeId
 * Remove a commune override — resets to wilaya rule defaults.
 */
export async function deleteCommuneOverride(c: Context<AppContext>) {
  const db = getDb(c.env.DB);
  const profileId = c.req.param("id")!;
  const wilayaId = parseInt(c.req.param("wilayaId")!, 10);
  const communeId = c.req.param("communeId")!;

  const rule = await queries.getWilayaRule(db, profileId, wilayaId);
  if (!rule) {
    throw new NotFoundError("shipping_rule", `profile=${profileId} wilaya=${wilayaId}`);
  }

  const deleted = await queries.deleteCommuneOverride(db, rule.id, communeId);
  if (!deleted) {
    throw new NotFoundError("commune_override", communeId);
  }

  await logActivity(db, c.get("user"), ACTIONS.SHIPPING_PRICES_SAVED, { type: "shipping_profile", id: profileId }, { wilayaId, communeId });
  return c.json({ success: true }, 200);
}

/** The refusals a carrier copy can meet, raised as the API's errors. */
function assertCarrierCopy(planned: CarrierCopyPlan, profileId: string, companyId: string): asserts planned is Extract<CarrierCopyPlan, { kind: "ready" }> {
  if (planned.kind === "profile-not-found") throw new NotFoundError("shipping_profile", profileId);
  if (planned.kind === "company-not-found") throw new NotFoundError("delivery_company", companyId);
  if (planned.kind === "places-not-read")
    throw new BusinessLogicError(`${planned.company.name}'s places and prices have not been read yet`, ERROR_CODES.CARRIER_PLACES_NOT_READ, { companyId });
  if (planned.kind === "no-rates")
    throw new BusinessLogicError(`${planned.company.name} gives no price for any place`, ERROR_CODES.CARRIER_RATES_MISSING, { companyId });
}

/**
 * POST /shipping-profiles/:id/carrier-rates/preview
 * What copying a delivery company's rates would make of each wilaya's prices. Writes nothing.
 */
export async function previewCarrierCopy(c: Context<AppContext>) {
  const db = getDb(c.env.DB);
  const id = c.req.param("id")!;
  const body = (c.req as any).valid("json") as validation.CarrierCopyInput;
  const planned = await planCarrierCopy(db, id, body.companyId, { add: body.add, roundTo: body.roundTo });
  assertCarrierCopy(planned, id, body.companyId);
  return c.json({ success: true, data: planned.preview }, 200);
}

/**
 * PUT /shipping-profiles/:id/carrier-rates
 * Copy a delivery company's rates into the profile, replacing its prices, in one transaction.
 */
export async function copyCarrierRatesIntoProfile(c: Context<AppContext>) {
  const db = getDb(c.env.DB);
  const id = c.req.param("id")!;
  const body = (c.req as any).valid("json") as validation.CarrierCopyInput;
  const planned = await copyCarrierRates(db, id, body.companyId, { add: body.add, roundTo: body.roundTo });
  assertCarrierCopy(planned, id, body.companyId);
  await logActivity(db, c.get("user"), ACTIONS.SHIPPING_PRICES_SAVED, { type: "shipping_profile", id }, { companyId: body.companyId });
  return c.json({ success: true, data: await queries.getProfileById(db, id) }, 200);
}
