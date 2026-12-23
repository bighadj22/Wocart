import { apiFetch } from "@/lib/api";
import type { InboxResult } from "../../../../cod-shared/inbound/results";
import type { DeliveryDays, DeliveryResults, ResultsView, ResultWindow } from "./results";
import type { CarrierCopyPreview } from "../../../../cod-shared/queries/profile-from-carrier";
import type { Driver, DriverCompensation, DriverPayment, PendingSettlement, DriverPaymentType, DriverStatus, VehicleType, CarrierPlacesSummary, DeliveryCompany, StopDesk, ShippingProfile, ShippingProfileWithRules, CommuneOverride, WilayaRates } from "./types";

interface ListEnvelope<T> {
  success: boolean;
  data: T[];
  count?: number;
}

interface DataEnvelope<T> {
  success: boolean;
  data: T;
  message?: string;
}

function json(init: RequestInit = {}): RequestInit {
  return {
    ...init,
    headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
  };
}

export interface DriverListParams {
  wilayaId?: number;
  status?: DriverStatus;
  vehicleType?: VehicleType;
  search?: string;
  limit?: number;
  offset?: number;
}

export async function listDrivers(params: DriverListParams = {}) {
  const query = new URLSearchParams({
    limit: String(params.limit ?? 100),
    offset: String(params.offset ?? 0),
  });
  for (const key of ["wilayaId", "status", "vehicleType", "search"] as const) {
    const value = params[key];
    if (value !== undefined && value !== "") query.set(key, String(value));
  }
  return apiFetch<ListEnvelope<Driver>>(`/api/drivers?${query}`);
}

export async function listAllDrivers() {
  const rows: Driver[] = [];
  const limit = 100;
  for (let offset = 0; ; offset += limit) {
    const response = await listDrivers({ limit, offset });
    rows.push(...response.data);
    if (response.data.length < limit) return rows;
  }
}

export async function getDriver(id: string) {
  return (await apiFetch<DataEnvelope<Driver>>(`/api/drivers/${encodeURIComponent(id)}`)).data;
}

export function createDriver(body: Partial<Driver>) {
  return apiFetch<DataEnvelope<Driver>>("/api/drivers", json({ method: "POST", body: JSON.stringify(body) }));
}

export function updateDriver(id: string, body: Partial<Driver>) {
  return apiFetch<DataEnvelope<Driver>>(`/api/drivers/${encodeURIComponent(id)}`, json({ method: "PATCH", body: JSON.stringify(body) }));
}

