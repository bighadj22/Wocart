// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DeliveryCompany, Driver, OrderListItem, Shipment } from "@/features/orders/types";

const api = vi.hoisted(() => ({
  listOrders: vi.fn(),
  getOrderStageCounts: vi.fn(),
  listDeliveryCompanies: vi.fn(),
  listDrivers: vi.fn(),
  listStopDesks: vi.fn(),
  handOffOrder: vi.fn(),
  handOffToCarrier: vi.fn(),
  handOffToDriver: vi.fn(),
  updateParcel: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn(), ApiError: class ApiError extends Error {} }));
vi.mock("@/features/orders/api", () => api);
const geography = vi.hoisted(() => ({ listWilayas: vi.fn(), listCommunes: vi.fn() }));
vi.mock("@/features/geography/api", () => geography);
vi.mock("@/features/auth/components/RequireAuth", () => ({
  useIdentity: () => ({ role: "admin", scopes: [] }),
  canScope: () => true,
}));

import { ConfirmDialogProvider } from "@/components/ui";
import { OrdersList } from "./OrdersList";
import { HandoffDialog } from "./HandoffDialog";
import { BulkHandoffDialog } from "./BulkHandoffDialog";
import { EditParcelDialog } from "./ShipmentDialogs";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  window.localStorage.setItem("locale", "en");
  window.history.replaceState(null, "", "/orders/");
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  for (const fn of Object.values(api)) fn.mockReset();
  geography.listWilayas.mockResolvedValue([]);
  api.listDeliveryCompanies.mockResolvedValue([]);
  api.listDrivers.mockResolvedValue([driver]);
  api.getOrderStageCounts.mockResolvedValue({ stages: [], needsAttention: 0, archived: 0, callbacks: 0, callbacksDue: 0, noAnswer: { call1: 0, call2: 0, call3OrMore: 0 }, deliveryRate: null });
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
});

const driver = { id: "dr1", firstName: "Samir", lastName: "B", phone: "0661000000", status: "available" } as Driver;

function order(id: string, overrides: Partial<OrderListItem> = {}): OrderListItem {
  return {
    id,
    orderNumber: `ORD-${id}`,
    customerId: "c1",
    customerName: "Karim",
    phone: "0551234567",
    wilayaId: 16,
    wilaya: "Alger",
    communeId: null,
    commune: null,
    city: null,
    address: "12 Rue Didouche",
    price: 1500,
    deliveryFee: 400,
    codAmount: null,
    status: "ready",
    orderType: "online",
    deliveryType: "home",
    stationCode: null,
    driverName: null,
    notes: null,
    landingPageId: null,
    archivedAt: null,
    stage: "ready_to_ship",
    needsAttention: false,
    createdAt: "2026-10-20T10:00:00.000Z",
    updatedAt: "2026-10-20T10:00:00.000Z",
    shipmentId: null,
    shipmentKind: null,
    carrierName: null,
    trackingNumber: null,
    unansweredCalls: 0,
    ...overrides,
  };
}

async function settle() {
  for (let i = 0; i < 5; i++) await act(async () => { await Promise.resolve(); });
}

async function render(ui: React.ReactNode) {
  await act(async () => { root.render(ui); });
  await settle();
}

const buttonNamed = (name: RegExp) => Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((b) => name.test(b.textContent ?? ""))!;
const choose = (label: RegExp) => Array.from(document.querySelectorAll<HTMLElement>('[role="radio"], [aria-checked]')).find((el) => label.test(el.textContent ?? ""))!;

