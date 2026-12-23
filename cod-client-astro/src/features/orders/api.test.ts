import { beforeEach, describe, expect, it, vi } from "vitest";

const seam = vi.hoisted(() => ({ apiFetch: vi.fn(), apiFetchBlob: vi.fn() }));
vi.mock("@/lib/api", () => ({ apiFetch: seam.apiFetch, apiFetchBlob: seam.apiFetchBlob }));

import {
  addRemark,
  askReturn,
  confirmReturn,
  exportOrders,
  getOrderStageCounts,
  handOffOrder,
  handOffToCarrier,
  handOffToDriver,
  listOrders,
  listRemarks,
  reportShipmentEvent,
  requestNewAttempt,
  resolveHandoff,
  setLineReturn,
  syncShipment,
  updateOrderStatus,
  updateParcel,
  validateShipment,
  voidShipment,
} from "./api";

const body = () => JSON.parse(seam.apiFetch.mock.lastCall![1].body);

describe("the orders API seam", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    seam.apiFetch.mockResolvedValue({ success: true, data: [], nextCursor: null });
  });

  it("asks the server for a queue: several stages, the filters, a page", async () => {
    seam.apiFetch.mockResolvedValue({ success: true, data: [{ id: "o1" }], count: 1, nextCursor: "c2" });
    const page = await listOrders({ stages: ["new", "unreachable"], attention: true, kind: "driver", orderType: "offline", wilayaId: 16, search: " 0551 ", limit: 25, cursor: "c1" });
    expect(seam.apiFetch).toHaveBeenCalledWith("/api/orders?limit=25&stage=new%2Cunreachable&attention=true&kind=driver&orderType=offline&wilayaId=16&search=0551&cursor=c1");
    expect(page).toEqual({ orders: [{ id: "o1" }], nextCursor: "c2" });
  });

  it("asks for a file's orders with the list's filters; the server sizes the pages", async () => {
    seam.apiFetch.mockResolvedValue({ success: true, data: [{ id: "o1" }], nextCursor: null, total: 1 });
    const query = { stages: ["new" as const], assignee: "none", limit: 25, cursor: "c1" };
    expect(await exportOrders(query)).toEqual({ rows: [{ id: "o1" }], next: null, total: 1 });
    expect(seam.apiFetch).toHaveBeenCalledWith("/api/orders/export?stage=new&assignee=none&cursor=c1");
  });

  it("sends nothing it was not given", async () => {
    await listOrders();
    expect(seam.apiFetch).toHaveBeenCalledWith("/api/orders?limit=25");
  });

  it("reads the counts by stage", async () => {
    seam.apiFetch.mockResolvedValue({ success: true, data: { stages: [], needsAttention: 0 } });
    await expect(getOrderStageCounts()).resolves.toEqual({ stages: [], needsAttention: 0 });
    expect(seam.apiFetch).toHaveBeenCalledWith("/api/analytics/order-stages");
  });

  it("moves an order's status and records units refused at the door", async () => {
    await updateOrderStatus("o/1", "confirmed");
    expect(seam.apiFetch).toHaveBeenLastCalledWith("/api/orders/o%2F1/status", expect.objectContaining({ method: "PATCH" }));
    expect(body()).toEqual({ status: "confirmed" });
    await updateOrderStatus("o/1", "unreachable", { status: "unreachable", unansweredCalls: 2 });
    expect(body()).toEqual({ status: "unreachable", seen: { status: "unreachable", unansweredCalls: 2 } });
    await setLineReturn("o/1", "l1", 2);
    expect(seam.apiFetch).toHaveBeenLastCalledWith("/api/orders/o%2F1/products/l1/return", expect.objectContaining({ method: "PATCH" }));
    expect(body()).toEqual({ returnedQuantity: 2 });
  });

  it("hands orders off — one, or many to a carrier or a driver", async () => {
    await handOffOrder("o/1", { kind: "carrier", companyId: "yal", stationCode: "160101" });
    expect(seam.apiFetch).toHaveBeenLastCalledWith("/api/orders/o%2F1/shipment", expect.objectContaining({ method: "POST" }));
    expect(body()).toEqual({ kind: "carrier", companyId: "yal", stationCode: "160101" });
    await handOffOrder("o1", { kind: "driver", driverId: "dr1" });
    expect(body()).toEqual({ kind: "driver", driverId: "dr1" });
    await handOffToCarrier("yal", ["o1", "o2"]);
    expect(seam.apiFetch).toHaveBeenLastCalledWith("/api/shipments/bulk", expect.objectContaining({ method: "POST" }));
    expect(body()).toEqual({ companyId: "yal", orderIds: ["o1", "o2"] });
    seam.apiFetch.mockResolvedValueOnce({ data: { results: [], summary: { accepted: 1, unknown: 0, refused: 0 } } });
    await handOffToDriver("dr1", ["o3"]);
    expect(seam.apiFetch).toHaveBeenLastCalledWith("/api/shipments/driver-bulk", expect.objectContaining({ method: "POST" }));
    expect(body()).toEqual({ driverId: "dr1", orderIds: ["o3"] });
  });

  it("gives a driver more than a hundred orders in several requests, as one result", async () => {
    const ids = Array.from({ length: 230 }, (_, n) => `o${n}`);
    const sent: string[][] = [];
    seam.apiFetch.mockImplementation(async (_path: string, init: RequestInit) => {
      const { orderIds } = JSON.parse(String(init.body));
      sent.push(orderIds);
      return { data: { results: orderIds.map((orderId: string) => ({ orderId, outcome: "accepted" })), summary: { accepted: orderIds.length - 1, unknown: 0, refused: 1 } } };
    });
    const outcome = await handOffToDriver("dr1", ids);
    expect(sent.map((batch) => batch.length)).toEqual([100, 100, 30]);
    expect(sent.flat()).toEqual(ids);
    expect(outcome.results).toHaveLength(230);
    expect(outcome.summary).toEqual({ accepted: 227, unknown: 0, refused: 3 });
  });

  it("tells which orders a driver did not get when a later request fails", async () => {
    const ids = Array.from({ length: 101 }, (_, n) => `o${n}`);
    seam.apiFetch.mockResolvedValueOnce({ data: { results: [], summary: { accepted: 100, unknown: 0, refused: 0 } } });
    seam.apiFetch.mockRejectedValueOnce(Object.assign(new Error("Driver is off"), { code: "DRIVER_INACTIVE" }));
    const outcome = await handOffToDriver("dr1", ids);
    expect(outcome.summary).toEqual({ accepted: 100, unknown: 0, refused: 1 });
    expect(outcome.results).toEqual([{ orderId: "o100", orderNumber: null, outcome: "refused", error: { code: "DRIVER_INACTIVE", message: "Driver is off" } }]);
    seam.apiFetch.mockRejectedValueOnce(new Error("offline"));
    await expect(handOffToDriver("dr1", ["o1"])).rejects.toThrow("offline");
  });

  it("acts on a shipment at its own address", async () => {
    const calls: Array<[() => Promise<unknown>, string, string]> = [
      [() => validateShipment("s/1"), "/api/shipments/s%2F1/validate", "POST"],
      [() => updateParcel("s/1", { phone: "0551" }), "/api/shipments/s%2F1", "PATCH"],
      [() => voidShipment("s/1"), "/api/shipments/s%2F1/void", "POST"],
      [() => resolveHandoff("s/1", { action: "release" }), "/api/shipments/s%2F1/resolve", "POST"],
      [() => reportShipmentEvent("s/1", { status: "delivered" }), "/api/shipments/s%2F1/events", "POST"],
      [() => syncShipment("s/1"), "/api/shipments/s%2F1/sync", "POST"],
      [() => askReturn("s/1"), "/api/shipments/s%2F1/ask-return", "POST"],
      [() => requestNewAttempt("s/1"), "/api/shipments/s%2F1/request-new-attempt", "POST"],
      [() => confirmReturn("s/1"), "/api/shipments/s%2F1/confirm-return", "POST"],
      [() => addRemark("s/1", "Call first"), "/api/shipments/s%2F1/remarks", "POST"],
    ];
    for (const [call, path, method] of calls) {
      await call();
      expect(seam.apiFetch).toHaveBeenLastCalledWith(path, expect.objectContaining({ method }));
    }
    await listRemarks("s/1");
    expect(seam.apiFetch).toHaveBeenLastCalledWith("/api/shipments/s%2F1/remarks");
  });

  it("resolves an unconfirmed handoff with the server's answer", async () => {
    seam.apiFetch.mockResolvedValue({ success: true, data: { outcome: "not_found" } });
    await expect(resolveHandoff("s1", { action: "lookup" })).resolves.toEqual({ outcome: "not_found" });
    await resolveHandoff("s1", { action: "attach", trackingNumber: "YAL-1" });
    expect(body()).toEqual({ action: "attach", trackingNumber: "YAL-1" });
  });
});
