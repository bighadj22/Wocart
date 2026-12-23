// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { OrderCustomerCard } from "./OrderCustomerCard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  window.localStorage.setItem("locale", "en");
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

interface Destination {
  customerName: string;
  phone: string;
  customerEmail: string | null;
  wilayaId: number | null;
  communeId: string | null;
  wilaya: string | null;
  commune: string | null;
  address: string | null;
  deliveryType: "home" | "stop_desk";
  stationCode: string | null;
}

const base: Destination = {
  customerName: "Yacine B.",
  phone: "0551112233",
  customerEmail: null,
  wilayaId: null,
  communeId: null,
  wilaya: "Sidi Bel Abbès",
  commune: "Sidi Bel Abbès",
  address: "Cité 200 logements",
  deliveryType: "home",
  stationCode: null,
};

function render(order: Partial<Destination> = {}) {
  act(() => root.render(<OrderCustomerCard order={{ ...base, ...order } as never} />));
  const rows = [...host.querySelectorAll("dl > div")].map((row) => [row.querySelector("dt")?.textContent, row.querySelector("dd")?.textContent]);
  return { text: host.textContent ?? "", rows, badge: host.querySelector("[data-delivery-type]")?.textContent ?? "" };
}

describe("where an order goes", () => {
  it("names the commune even when it has its wilaya's name", () => {
    expect(render().rows).toEqual([
      ["Wilaya", "Sidi Bel Abbès"],
      ["Commune", "Sidi Bel Abbès"],
      ["Address", "Cité 200 logements"],
    ]);
  });

  it("says it is a home delivery", () => {
    expect(render().badge).toBe("Home delivery");
  });

  it("says it is a stop desk, with the desk's code, and shows no empty address", () => {
    const { badge, rows } = render({ deliveryType: "stop_desk", stationCode: "16A", address: null });
    expect(badge).toBe("Desk pickup· Desk 16A");
    expect(rows.map(([label]) => label)).toEqual(["Wilaya", "Commune"]);
  });

  it("keeps a carrier's long desk id out of sight", () => {
    expect(render({ deliveryType: "stop_desk", stationCode: "0b7e4c1a-2f7d-4a52-9d1e-1f3c5a9b7e21" }).badge).toBe("Desk pickup");
  });

  it("says what was not given instead of a dash", () => {
    const { rows, text } = render({ wilaya: null, commune: null, address: "  " });
    expect(rows).toEqual([
      ["Wilaya", "Not given"],
      ["Commune", "Not given"],
      ["Address", "Not given"],
    ]);
    expect(text).not.toContain("-");
  });

  it("puts the wilaya's number before its name", () => {
    expect(render({ wilayaId: 22 }).rows[0]?.[1]).toMatch(/^22 · /);
  });
});

describe("reaching the customer", () => {
  const link = (name: string) => [...host.querySelectorAll("a")].find((a) => a.textContent?.includes(name));

  it("calls, and opens WhatsApp in its own tab", () => {
    act(() => root.render(<OrderCustomerCard order={base as never} chat="https://wa.me/213551112233?text=Hi" />));
    expect(link("0551112233")!.getAttribute("href")).toBe("tel:0551112233");
    expect(["href", "target", "rel"].map((name) => link("WhatsApp")!.getAttribute(name))).toEqual(["https://wa.me/213551112233?text=Hi", "_blank", "noopener noreferrer"]);
  });

  it("offers no WhatsApp for a number that has none", () => {
    act(() => root.render(<OrderCustomerCard order={base as never} chat={null} />));
    expect(link("WhatsApp")).toBeUndefined();
  });
});

describe("who the customer is to the store", () => {
  const record = (over: Partial<{ orders: number; delivered: number; returned: number; tags: Array<{ id: string; name: string; color: string }> }> = {}) => ({ orders: 1, delivered: 0, returned: 0, tags: [], ...over });
  function show(order: Record<string, unknown>, canOpenCustomer = false) {
    act(() => root.render(<OrderCustomerCard order={{ ...base, customerId: "c1", ...order } as never} canOpenCustomer={canOpenCustomer} />));
    return host;
  }

  it("says a first order is one", () => {
    expect(show({ customerRecord: record() }).querySelector("[data-customer-record]")?.textContent).toBe("First order");
  });

  it("counts their orders, delivered and returned, and marks returns", () => {
    const line = show({ customerRecord: record({ orders: 4, delivered: 2, returned: 1 }) }).querySelector("[data-customer-record]");
    expect(line?.textContent).toBe("4 orders · 2 delivered · 1 returned");
    expect(line?.querySelector(".font-semibold")?.textContent).toBe("1 returned");
    expect(show({ customerRecord: record({ orders: 3, delivered: 1 }) }).querySelector("[data-customer-record]")?.textContent).toBe("3 orders · 1 delivered");
  });

  it("marks a customer who often sends parcels back, and nobody else", () => {
    expect(show({ customerRecord: record({ orders: 4, delivered: 1, returned: 2 }) }).querySelector("[data-often-returns]")?.textContent).toBe("Often returns");
    expect(show({ customerRecord: record({ orders: 4, delivered: 3, returned: 1 }) }).querySelector("[data-often-returns]")).toBeNull();
    expect(show({}).querySelector("[data-often-returns]")).toBeNull();
  });

  it("shows their tags", () => {
    expect(show({ customerRecord: record({ tags: [{ id: "t1", name: "VIP", color: "#16a34a" }] }) }).textContent).toContain("VIP");
  });

  it("opens the customer from their name, only for a member who may see customers", () => {
    expect(show({}, true).querySelector("a[href='/customers/c1']")).not.toBeNull();
    expect(show({}, false).querySelector("a[href^='/customers/']")).toBeNull();
  });

  it("gives the commune's delivered rate once enough parcels finished", () => {
    expect(show({ communeRecord: { orders: 9, delivered: 6, returned: 2, days: 180 } }).querySelector("[data-commune-rate]")?.textContent).toContain("75% delivered here");
    expect(show({ communeRecord: { orders: 9, delivered: 3, returned: 1, days: 180 } }).querySelector("[data-commune-rate]")).toBeNull();
    expect(show({ commune: null, communeRecord: { orders: 9, delivered: 6, returned: 2, days: 180 } }).querySelector("[data-commune-rate]")).toBeNull();
  });
});