describe("the order list ships several orders at once", () => {
  it("offers the ready orders for selection on the All tab, and selects them all from the header", async () => {
    api.listOrders.mockResolvedValue({
      orders: [order("a"), order("b", { status: "new", stage: "new" }), order("c"), order("d", { stage: "in_transit", shipmentId: "s1" })],
      nextCursor: null,
    });
    await render(<ConfirmDialogProvider><OrdersList /></ConfirmDialogProvider>);

    const rowBoxes = () => Array.from(host.querySelectorAll<HTMLInputElement>('tbody input[type="checkbox"]'));
    expect(rowBoxes().map((box) => box.getAttribute("aria-label"))).toEqual(["ORD-a", "ORD-c"]);

    const header = host.querySelector<HTMLInputElement>('thead input[type="checkbox"]')!;
    await act(async () => { header.click(); });
    expect(rowBoxes().every((box) => box.checked)).toBe(true);
    expect(buttonNamed(/Ship 2 orders/)).toBeTruthy();

    await act(async () => { rowBoxes()[0].click(); });
    expect(header.indeterminate).toBe(true);
    expect(buttonNamed(/Ship 1 order/)).toBeTruthy();
  });

  it("shows no selection column where nothing can be shipped", async () => {
    window.history.replaceState(null, "", "/orders/?view=delivered");
    api.listOrders.mockResolvedValue({ orders: [order("d", { stage: "delivered", shipmentId: "s1" })], nextCursor: null });
    await render(<ConfirmDialogProvider><OrdersList /></ConfirmDialogProvider>);

    expect(host.querySelectorAll('input[type="checkbox"]')).toHaveLength(0);
  });
});

describe("giving an order to the store's driver", () => {
  it("asks for no delivery type or stop desk, and says a stop-desk order goes to the door", async () => {
    api.handOffOrder.mockResolvedValue({ outcome: "accepted", orderId: "a", orderNumber: "ORD-a", shipment: { kind: "driver" } });
    const desk = order("a", { deliveryType: "stop_desk", stationCode: "16001" });
    await render(<HandoffDialog order={desk} kinds={["driver"]} companies={[]} drivers={[driver]} onClose={vi.fn()} onDone={vi.fn()} />);

    expect(document.querySelector("select")).toBeNull();
    expect(document.body.textContent).toContain("Your driver brings it to their address instead");
    await act(async () => { choose(/Samir B/).click(); });
    await act(async () => { buttonNamed(/Give to the driver/).click(); });
    await settle();

    expect(api.handOffOrder).toHaveBeenCalledWith("a", { kind: "driver", driverId: "dr1" });
  });

  it("cannot give a driver an order with no address", async () => {
    await render(<HandoffDialog order={order("a", { address: null, deliveryType: "stop_desk" })} kinds={["driver"]} companies={[]} drivers={[driver]} onClose={vi.fn()} onDone={vi.fn()} />);
    await act(async () => { choose(/Samir B/).click(); });

    expect(document.body.textContent).toContain("Your driver delivers to the customer's address. Edit the order to add one.");
    expect(buttonNamed(/Give to the driver/).disabled).toBe(true);
  });
});

describe("giving several orders to the store's driver", () => {
  it("leaves out and names the orders with no address, and sends the rest", async () => {
    api.handOffToDriver.mockResolvedValue({ results: [], summary: { accepted: 2, unknown: 0, refused: 0 } });
    const orders = [order("a"), order("b", { address: "  " }), order("c", { deliveryType: "stop_desk" })];
    await render(<BulkHandoffDialog orders={orders} kinds={["driver"]} companies={[]} drivers={[driver]} onClose={vi.fn()} onDone={vi.fn()} />);

    expect(document.body.textContent).toContain("1 order has no address and is left out");
    expect(document.querySelector('a[href="/orders/b"]')?.textContent).toBe("ORD-b");
    expect(document.body.textContent).toContain("1 customer chose a stop desk; your driver brings that parcel to their address.");
    await act(async () => { choose(/Samir B/).click(); });
    await act(async () => { buttonNamed(/Ship 2 orders/).click(); });
    await settle();

    expect(api.handOffToDriver).toHaveBeenCalledWith("dr1", ["a", "c"]);
  });
});

const carrier = {
  id: "co1",
  name: "E-com Delivery",
  nameAr: "إي كوم",
  code: "ecom",
  active: true,
  isConnected: true,
  provider: "ecom_delivery",
  supportsHomeDelivery: true,
  supportsStopDesk: true,
  autoValidate: null,
  capabilities: { homeDelivery: true, stopDesk: true, parcelFields: { weight: false, fragile: false, remarks: false } },
} as unknown as DeliveryCompany;

const refused = (code: string, context?: Record<string, unknown>) => Object.assign(new Error("Le total est inferieur au minimum"), { code, context });

