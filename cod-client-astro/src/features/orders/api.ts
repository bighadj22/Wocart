import { apiFetch, apiFetchBlob } from "@/lib/api";
import { exportPage, saveFile, type ExportPage } from "@/lib/export";
import type {
  AbandonedOrder,
  AbandonedStats,
  CheckoutStatus,
  ContactChannel,
  FollowUpMember,
  RecoveryView,
  BulkHandoff,
  Customer,
  DeliveryCompany,
  DeliveryType,
  Driver,
  ExportedOrder,
  HandoffItem,
  OrderDetail,
  OrderListItem,
  OrderPage,
  OrderStage,
  OrderStageCounts,
  OrderStatus,
  Product,
  Shipment,
  ShipmentKind,
  ShipmentRemark,
  ShippingRule,
  StopDesk,
  OrderRemoval,
  PaymentMethod,
} from "./types";
import type { MerchantReport } from "../../../../cod-shared/shipments/merchant-reports";
import type { CallList } from "../../../../cod-shared/orders/calls";
import type { SeenOrder } from "../../../../cod-shared/orders/lifecycle";

interface ListEnvelope<T> {
  success: boolean;
  data: T[];
  count?: number;
  total?: number;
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

/** What narrows the order list — the server filters, so every order is reachable. */
export interface OrderQuery {
  /** One stage or several (a work queue). */
  stages?: readonly OrderStage[];
  attention?: boolean;
  flagged?: boolean;
  /** Only open orders whose phone placed another open order within 24 hours. */
  samePhone?: boolean;
  /** Only repeat orders Meta was never sent a Purchase for. */
  metaHeldBack?: boolean;
  /** Only orders from these channels (`unknown`: not known). */
  channels?: readonly string[];
  kind?: ShipmentKind;
  orderType?: "online" | "offline";
  /** Cash on delivery, or one provider. */
  paymentMethod?: PaymentMethod;
  wilayaId?: number;
  search?: string;
  /** The archived orders alone, instead of the working list. */
  archived?: boolean;
  /** Only orders with this team member, or `none`: with nobody. */
  assignee?: string;
  /** Only orders whose customer asked to be called back, still waiting; soonest first. */
  callbacks?: boolean;
  /** One of the confirmation team's queues. */
  team?: "unassigned" | "needs_manager" | "former";
  /** Only orders on no answer after this many calls; 3 takes every later call too. */
  calls?: CallList;
  limit?: number;
  cursor?: string | null;
}

/** The filters and the page as the server takes them. */
function searchOf(params: OrderQuery): URLSearchParams {
  const query = new URLSearchParams();
  if (params.limit) query.set("limit", String(params.limit));
  if (params.stages?.length) query.set("stage", params.stages.join(","));
  if (params.attention !== undefined) query.set("attention", String(params.attention));
  if (params.flagged) query.set("flagged", "true");
  if (params.samePhone) query.set("samePhone", "true");
  if (params.metaHeldBack) query.set("metaHeldBack", "true");
  if (params.channels?.length) query.set("channel", params.channels.join(","));
  if (params.kind) query.set("kind", params.kind);
  if (params.orderType) query.set("orderType", params.orderType);
  if (params.paymentMethod) query.set("paymentMethod", params.paymentMethod);
  if (params.wilayaId) query.set("wilayaId", String(params.wilayaId));
  if (params.search?.trim()) query.set("search", params.search.trim());
  if (params.archived) query.set("archived", "only");
  if (params.assignee) query.set("assignee", params.assignee);
  if (params.callbacks) query.set("callback", "set");
  if (params.team) query.set("team", params.team);
  if (params.calls) query.set("calls", String(params.calls));
  if (params.cursor) query.set("cursor", params.cursor);
  return query;
}

export async function listOrders(params: OrderQuery = {}): Promise<OrderPage> {
  const page = await apiFetch<ListEnvelope<OrderListItem> & { nextCursor: string | null }>(`/api/orders?${searchOf({ ...params, limit: params.limit ?? 25 })}`);
  return { orders: page.data, nextCursor: page.nextCursor };
}

/** The next orders of a file, each with what it sold. The server sizes its pages. */
export async function exportOrders(params: Omit<OrderQuery, "limit">): Promise<ExportPage<ExportedOrder>> {
  return exportPage(await apiFetch(`/api/orders/export?${searchOf({ ...params, limit: undefined })}`));
}

/** Every order counted by stage (the overview), or only the working list's (`working`), archived ones left out. */
export async function getOrderStageCounts(options: { working?: boolean } = {}) {
  const query = options.working ? "?archived=exclude" : "";
  return (await apiFetch<DataEnvelope<OrderStageCounts>>(`/api/analytics/order-stages${query}`)).data;
}

export async function getOrder(id: string) {
  return (await apiFetch<DataEnvelope<OrderDetail>>(`/api/orders/${encodeURIComponent(id)}`)).data;
}

/** `seen`: the order as shown, its status and calls without an answer; a move on an order that changed since is refused (ORDER_CHANGED). */
export function updateOrderStatus(id: string, status: OrderStatus, seen?: SeenOrder) {
  return apiFetch<DataEnvelope<null>>(`/api/orders/${encodeURIComponent(id)}/status`, json({ method: "PATCH", body: JSON.stringify({ status, seen }) }));
}

export async function updateOrder(id: string, body: Record<string, unknown>) {
  return (await apiFetch<DataEnvelope<OrderDetail>>(`/api/orders/${encodeURIComponent(id)}`, json({ method: "PATCH", body: JSON.stringify(body) }))).data;
}

export function deleteOrder(id: string) {
  return apiFetch<DataEnvelope<null>>(`/api/orders/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export async function getOrderRemoval(id: string) {
  return (await apiFetch<DataEnvelope<OrderRemoval>>(`/api/orders/${encodeURIComponent(id)}/removal`)).data;
}

export async function archiveOrder(id: string) {
  return (await apiFetch<DataEnvelope<{ archivedAt: string | null }>>(`/api/orders/${encodeURIComponent(id)}/archive`, { method: "POST" })).data;
}

export async function unarchiveOrder(id: string) {
  return (await apiFetch<DataEnvelope<{ archivedAt: string | null }>>(`/api/orders/${encodeURIComponent(id)}/unarchive`, { method: "POST" })).data;
}

export function setLineReturn(orderId: string, lineId: string, returnedQuantity: number) {
  return apiFetch<DataEnvelope<unknown>>(
    `/api/orders/${encodeURIComponent(orderId)}/products/${encodeURIComponent(lineId)}/return`,
    json({ method: "PATCH", body: JSON.stringify({ returnedQuantity }) }),
  );
}

/** Writes down money given back; it moves none. `refunded`: what the payment showed as given back, so one press counts once. */
export function recordRefund(orderId: string, paymentId: string, body: { amount: number; refunded: number }) {
  return apiFetch<DataEnvelope<unknown>>(`/api/orders/${encodeURIComponent(orderId)}/payments/${encodeURIComponent(paymentId)}/refunds`, json({ method: "POST", body: JSON.stringify(body) }));
}

// ─── Handing orders to delivery ─────────────────────────────────────────────

export interface CarrierHandoff {
  kind: "carrier";
  companyId: string;
  deliveryType?: DeliveryType;
  stationCode?: string;
  weight?: number;
  fragile?: boolean;
  remarks?: string;
}

/** The store's driver delivers to the customer's address: no delivery type or stop desk to choose. */
export interface DriverHandoff {
  kind: "driver";
  driverId: string;
}

/** Hand one ready order to a carrier or to the store's driver. */
export async function handOffOrder(orderId: string, handoff: CarrierHandoff | DriverHandoff) {
  return (await apiFetch<DataEnvelope<HandoffItem>>(`/api/orders/${encodeURIComponent(orderId)}/shipment`, json({ method: "POST", body: JSON.stringify(handoff) }))).data;
}

export async function handOffToCarrier(companyId: string, orderIds: string[]) {
  return (await apiFetch<DataEnvelope<BulkHandoff>>("/api/shipments/bulk", json({ method: "POST", body: JSON.stringify({ companyId, orderIds }) }))).data;
}

/** As many orders as one request may give to a driver. */
const HANDOFF_MAX = 100;

/**
 * Gives these orders to a driver, a hundred at a time, as one result. When a
 * later hundred cannot be sent, its orders come back refused with the reason:
 * the ones before it are already the driver's.
 */
export async function handOffToDriver(driverId: string, orderIds: string[]) {
  const outcome: BulkHandoff = { results: [], summary: { accepted: 0, unknown: 0, refused: 0 } };
  for (let at = 0; at < orderIds.length; at += HANDOFF_MAX) {
    const batch = orderIds.slice(at, at + HANDOFF_MAX);
    const { results, summary } = await apiFetch<DataEnvelope<BulkHandoff>>("/api/shipments/driver-bulk", json({ method: "POST", body: JSON.stringify({ driverId, orderIds: batch }) }))
      .then(({ data }) => data)
      .catch((cause: Error & { code?: string }): BulkHandoff => {
        if (at === 0) throw cause;
        const error = { code: cause.code ?? "UNKNOWN", message: cause.message };
        return { results: batch.map((orderId) => ({ orderId, orderNumber: null, outcome: "refused", error })), summary: { accepted: 0, unknown: 0, refused: batch.length } };
      });
    outcome.results.push(...results);
    for (const key of ["accepted", "unknown", "refused"] as const) outcome.summary[key] += summary[key];
  }
  return outcome;
}

// ─── Acting on a shipment ───────────────────────────────────────────────────

const shipmentPath = (id: string, action = "") => `/api/shipments/${encodeURIComponent(id)}${action}`;

export function validateShipment(id: string) {
  return apiFetch<DataEnvelope<unknown>>(shipmentPath(id, "/validate"), json({ method: "POST", body: "{}" }));
}

export function updateParcel(id: string, changes: Record<string, unknown>) {
  return apiFetch<DataEnvelope<unknown>>(shipmentPath(id), json({ method: "PATCH", body: JSON.stringify(changes) }));
}

export function voidShipment(id: string) {
  return apiFetch<DataEnvelope<unknown>>(shipmentPath(id, "/void"), { method: "POST" });
}

export type Resolution = { action: "lookup" } | { action: "attach"; trackingNumber: string } | { action: "release" };

/** released: no parcel, the order can be shipped again · not_found: the carrier has none under the order number · accepted / unknown: the parcel's outcome now. */
export async function resolveHandoff(id: string, resolution: Resolution) {
  return (
    await apiFetch<DataEnvelope<{ outcome: "released" | "not_found" | "accepted" | "unknown"; shipment?: Shipment; message?: string }>>(
      shipmentPath(id, "/resolve"),
      json({ method: "POST", body: JSON.stringify(resolution) }),
    )
  ).data;
}

export function reportShipmentEvent(id: string, report: { status: MerchantReport; reason?: string }) {
  return apiFetch<DataEnvelope<unknown>>(shipmentPath(id, "/events"), json({ method: "POST", body: JSON.stringify(report) }));
}

export function syncShipment(id: string) {
  return apiFetch<DataEnvelope<unknown>>(shipmentPath(id, "/sync"), { method: "POST" });
}

export function askReturn(id: string) {
  return apiFetch<DataEnvelope<unknown>>(shipmentPath(id, "/ask-return"), { method: "POST" });
}

export function requestNewAttempt(id: string) {
  return apiFetch<DataEnvelope<unknown>>(shipmentPath(id, "/request-new-attempt"), { method: "POST" });
}

export function confirmReturn(id: string) {
  return apiFetch<DataEnvelope<unknown>>(shipmentPath(id, "/confirm-return"), { method: "POST" });
}

export async function listRemarks(id: string) {
  return (await apiFetch<DataEnvelope<ShipmentRemark[]>>(shipmentPath(id, "/remarks"))).data;
}

export function addRemark(id: string, content: string) {
  return apiFetch<DataEnvelope<unknown>>(shipmentPath(id, "/remarks"), json({ method: "POST", body: JSON.stringify({ content }) }));
}

export async function downloadLabel(shipment: Pick<Shipment, "id" | "trackingNumber">) {
  saveFile(await apiFetchBlob(shipmentPath(shipment.id, "/label")), `${shipment.trackingNumber ?? shipment.id}-label.pdf`);
}

export async function listDrivers() {
  return (await apiFetch<ListEnvelope<Driver>>("/api/drivers?limit=100&offset=0")).data;
}

export async function listDeliveryCompanies(active = true) {
  return (await apiFetch<ListEnvelope<DeliveryCompany>>(`/api/delivery-companies?active=${active}&limit=100&offset=0`)).data;
}

export async function listStopDesks(companyId: string, wilayaId?: number) {
  const query = new URLSearchParams({ activeOnly: "true" });
  if (wilayaId) query.set("wilayaId", String(wilayaId));
  const response = await apiFetch<DataEnvelope<{ stopDesks: StopDesk[] }>>(`/api/delivery-companies/${encodeURIComponent(companyId)}/stop-desks?${query}`);
  return response.data.stopDesks;
}

export async function listCustomers(search = "") {
  const query = new URLSearchParams({ limit: "50", offset: "0" });
  if (search) query.set("search", search);
  return (await apiFetch<ListEnvelope<Customer>>(`/api/customers?${query}`)).data;
}

/** Active products matching what the merchant typed (by name or SKU), a short list. */
export async function searchProducts(search: string) {
  const query = new URLSearchParams({ status: "ACTIVE", limit: "20", offset: "0" });
  if (search) query.set("search", search);
  return (await apiFetch<ListEnvelope<Product>>(`/api/products?${query}`)).data;
}

/** These products, each with its variants; a product that no longer exists is left out. */
export async function productsByIds(ids: readonly string[]) {
  const found = await Promise.all(
    [...new Set(ids)].map((id) =>
      apiFetch<DataEnvelope<Product>>(`/api/products/${encodeURIComponent(id)}`)
        .then((response) => response.data)
        .catch(() => null),
    ),
  );
  return found.filter((product): product is Product => product !== null);
}


/** Why delivery is free on an order being entered. */
export type FreeDelivery = { by: "threshold"; threshold: number } | { by: "offer"; offerId: string; offerName: string | null };

/** What delivery costs on an order being entered, as the store's checkout decides it. */
export type DeliveryQuote = { available: false } | { available: true; rate: number; fee: number; free: FreeDelivery | null };

export async function quoteDelivery(body: {
  lines: Array<{ productId: string; variantId?: string | null; quantity: number }>;
  subtotal: number;
  wilayaId: number;
  communeId?: string | null;
  deliveryType: "home" | "stop_desk";
}): Promise<DeliveryQuote> {
  return (await apiFetch<DataEnvelope<DeliveryQuote>>("/api/orders/delivery-quote", json({ method: "POST", body: JSON.stringify(body) }))).data;
}

/** A line an order's lines edit asks for: one of its lines by `id`, or a product to add. */
export type LineEditRequest = { id: string; variantId?: string | null; quantity: number } | { productId: string; variantId: string | null; quantity: number };

export interface LinesQuoteLine {
  /** Null for a line the edit adds. */
  id: string | null;
  change: "kept" | "changed" | "added";
  variantChanged: boolean;
  productId: string | null;
  variantId: string | null;
  productName: string;
  variantLabel: string | null;
  sku: string | null;
  quantity: number;
  pricePerUnit: number;
  lineTotal: number;
  discount: number;
  offerId: string | null;
  offerName: string | null;
  reward: boolean;
}

/** How one item's stock would move: + back in stock, − taken out. */
export interface LinesStockChange {
  productId: string;
  variantId: string | null;
  delta: number;
  available: number;
}

/** What editing an order's lines would give, priced by the server. */
export interface LinesQuote {
  /** In the order asked. */
  lines: LinesQuoteLine[];
  removed: Array<{ id: string; productName: string; variantLabel: string | null; quantity: number; reward: boolean }>;
  price: number;
  couponDiscount: number;
  deliveryFee: number;
  total: number;
  before: { price: number; couponDiscount: number; deliveryFee: number; total: number };
  stock: LinesStockChange[];
  shortfalls: LinesStockChange[];
  changed: boolean;
  /** The store's fee for these lines at the order's destination; null without a wilaya. */
  deliveryQuote: DeliveryQuote | null;
}

export async function quoteOrderLines(orderId: string, body: { lines: LineEditRequest[]; deliveryFee?: number }): Promise<LinesQuote> {
  return (await apiFetch<DataEnvelope<LinesQuote>>(`/api/orders/${encodeURIComponent(orderId)}/lines/quote`, json({ method: "POST", body: JSON.stringify(body) }))).data;
}

/** `seen`: the order as shown and the total quoted; an order that changed since is refused (ORDER_CHANGED). */
export async function editOrderLines(orderId: string, body: { lines: LineEditRequest[]; deliveryFee?: number; seen: { updatedAt: string; total: number } }): Promise<OrderDetail> {
  return (await apiFetch<DataEnvelope<OrderDetail>>(`/api/orders/${encodeURIComponent(orderId)}/lines`, json({ method: "PUT", body: JSON.stringify(body) }))).data;
}

export async function createOrder(body: Record<string, unknown>) {
  return (await apiFetch<DataEnvelope<{ id: string; orderNumber: string }>>("/api/orders", json({ method: "POST", body: JSON.stringify(body) }))).data;
}

export interface AbandonedQuery {
  view: RecoveryView;
  search?: string;
  /** A member's id, or "none". */
  assignee?: string;
  limit: number;
  offset: number;
}

export async function listAbandonedOrders({ limit, offset, ...filters }: AbandonedQuery) {
  const query = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  for (const [key, value] of Object.entries(filters)) if (value) query.set(key, value);
  const { data, total } = await apiFetch<{ success: boolean; data: AbandonedOrder[]; total: number }>(`/api/abandoned-orders?${query}`);
  return { rows: data, total };
}

export async function getAbandonedStats() {
  return (await apiFetch<DataEnvelope<AbandonedStats>>("/api/abandoned-orders/stats")).data;
}

/** The members an abandoned order can be given to. */
export async function listFollowUpMembers() {
  return (await apiFetch<DataEnvelope<FollowUpMember[]>>("/api/abandoned-orders/members")).data;
}

const abandonedPath = (id: string) => `/api/abandoned-orders/${encodeURIComponent(id)}`;

export async function getAbandonedOrder(id: string) {
  return (await apiFetch<DataEnvelope<AbandonedOrder>>(abandonedPath(id))).data;
}

export async function updateAbandonedOrder(id: string, changes: { status?: CheckoutStatus; note?: string; assigneeId?: string | null }) {
  return (await apiFetch<DataEnvelope<AbandonedOrder>>(abandonedPath(id), json({ method: "PATCH", body: JSON.stringify(changes) }))).data;
}

/** The member called or wrote to the shopper. */
export async function recordAbandonedContact(id: string, channel: ContactChannel) {
  return (await apiFetch<DataEnvelope<AbandonedOrder>>(`${abandonedPath(id)}/contacts`, json({ method: "POST", body: JSON.stringify({ channel }) }))).data;
}

export async function deleteAbandonedOrder(id: string) {
  await apiFetch(abandonedPath(id), { method: "DELETE" });
}
