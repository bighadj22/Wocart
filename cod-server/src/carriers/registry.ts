/**
 * Carrier registry — the one place a configured delivery company becomes an
 * adapter.
 *
 * A company row is one *instance* (credentials, settings) of one *provider*
 * (the adapter that speaks to that carrier's API): several EcoTrack-platform
 * companies share the `ecotrack` adapter, each with its own host and token.
 */

import { CarrierError, type CarrierAdapter, type CarrierCapabilities, type CarrierProvider, type CarrierWebhook } from "./contract";
import { EcomDeliveryCarrier, ecomCapabilities, ecomConfigSchema } from "./ecom_delivery/adapter";
import { ecomWebhook } from "./ecom_delivery/webhook";
import { ECOTRACK_CAPABILITIES, EcotrackCarrier, ecotrackConfigSchema } from "./ecotrack/adapter";
import { NOEST_CAPABILITIES, NoestCarrier, noestConfigSchema } from "./noest/adapter";
import { YalidineCarrier, yalidineCapabilities, yalidineConfigSchema, yalidineWebhook } from "./yalidine/adapter";
import { ZR_CAPABILITIES, ZrExpressCarrier, zrConfigSchema, zrWebhook } from "./zr_express/adapter";

/** What the registry needs from a delivery-company row. */
export interface CarrierCompany {
  provider: CarrierProvider | null;
  providerConfig: string | null;
  apiToken: string | null;
  apiUserGuid: string | null;
  apiEndpoint: string | null;
}

type ConfigSchema = { safeParse(v: unknown): { success: true; data: unknown } | { success: false; error: { issues: Array<{ path: PropertyKey[]; message: string }> } } };

const CONFIG_SCHEMAS: Record<CarrierProvider, ConfigSchema> = {
  yalidine: yalidineConfigSchema,
  zr_express: zrConfigSchema,
  noest: noestConfigSchema,
  ecotrack: ecotrackConfigSchema,
  ecom_delivery: ecomConfigSchema,
};

function misconfigured(provider: CarrierProvider, message: string): CarrierError {
  return new CarrierError(provider, "misconfigured", message);
}

function required(provider: CarrierProvider, value: string | null | undefined, what: string): string {
  if (!value?.trim()) throw misconfigured(provider, `${what} is missing for this ${provider} company`);
  return value.trim();
}