describe("a carrier that refuses a parcel", () => {
  it("names its minimum amount in the merchant's language", async () => {
    api.handOffOrder.mockRejectedValue(refused("CARRIER_AMOUNT_BELOW_MINIMUM", { minimum: 5000 }));
    await render(<HandoffDialog order={order("a")} kinds={["carrier"]} companies={[carrier]} drivers={[]} onClose={vi.fn()} onDone={vi.fn()} />);
    await act(async () => { choose(/E-com Delivery/).click(); });
    await act(async () => { buttonNamed(/Hand to the delivery company/).click(); });
    await settle();

    const alert = document.querySelector('[role="alert"]')?.textContent ?? "";
    expect(alert).toContain("it collects at least");
    expect(alert).toMatch(/5[\s,.  ]?000/);
    expect(alert).not.toContain("inferieur");
  });

  it("says so in Arabic", async () => {
    window.localStorage.setItem("locale", "ar");
    api.handOffOrder.mockRejectedValue(refused("CARRIER_AMOUNT_BELOW_MINIMUM"));
    await render(<HandoffDialog order={order("a")} kinds={["carrier"]} companies={[carrier]} drivers={[]} onClose={vi.fn()} onDone={vi.fn()} />);
    await act(async () => { choose(/إي كوم|E-com Delivery/).click(); });
    await act(async () => { Array.from(document.querySelectorAll<HTMLButtonElement>("button")).at(-1)!.click(); });
    await settle();

    expect(document.querySelector('[role="alert"]')?.textContent).toContain("أقل من حدّها الأدنى");
  });

  it("keeps the carrier's own words for a refusal the platform does not know", async () => {
    api.handOffOrder.mockRejectedValue(refused("CARRIER_REJECTED"));
    await render(<HandoffDialog order={order("a")} kinds={["carrier"]} companies={[carrier]} drivers={[]} onClose={vi.fn()} onDone={vi.fn()} />);
    await act(async () => { choose(/E-com Delivery/).click(); });
    await act(async () => { buttonNamed(/Hand to the delivery company/).click(); });
    await settle();

    expect(document.querySelector('[role="alert"]')?.textContent).toContain("Le total est inferieur au minimum");
  });

  it("explains a blocked account beside each order a bulk hand-off left behind", async () => {
    api.handOffToCarrier.mockResolvedValue({
      results: [
        { orderId: "a", orderNumber: "ORD-a", outcome: "refused", error: { code: "CARRIER_ACCOUNT_BLOCKED", message: "fournisseur_bloque" } },
        { orderId: "b", orderNumber: "ORD-b", outcome: "refused", error: { code: "CARRIER_AMOUNT_BELOW_MINIMUM", message: "total_insuffisant", context: { minimum: 1000 } } },
      ],
      summary: { accepted: 0, unknown: 0, refused: 2 },
    });
    await render(<BulkHandoffDialog orders={[order("a"), order("b")]} kinds={["carrier"]} companies={[carrier]} drivers={[]} onClose={vi.fn()} onDone={vi.fn()} />);
    await act(async () => { choose(/E-com Delivery/).click(); });
    await act(async () => { buttonNamed(/Ship 2 orders/).click(); });
    await settle();

    const text = document.body.textContent ?? "";
    expect(text).toContain("has stopped taking new parcels from this account");
    expect(text).toContain("it collects at least");
    expect(text).not.toContain("fournisseur_bloque");
  });

  it("names its minimum when a parcel's amount is lowered under it", async () => {
    api.updateParcel.mockRejectedValue(refused("CARRIER_AMOUNT_BELOW_MINIMUM", { minimum: 1000 }));
    const shipment = { id: "s1", codAmount: 1900, carrierName: "E-com Delivery", weight: null, isFragile: false } as unknown as Shipment;
    await render(
      <EditParcelDialog shipment={shipment} order={{ customerName: "Karim", phone: "0551234567", address: "12 Rue Didouche" }} fields={{ weight: false, fragile: false, remarks: false }} onClose={vi.fn()} onDone={vi.fn()} />,
    );
    const amount = document.querySelector<HTMLInputElement>('input[type="number"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(amount, "500");
      amount.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { buttonNamed(/Save changes/).click(); });
    await settle();

    expect(api.updateParcel).toHaveBeenCalledWith("s1", { amount: 500 });
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("it collects at least");
  });
});