export function deleteDriver(id: string) {
  return apiFetch<DataEnvelope<null>>(`/api/drivers/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export async function listDriverCompensations(driverId: string) {
  return (await apiFetch<ListEnvelope<DriverCompensation>>(`/api/drivers/${encodeURIComponent(driverId)}/compensations`)).data;
}

export function setDriverCompensation(driverId: string, wilayaId: number, feePerDelivery: number) {
  return apiFetch<DataEnvelope<DriverCompensation>>(`/api/drivers/${encodeURIComponent(driverId)}/compensations/${wilayaId}`, json({ method: "PUT", body: JSON.stringify({ feePerDelivery }) }));
}

export function deleteDriverCompensation(driverId: string, wilayaId: number) {
  return apiFetch<DataEnvelope<null>>(`/api/drivers/${encodeURIComponent(driverId)}/compensations/${wilayaId}`, { method: "DELETE" });
}

export function createDriverPayment(body: { driverId: string; type: DriverPaymentType; shipmentIds: string[]; notes?: string }) {
  return apiFetch<DataEnvelope<DriverPayment>>("/api/driver-payments", json({ method: "POST", body: JSON.stringify(body) }));
}

export async function listDriverPayments(driverId: string) {
  return (await apiFetch<ListEnvelope<DriverPayment>>(`/api/driver-payments/${encodeURIComponent(driverId)}`)).data;
}

export async function listPendingSettlements(driverId: string) {
  return (await apiFetch<ListEnvelope<PendingSettlement>>(`/api/driver-payments/${encodeURIComponent(driverId)}/pending`)).data;
}

// ─── Delivery Company API ─────────────────────────────────────────────────────

export async function listDeliveryCompanies(params: { limit: number; offset: number; active?: boolean }) {
  const query = new URLSearchParams({
    limit: String(params.limit),
    offset: String(params.offset),
  });
  if (params.active !== undefined) query.set("active", String(params.active));
  return apiFetch<ListEnvelope<DeliveryCompany>>(`/api/delivery-companies?${query}`);
}

export async function listAllDeliveryCompanies() {
  const rows: DeliveryCompany[] = [];
  const limit = 100;
  for (let offset = 0; ; offset += limit) {
    const response = await listDeliveryCompanies({ limit, offset });
    rows.push(...response.data);
    if (response.data.length < limit) return rows;
  }
}

export function createDeliveryCompany(body: Partial<DeliveryCompany>) {
  return apiFetch<DataEnvelope<DeliveryCompany>>("/api/delivery-companies", json({ method: "POST", body: JSON.stringify(body) }));
}

export function updateDeliveryCompany(id: string, body: Partial<DeliveryCompany>) {
  return apiFetch<DataEnvelope<DeliveryCompany>>(`/api/delivery-companies/${encodeURIComponent(id)}`, json({ method: "PATCH", body: JSON.stringify(body) }));
}

// ─── Stop Desks ───────────────────────────────────────────────────────────────

export async function fetchCompanyStopDesks(companyId: string, opts?: { wilayaId?: number; activeOnly?: boolean }) {
  const params = new URLSearchParams();
  if (opts?.wilayaId != null) params.set("wilayaId", String(opts.wilayaId));
  if (opts?.activeOnly === false) params.set("activeOnly", "false");
  const qs = params.toString() ? `?${params.toString()}` : "";
  return (await apiFetch<DataEnvelope<{ stopDesks: StopDesk[]; total: number; company: { id: string; name: string; code: string } }>>(`/api/delivery-companies/${encodeURIComponent(companyId)}/stop-desks${qs}`)).data.stopDesks;
}

export async function syncCompanyStopDesks(companyId: string) {
  return (await apiFetch<DataEnvelope<{ total: number; removed: number; unplaced: number; syncedAt: string | null }>>(`/api/delivery-companies/${encodeURIComponent(companyId)}/sync-stop-desks`, json({ method: "POST", body: "{}" }))).data;
}

/** The company with its map of places. */
export async function getDeliveryCompany(companyId: string) {
  return (await apiFetch<DataEnvelope<DeliveryCompany & { places: CarrierPlacesSummary }>>(`/api/delivery-companies/${encodeURIComponent(companyId)}`)).data;
}

/** What the company charges the store, by wilaya, from its map of places. */
export async function getCompanyRates(companyId: string) {
  return (await apiFetch<DataEnvelope<WilayaRates[]>>(`/api/delivery-companies/${encodeURIComponent(companyId)}/rates`)).data;
}

/** Read the carrier's list of places again; answers the map as read now. */
export async function syncCompanyPlaces(companyId: string) {
  return (await apiFetch<DataEnvelope<CarrierPlacesSummary>>(`/api/delivery-companies/${encodeURIComponent(companyId)}/sync-places`, json({ method: "POST", body: "{}" }))).data;
}

export async function toggleCompanyStopDesk(companyId: string, code: string) {
  return (await apiFetch<DataEnvelope<{ code: string; active: boolean }>>(`/api/delivery-companies/${encodeURIComponent(companyId)}/stop-desks/${encodeURIComponent(code)}/toggle`, json({ method: "PATCH", body: "{}" }))).data;
}

// ─── Carrier Connection ───────────────────────────────────────────────────────

export interface ConnectionCheckResult {
  companyId: string;
  companyName: string;
  companyCode: string;
  ok: boolean;
  code: string;
  message: string;
  details?: { servedWilayaIds?: number[]; servedWilayaCount?: number } & Record<string, unknown>;
}

export interface ShipmentSyncSummary {
  /** Shipments whose history was read now. */
  synced: number;
  /** New statuses recorded across them. */
  recorded: number;
  /** Milestones reached (delivered, returned…). */
  reached: number;
  /** More open shipments wait for the next sync. */
  moreRemain: boolean;
}

/** Read the carrier's history of this company's open shipments now, the longest unchecked first. */
export async function syncCompanyShipments(companyId: string) {
  return (await apiFetch<DataEnvelope<ShipmentSyncSummary>>(`/api/delivery-companies/${encodeURIComponent(companyId)}/sync-shipments`, { method: "POST" })).data;
}

// ─── Webhook Management ───────────────────────────────────────────────────────

export async function registerZrWebhook(companyId: string) {
  return await apiFetch<{ success: boolean; webhookUrl: string; endpointId: string }>(`/api/delivery-companies/${encodeURIComponent(companyId)}/webhook/register`, json({ method: "POST", body: "{}" }));
}

export async function unregisterZrWebhook(companyId: string) {
  return await apiFetch<{ success: boolean }>(`/api/delivery-companies/${encodeURIComponent(companyId)}/webhook/register`, { method: "DELETE" });
}

export async function saveYalidineSecret(companyId: string, secret: string) {
  return await apiFetch<{ success: boolean }>(`/api/delivery-companies/${encodeURIComponent(companyId)}/webhook/secret`, json({ method: "PATCH", body: JSON.stringify({ secret }) }));
}

/** Turn on a carrier's webhook it registers through its API (E-com): `replace` replaces the account's webhook going elsewhere. */
export async function registerCarrierWebhook(companyId: string, options: { replace?: boolean } = {}) {
  return await apiFetch<{ success: boolean; webhookUrl: string; test?: { ok: boolean; detail: string | null } }>(
    `/api/delivery-companies/${encodeURIComponent(companyId)}/webhook/register`,
    json({ method: "POST", body: JSON.stringify(options.replace ? { replace: true } : {}) }),
  );
}

export async function unregisterCarrierWebhook(companyId: string) {
  return await apiFetch<{ success: boolean; removedAtCarrier?: boolean }>(`/api/delivery-companies/${encodeURIComponent(companyId)}/webhook/register`, { method: "DELETE" });
}

// ─── Webhook Events ────────────────────────────────────────────────────────────

export interface WebhookEventRow {
  id: string;
  provider: "zr_express" | "yalidine";
  eventId: string;
  tracking: string | null;
  eventType: string;
  /** What processing it came to — `unmapped` on rows from before the inbox. */
  result: InboxResult | "unmapped";
  reason: string | null;
  errorMsg: string | null;
  shipmentId: string | null;
  orderId: string | null;
  orderNumber: string | null;
  attempts: number;
  nextAttemptAt: string | null;
  processedAt: string | null;
  createdAt: string;
}

export interface WebhookEventsPage {
  events: WebhookEventRow[];
  total: number;
}

export async function listCompanyWebhookEvents(
  companyId: string,
  opts: { limit?: number; offset?: number; result?: WebhookEventRow["result"] } = {},
) {
  const qs = new URLSearchParams();
  if (opts.limit != null) qs.set("limit", String(opts.limit));
  if (opts.offset != null) qs.set("offset", String(opts.offset));
  if (opts.result) qs.set("result", opts.result);
  const query = qs.toString();
  return (
    await apiFetch<DataEnvelope<WebhookEventsPage>>(
      `/api/delivery-companies/${encodeURIComponent(companyId)}/webhook/events${query ? `?${query}` : ""}`,
    )
  ).data;
}

/** Process an event that went wrong again now — after fixing what stopped it. */
export async function retryWebhookEvent(companyId: string, eventId: string) {
  return (
    await apiFetch<DataEnvelope<{ result: WebhookEventRow["result"]; errorMsg: string | null; shipmentId: string | null }>>(
      `/api/delivery-companies/${encodeURIComponent(companyId)}/webhook/events/${encodeURIComponent(eventId)}/retry`,
      { method: "POST" },
    )
  ).data;
}

// ─── Shipping Profiles ────────────────────────────────────────────────────────

export async function listShippingProfiles() {
  return (await apiFetch<ListEnvelope<ShippingProfile>>("/api/shipping-profiles")).data;
}

export async function getShippingProfile(id: string) {
  return (await apiFetch<DataEnvelope<ShippingProfileWithRules>>(`/api/shipping-profiles/${encodeURIComponent(id)}`)).data;
}

export function createShippingProfile(body: { name: string; isDefault?: boolean; notes?: string | null }) {
  return apiFetch<DataEnvelope<ShippingProfileWithRules>>("/api/shipping-profiles", json({ method: "POST", body: JSON.stringify(body) }));
}

export function updateShippingProfile(id: string, body: { name?: string; isDefault?: boolean; notes?: string | null }) {
  return apiFetch<DataEnvelope<ShippingProfileWithRules>>(`/api/shipping-profiles/${encodeURIComponent(id)}`, json({ method: "PATCH", body: JSON.stringify(body) }));
}

export function deleteShippingProfile(id: string) {
  return apiFetch<DataEnvelope<null>>(`/api/shipping-profiles/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function setShippingRules(profileId: string, rules: ShippingRuleDraft[]) {
  return apiFetch<DataEnvelope<ShippingProfileWithRules>>(`/api/shipping-profiles/${encodeURIComponent(profileId)}/rules`, json({ method: "PUT", body: JSON.stringify({ rules }) }));
}

export async function listShippingRuleCommunes(profileId: string, wilayaId: number) {
  return (await apiFetch<DataEnvelope<CommuneOverride[]>>(`/api/shipping-profiles/${encodeURIComponent(profileId)}/rules/${wilayaId}/communes`)).data;
}

export function setCommuneOverride(profileId: string, wilayaId: number, communeId: string, data: Partial<CommuneOverrideDraft>) {
  return apiFetch<DataEnvelope<null>>(`/api/shipping-profiles/${encodeURIComponent(profileId)}/rules/${wilayaId}/communes/${encodeURIComponent(communeId)}`, json({ method: "PUT", body: JSON.stringify(data) }));
}

export function deleteCommuneOverride(profileId: string, wilayaId: number, communeId: string) {
  return apiFetch<DataEnvelope<null>>(`/api/shipping-profiles/${encodeURIComponent(profileId)}/rules/${wilayaId}/communes/${encodeURIComponent(communeId)}`, { method: "DELETE" });
}

export interface ShippingRuleDraft {
  wilayaId: number;
  homePrice: number;
  stopDeskPrice: number;
  homeEnabled: boolean;
  stopDeskEnabled: boolean;
}

export interface CommuneOverrideDraft {
  homeEnabled?: boolean | null;
  stopDeskEnabled?: boolean | null;
  homePrice?: number | null;
  stopDeskPrice?: number | null;
}

// ─── Copying a delivery company's rates into a profile ───────────────────────

/** How a carrier's price becomes the customer's: an amount added, then rounded up. */
export interface CarrierPricingDraft {
  companyId: string;
  add: number;
  roundTo: 0 | 10 | 50 | 100;
}

/** What copying the company's rates would make of each wilaya. Writes nothing. */
export async function previewCarrierCopy(profileId: string, body: CarrierPricingDraft) {
  return (await apiFetch<DataEnvelope<CarrierCopyPreview>>(`/api/shipping-profiles/${encodeURIComponent(profileId)}/carrier-rates/preview`, json({ method: "POST", body: JSON.stringify(body) }))).data;
}

/** Copy the company's rates into the profile, replacing its prices. */
export async function copyCarrierRates(profileId: string, body: CarrierPricingDraft) {
  return (await apiFetch<DataEnvelope<ShippingProfileWithRules>>(`/api/shipping-profiles/${encodeURIComponent(profileId)}/carrier-rates`, json({ method: "PUT", body: JSON.stringify(body) }))).data;
}

export async function getDeliveryResults(days: ResultWindow) {
  return (await apiFetch<DataEnvelope<DeliveryResults>>(`/api/analytics/deliveries?days=${days}`)).data;
}

/** The same parcels by the day they were sent, for one carrier and one wilaya; empty is all of them. */
export async function getDeliveryDays({ days, carrier, wilaya }: ResultsView) {
  const query = new URLSearchParams({ days: String(days), ...(carrier && { carrier }), ...(wilaya && { wilaya }) });
  return (await apiFetch<DataEnvelope<DeliveryDays>>(`/api/analytics/deliveries/days?${query}`)).data;
}
