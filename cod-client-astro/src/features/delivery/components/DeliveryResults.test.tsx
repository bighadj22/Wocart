// @vitest-environment happy-dom
/** The delivery results as a member reads them: the totals, and carriers and wilayas that narrow each other. */
import { act, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { button, clear, pick, press, show, words } from "@/test-utils/screen";
import { until } from "@/test-utils/until";
import type { DeliveryResult } from "@/features/delivery/results";

const member = vi.hoisted(() => ({ scopes: [] as string[] }));
const delivery = vi.hoisted(() => ({ getDeliveryResults: vi.fn(), getDeliveryDays: vi.fn() }));
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn(), ApiError: class ApiError extends Error {} }));
vi.mock("@/features/delivery/api", () => delivery);
vi.mock("@/features/auth/components/RequireAuth", () => ({
  RequireAuth: ({ children }: { children: ReactNode }) => children,
  useIdentity: () => ({ role: "staff", scopes: member.scopes, user: { id: "u" } }),
  canScope: (_: unknown, scope: string) => member.scopes.includes(scope),
}));

import DeliveryResultsPageApp from "./DeliveryResultsPageApp";

const row = (carrierId: string, wilayaId: number | null, delivered: number, returned: number, onTheWay = 0, more: Partial<DeliveryResult> = {}): DeliveryResult => ({ kind: "carrier", carrierId, carrierName: { zr: "ZR Express", yal: "Yalidine" }[carrierId] ?? carrierId, wilayaId, delivered, returned, onTheWay, daysToDeliver: delivered * 2.5, ...more });
const RESULTS = [row("zr", 16, 40, 10, 2), row("yal", 16, 6, 14), row("yal", 31, 18, 2), row("zr", 31, 5, 5), row("ali", 16, 3, 0, 1, { kind: "driver", carrierName: "Ali Benali", daysToDeliver: 3 }), row("zr", null, 0, 1)];
const PLACES = [row("zr", null, 1, 0), row("zr", 16, 1, 0), row("yal", 9, 0, 2), row("yal", 31, 1, 0)];

const outcome = (delivered: number, returned: number, onTheWay: number, daysToDeliver = 0) => ({ delivered, returned, onTheWay, daysToDeliver });
const DAYS = {
  from: "2026-09-24",
  to: "2026-12-22",
  days: [{ date: "2026-09-24", ...outcome(30, 10, 0, 60) }, { date: "2026-09-28", ...outcome(10, 0, 0) }, { date: "2026-12-16", ...outcome(4, 2, 1) }, { date: "2026-12-22", ...outcome(0, 0, 2) }],
  previous: outcome(60, 20, 5, 174),
};

const open = async (address = "", results = RESULTS, days = DAYS) => {
  delivery.getDeliveryResults.mockResolvedValue({ from: "2026-09-24", to: "2026-12-22", results });
  delivery.getDeliveryDays.mockResolvedValue(days);
  await show(<DeliveryResultsPageApp />, `/delivery/results${address}`);
  await act(async () => {});
};
const card = (title: string) => [...document.querySelectorAll("section")].find((one) => one.querySelector("h2")?.textContent?.trim() === title)!;
const cells = (title: string) => [...card(title).querySelectorAll("tbody tr")].map((line) => [line.querySelector("button")!.textContent, ...[...line.querySelectorAll("td")].slice(1).map((cell) => cell.textContent)]);
const list = (title: string) => [...card(title).querySelectorAll("li")].map((line) => line.textContent!.replaceAll("\u00a0", " "));
const total = (label: string) => [...document.querySelectorAll(".cf-tiles > article")].find((tile) => tile.querySelector("h2")!.textContent === label)!.textContent!.slice(label.length);
const gauge = () => card("Delivery success").textContent!.slice("Delivery success".length);
const period = (label: string) => press(until(() => [...document.querySelectorAll("[role=tab]")].find((tab) => tab.textContent === label)));
const CARRIERS = "Carriers and drivers";

beforeEach(() => {
  member.scopes = ["delivery:read"];
  delivery.getDeliveryResults.mockReset();
  delivery.getDeliveryDays.mockReset().mockResolvedValue(DAYS);
});
afterEach(clear);