function parseJson(text: string | null | undefined): unknown {
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function config<T>(provider: CarrierProvider, schema: { safeParse(v: unknown): { success: true; data: T } | { success: false; error: { message: string } } }, raw: unknown): T {
  const parsed = schema.safeParse(raw ?? {});
  if (!parsed.success) throw misconfigured(provider, `Invalid ${provider} settings: ${parsed.error.message}`);
  return parsed.data;
}

/** The adapter for a company. Throws `misconfigured` when its credentials or settings are incomplete. */
export function buildCarrier(company: CarrierCompany): CarrierAdapter {
  const provider = company.provider;
  if (!provider) {
    throw new CarrierError("ecotrack", "misconfigured", "This company has no carrier adapter; it cannot take parcels");
  }
  const settings = parseJson(company.providerConfig) ?? {};
  switch (provider) {
    case "yalidine":
      return new YalidineCarrier(
        { apiId: required(provider, company.apiUserGuid, "The API ID"), apiToken: required(provider, company.apiToken, "The API token") },
        config(provider, yalidineConfigSchema, settings),
      );
    case "zr_express":
      return new ZrExpressCarrier(
        { apiKey: required(provider, company.apiToken, "The API key"), tenantId: required(provider, company.apiUserGuid, "The tenant id") },
        config(provider, zrConfigSchema, settings),
      );
    case "noest":
      return new NoestCarrier(
        { apiToken: required(provider, company.apiToken, "The API token"), userGuid: required(provider, company.apiUserGuid, "The user GUID") },
        config(provider, noestConfigSchema, settings),
      );
    case "ecotrack":
      return new EcotrackCarrier(
        { apiToken: required(provider, company.apiToken, "The API token"), baseUrl: required(provider, company.apiEndpoint, "The EcoTrack host") },
        config(provider, ecotrackConfigSchema, settings),
      );
    case "ecom_delivery":
      return new EcomDeliveryCarrier(
        { apiKey: required(provider, company.apiUserGuid, "The API KEY"), apiToken: required(provider, company.apiToken, "The API Token") },
        config(provider, ecomConfigSchema, settings),
      );
  }
}

/**
 * What a company's carrier can do — known from its provider and settings
 * alone, without credentials, so a shipment's possible actions can be shown
 * even while the company is disconnected. Null when it has no adapter.
 */
export function carrierCapabilities(company: Pick<CarrierCompany, "provider" | "providerConfig">): CarrierCapabilities | null {
  return providerCapabilities(company.provider, parseJson(company.providerConfig));
}

/** The same, from a provider and its settings already read (a company as a response shows it). */
export function providerCapabilities(provider: CarrierProvider | null, settings: unknown): CarrierCapabilities | null {
  switch (provider) {
    case null:
      return null;
    case "yalidine": {
      const platform = (settings as { platform?: unknown } | null | undefined)?.platform;
      return yalidineCapabilities(platform === "guepex" ? "guepex" : "yalidine");
    }
    case "zr_express":
      return ZR_CAPABILITIES;
    case "noest":
      return NOEST_CAPABILITIES;
    case "ecotrack":
      return ECOTRACK_CAPABILITIES;
    case "ecom_delivery":
      return ecomCapabilities({ webhook: (settings as { webhook?: unknown } | null | undefined)?.webhook === true ? true : undefined });
  }
}

/**
 * How a provider's webhooks are verified, split and read — the same for every
 * company of that provider, and needed before the company is known (it is
 * identified by whose secret verifies the signature). Null for pull-only
 * providers.
 */
export function carrierWebhook(provider: CarrierProvider): CarrierWebhook | null {
  switch (provider) {
    case "yalidine":
      return yalidineWebhook;
    case "zr_express":
      return zrWebhook;
    case "ecom_delivery":
      return ecomWebhook;
    case "noest":
    case "ecotrack":
      return null;
  }
}

/**
 * Whether the scheduled sync pulls a company's updates: every carrier whose
 * updates are pulled, and E-com even with Wocart's webhook on — its one
 * webhook per account can be pointed elsewhere from its portal, and it gives
 * up on a delivery after a few hours of retries.
 */
export function pulledOnSchedule(company: Pick<CarrierCompany, "provider" | "providerConfig">): boolean {
  const capabilities = carrierCapabilities(company);
  return !!capabilities?.history && (capabilities.updates === "pull" || company.provider === "ecom_delivery");
}

/** Settings only the server writes (by registering a webhook), never a settings change. */
const SERVER_SETTINGS: Partial<Record<CarrierProvider, readonly string[]>> = { ecom_delivery: ["webhook"] };

export type SettingsMerge = { ok: true; json: string } | { ok: false; message: string };

/**
 * Apply a settings change from the dashboard onto the stored settings.
 * Keys not mentioned keep their stored value; `null` removes a key. The
 * result is validated by the provider's own schema.
 */
export function mergeProviderConfig(provider: CarrierProvider, stored: string | null, patch: Record<string, unknown>): SettingsMerge {
  const current = (parseJson(stored) as Record<string, unknown> | undefined) ?? {};
  const merged: Record<string, unknown> = { ...current };
  const owned = Object.keys(patch).find((key) => SERVER_SETTINGS[provider]?.includes(key));
  if (owned) return { ok: false, message: `${owned}: set by turning the webhook on or off, not by a settings change` };
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete merged[key];
    else merged[key] = value;
  }
  const parsed = CONFIG_SCHEMAS[provider].safeParse(merged);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues.map((i) => `${i.path.join(".") || "settings"}: ${i.message}`).join("; ") };
  }
  return { ok: true, json: JSON.stringify(parsed.data) };
}