describe("the delivery results", () => {
  it("sums up the parcels sent, then says how each carrier and each wilaya does", async () => {
    await open();
    expect(delivery.getDeliveryResults.mock.calls).toEqual([[90]]);
    expect([total("Parcels sent"), total("Delivered"), total("Returned or coming back"), total("Days to deliver")]).toEqual(["10726%was 85", "723 still on the way", "3231% of the parcels that ended", "2.4On average, once sent · was 2.9"]);
    expect(gauge()).toBe("69%Of 104 parcels that ended75% in the days just before");
    expect(cells(CARRIERS)).toEqual([["ZR Express", "63", "74%", "2.5"], ["Yalidine", "40", "60%", "2.5"], ["Ali Benali", "4", "—", "1.0"]]);
    expect(cells("Wilayas")).toEqual([["Alger", "76", "67%", "2.4"], ["Oran", "30", "77%", "2.5"], ["No wilaya", "1", "—", "—"]]);
    expect(list(CARRIERS)).toEqual(["ZR Express74%45 delivered · 16 returned · 2 on the way · 2.5 days on average", "Yalidine60%24 delivered · 16 returned · 2.5 days on average", "Ali BenaliYour driver—3 delivered · 1 on the way · 1.0 days on average"]);
    expect(card(CARRIERS).querySelector("tbody")!.textContent!.match(/Your driver/g)).toHaveLength(1);
    expect(card("Wilayas").textContent).not.toContain("Your driver");
  });

  it("shows which carrier does best in the wilaya pressed, and every one again when it is pressed twice", async () => {
    await open();
    await press(button("Oran", card("Wilayas").querySelector("tbody")!));
    expect(cells(CARRIERS)).toEqual([["Yalidine", "20", "90%", "2.5"], ["ZR Express", "10", "50%", "2.5"]]);
    expect(cells("Wilayas")).toHaveLength(3);
    expect(total("Parcels sent")).toMatch(/^30/);
    expect(window.location.search).toBe("?wilaya=31");
    expect([...document.querySelectorAll("tbody [aria-pressed=true]")].map((one) => one.textContent)).toEqual(["Oran"]);
    await press(button("Oran", card("Wilayas").querySelector("tbody")!));
    expect(cells(CARRIERS)).toHaveLength(3);
    expect(window.location.search).toBe("");
  });

  it("shows how a carrier does in each wilaya, pressed anywhere on its row or in the phone's list", async () => {
    await open();
    await press(card(CARRIERS).querySelectorAll("tbody tr")[1]!.querySelectorAll("td")[2]!);
    expect(cells("Wilayas")).toEqual([["Alger", "20", "30%", "2.5"], ["Oran", "20", "90%", "2.5"]]);
    expect(cells(CARRIERS)).toHaveLength(3);
    expect(window.location.search).toBe("?carrier=carrier%3Ayal");
    await press(card("Wilayas").querySelectorAll("li button")[1]!);
    expect(window.location.search).toBe("?carrier=carrier%3Ayal&wilaya=31");
    expect([...document.querySelectorAll("li [aria-pressed=true]")]).toHaveLength(2);
    expect(total("Parcels sent")).toMatch(/^20/);
    expect(gauge()).toMatch(/^90%Of 20 parcels/);
  });

  it("opens as its address says, and offers what was sent, places by their number", async () => {
    await open("?days=30&carrier=driver:ali&wilaya=58");
    expect(delivery.getDeliveryResults.mock.calls).toEqual([[30]]);
    expect(cells("Wilayas")).toEqual([["Alger", "4", "—", "1.0"]]);
    expect(cells(CARRIERS)).toHaveLength(3);
    const options = async (label: string) => {
      await press(until(() => document.querySelector(`button[aria-label="${label}"]`)));
      const found = await until(() => [...document.querySelectorAll('[role="option"]')].map((one) => one.textContent!.trim()));
      await press(until(() => document.querySelector(`button[aria-label="${label}"]`)));
      return found;
    };
    expect(await options("Carrier")).toEqual(["All carriers", "Ali Benali", "Yalidine", "ZR Express"]);
    expect(await options("Wilaya")).toEqual(["All wilayas", "16 · Alger", "31 · Oran", "No wilaya"]);
    await pick("Carrier", "Yalidine");
    await pick("Wilaya", "31 · Oran");
    expect(window.location.search).toBe("?days=30&carrier=carrier%3Ayal&wilaya=31");
    expect(total("Parcels sent")).toMatch(/^20/);
  });

  it("offers the wilayas by their number, not as text, and says only what happened", async () => {
    await open("", PLACES);
    await press(until(() => document.querySelector('button[aria-label="Wilaya"]')));
    expect(await until(() => [...document.querySelectorAll('[role="option"]')].map((one) => one.textContent!.trim()))).toEqual(["All wilayas", "9 · Blida", "16 · Alger", "31 · Oran", "No wilaya"]);
    expect(list("Wilayas")[0]).toBe("Blida—2 returned");
  });

  it("asks again for other days and keeps what was chosen", async () => {
    await open("?wilaya=31");
    await period("180 days");
    expect(delivery.getDeliveryResults.mock.calls).toEqual([[90], [180]]);
    expect(window.location.search).toBe("?days=180&wilaya=31");
    expect(cells(CARRIERS)).toHaveLength(2);
  });

  it("orders each table by the column pressed, or on a phone by the choice above the list", async () => {
    await open();
    const names = (title: string) => cells(title).map(([name]) => name);
    const head = (title: string) => card(title).querySelector("thead")!;
    await press(button("Success", head("Wilayas")));
    expect(names("Wilayas")).toEqual(["Oran", "Alger", "No wilaya"]);
    await press(button("Success", head("Wilayas")));
    expect(names("Wilayas")).toEqual(["Alger", "Oran", "No wilaya"]);
    expect(names(CARRIERS)).toEqual(["ZR Express", "Yalidine", "Ali Benali"]);
    await pick(`Sort by: ${CARRIERS}`, "Fastest");
    expect(names(CARRIERS)[0]).toBe("Ali Benali");
    await pick(`Sort by: ${CARRIERS}`, "Name");
    expect(names(CARRIERS)).toEqual(["Ali Benali", "Yalidine", "ZR Express"]);
  });

  it("shows eight places at a time, and goes back to the first page when they are sorted", async () => {
    await open("", Array.from({ length: 12 }, (_, index) => row("zr", index + 1, 20 - index, 5)));
    expect(cells("Wilayas")).toHaveLength(8);
    expect(list("Wilayas")).toHaveLength(8);
    await press(card("Wilayas").querySelectorAll("button:not([aria-pressed])")[card("Wilayas").querySelectorAll("button:not([aria-pressed])").length - 1]!);
    expect(cells("Wilayas")).toHaveLength(4);
    await press(button("Sent", card("Wilayas").querySelector("thead")!));
    expect(cells("Wilayas")).toHaveLength(8);
    expect(card(CARRIERS).textContent).not.toContain("Showing");
  });

  it("says when nothing was sent, or nothing has ended yet", async () => {
    await open("", []);
    expect(words()).toContain("No parcels sent in these days");
    expect(document.querySelector('button[aria-label="Carrier"]')).toBeNull();
    expect(document.querySelector("table")).toBeNull();
    clear();
    const sent = { ...DAYS, days: [{ date: "2026-12-22", ...outcome(0, 0, 2) }], previous: outcome(0, 0, 0) };
    await open("", [row("zr", 16, 0, 0, 2)], sent);
    expect([total("Parcels sent"), total("Delivered"), total("Returned or coming back"), total("Days to deliver")]).toEqual(["2", "02 still on the way", "0No parcel ended yet", "—On average, once sent"]);
    expect(gauge()).toBe("—No parcel ended yet");
    clear();
    await open("", [row("zr", 16, 0, 0, 2)]);
    expect(gauge()).toBe("—No parcel ended yet");
  });

  it("draws the parcels week by week, each bar made of what became of them, adding up to the days", async () => {
    await open();
    const chart = card("Week by week");
    const weeks = [...chart.querySelectorAll("table tr")].map((line) => line.textContent!);
    expect(weeks).toHaveLength(13);
    expect(weeks[0]).toBe("Sep 24 – Sep 29Parcels sent: 50, Delivered: 40, Returned: 10, On the way: 0, Success: 80%");
    expect(weeks[1]).toBe("Sep 30 – Oct 6Parcels sent: 0, Delivered: 0, Returned: 0, On the way: 0");
    expect(weeks[12]).toBe("Dec 16 – Dec 22Parcels sent: 9, Delivered: 4, Returned: 2, On the way: 3, Success: 67%");
    const parts = (key: string) => [...chart.querySelectorAll<HTMLElement>(`[data-bar="${key}"] [style*="flex-grow"]`)].map((part) => [part.className.split(" ").pop(), part.style.flexGrow]);
    expect(parts("2026-09-24")).toEqual([["cf-delivered", "40"], ["cf-returned", "10"]]);
    expect(parts("2026-12-16")).toEqual([["cf-delivered", "4"], ["cf-returned", "2"], ["cf-on-the-way", "3"]]);
    const tall = (key: string) => chart.querySelector<HTMLElement>(`[data-bar="${key}"] .cf-graph-bar`)!.style.height;
    expect([tall("2026-09-24"), tall("2026-12-16"), tall("2026-09-30")]).toEqual(["83.33333333333334%", "15%", "0%"]);
    expect([...chart.querySelectorAll("header li")].map((one) => one.textContent)).toEqual(["Delivered", "Returned", "On the way"]);
  });

  it("asks for the days of the carrier and the wilaya it is narrowed to, once for each, and never for one nothing was sent with", async () => {
    await open("?carrier=carrier:gone&wilaya=58");
    expect(delivery.getDeliveryDays.mock.calls).toEqual([[{ days: 90, carrier: "", wilaya: "" }]]);
    await press(button("Oran", card("Wilayas").querySelector("tbody")!));
    await press(button("Yalidine", card(CARRIERS).querySelector("tbody")!));
    expect(delivery.getDeliveryDays.mock.calls.slice(1)).toEqual([[{ days: 90, carrier: "", wilaya: "31" }], [{ days: 90, carrier: "carrier:yal", wilaya: "31" }]]);
  });

  it("keeps the numbers when only the days could not be read, and offers to ask again", async () => {
    delivery.getDeliveryResults.mockResolvedValue({ from: DAYS.from, to: DAYS.to, results: RESULTS });
    delivery.getDeliveryDays.mockRejectedValueOnce(new Error("offline")).mockResolvedValue(DAYS);
    await show(<DeliveryResultsPageApp />, "/delivery/results");
    await act(async () => {});
    expect(total("Parcels sent")).toBe("107");
    expect(words()).not.toContain("Week by week");
    await press(button("Retry"));
    expect(card("Week by week")).toBeTruthy();
    expect(total("Parcels sent")).toBe("10726%was 85");
  });

  it("says when what is chosen was never sent", async () => {
    await open("?carrier=driver:ali&wilaya=31", RESULTS, { ...DAYS, days: [], previous: outcome(0, 0, 0) });
    expect(total("Parcels sent")).toBe("0");
    expect(card("Week by week").textContent).toContain("No parcel like this was sent in these days");
  });

  it("can be asked for again when it could not be read", async () => {
    delivery.getDeliveryResults.mockRejectedValueOnce(new Error("offline"));
    await show(<DeliveryResultsPageApp />, "/delivery/results");
    await act(async () => {});
    expect(document.querySelector("table")).toBeNull();
    delivery.getDeliveryResults.mockResolvedValue({ from: "", to: "", results: RESULTS });
    await press(button("Retry"));
    expect(cells(CARRIERS)).toHaveLength(3);
    delivery.getDeliveryResults.mockRejectedValueOnce(new Error("offline"));
    await period("30 days");
    await until(() => document.querySelector('[role="alert"]'));
    expect(document.querySelector('button[aria-label="Carrier"]')).toBeNull();
  });

  it("is only for who may read the store's delivery", async () => {
    member.scopes = ["orders:read"];
    await open();
    expect(delivery.getDeliveryResults).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')).not.toBeNull();
  });
});
