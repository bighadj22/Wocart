// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const seam = vi.hoisted(() => ({ apiFetch: vi.fn(), scopes: [] as string[], extensions: [] as unknown[], on: null as ReadonlySet<string> | null }));
vi.mock("@/lib/api", () => ({ apiFetch: seam.apiFetch, ApiError: class extends Error {} }));
vi.mock("#extensions", () => ({ default: seam.extensions }));
vi.mock("@/extensions/active", () => ({ useActiveExtensions: () => seam.on }));
vi.mock("@/features/auth/components/RequireAuth", () => ({
  RequireAuth: ({ children }: { children: React.ReactNode }) => children,
  useIdentity: () => ({ scopes: seam.scopes }),
  canScope: (_: unknown, scope: string) => seam.scopes.includes(scope),
}));

import { notify } from "@/lib/notify";
import { button, clear, press, show, words } from "@/test-utils/screen";
import { typeIn, until } from "@/test-utils/until";
import type { LandingPage, LandingPageListItem, LandingPageTrackingState } from "../types";
import LandingPageDetailApp from "./LandingPageDetailApp";
import LandingPageNewPageApp from "./LandingPageNewPageApp";
import { LandingPagesList } from "./LandingPagesList";

const STUDIO = { passport: { key: "design", name: "Studio", permissions: {} }, links: [{ href: "/ext/design", label: {}, icon: () => null, permission: "design:view" }] };
const EVERYTHING = ["landing_pages:read", "landing_pages:manage", "products:read", "design:view", "meta:read"];
const PICTURE = { key: "products/p1/a.webp", url: "https://m.test/a.webp", width: 800, height: 600 };
const CONFIG = { id: "c1", landingPageId: "lp1", pixelId: "8888888888", adAccountName: "Winter ads", accessTokenMasked: "••••x9Kq", testEventCode: null, conversionEvent: "Purchase_Confirmed", testMode: false, enabled: true, createdAt: "", updatedAt: "" } as const;

let page: LandingPage;
let tracking: LandingPageTrackingState;
let refusal: Record<string, unknown> | null;
const calls = () => seam.apiFetch.mock.calls.map(([path, init]) => [init?.method ?? "GET", path, init?.body ? JSON.parse(init.body) : undefined]).filter(([method]) => method !== "GET");
const row = (over: Partial<LandingPageListItem> = {}): LandingPageListItem => ({
  id: page.id, slug: page.slug, name: page.name, status: page.status, productId: "p1", productName: "Burnous en laine", productHandle: "burnous", productImage: PICTURE, imageCount: 0,
  publicUrl: page.publicUrl, publishedAt: null, createdAt: "", updatedAt: "", tracking: null, trackingStanding: "store", ...over,
});
let rows: LandingPageListItem[] | null;

beforeEach(() => {
  seam.scopes = [...EVERYTHING];
  seam.extensions.splice(0, seam.extensions.length, STUDIO);
  seam.on = new Set(["design"]);
  refusal = null;
  rows = null;
  page = {
    id: "lp1", slug: "lp-burnous", name: "Winter ad", productId: "p1", status: "draft", imageGap: 0, metaTitle: null, metaDescription: null, publicUrl: "https://maysa.test/lp/lp-burnous",
    publishedAt: null, createdAt: "", updatedAt: "", images: [], product: { id: "p1", name: "Burnous en laine", handle: "burnous", price: 12000, image: PICTURE },
  };
  tracking = { config: null, lastEvent: null, standing: "store", ownPixelAllowed: true };
  seam.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (method !== "GET" && refusal) {
      const thrown = refusal;
      refusal = null;
      throw Object.assign(new Error("refused"), thrown);
    }
    if (path.startsWith("/api/products")) return { success: true, data: [{ id: "p1", name: "Burnous en laine", price: 12000, primaryImage: PICTURE, images: [] }] };
    if (path === "/api/landing-pages" && method === "GET") return { success: true, data: rows ?? [row()] };
    if (path === "/api/landing-pages") return { success: true, data: { ...page, id: "lp new" } };
    if (path.endsWith("/tracking")) return { success: true, data: method === "GET" ? tracking : CONFIG };
    if (path.endsWith("/duplicate")) return { success: true, data: { ...page, id: "lp2" } };
    if (path.endsWith("/publish")) page = { ...page, status: "published" };
    if (path.endsWith("/unpublish")) page = { ...page, status: "draft" };
    if (path.endsWith("/archive")) page = { ...page, status: "archived" };
    if (method === "PATCH") page = { ...page, ...JSON.parse(String(init!.body)) };
    return { success: true, data: page };
  });
});
afterEach(() => {
  clear();
  vi.restoreAllMocks();
  seam.apiFetch.mockReset();
});

const goesTo = () => vi.spyOn(window.location, "assign").mockImplementation(() => {});
const links = (name: string) => [...document.querySelectorAll<HTMLAnchorElement>("a")].filter((one) => one.textContent?.trim() === name).map((one) => one.getAttribute("href"));
const items = () => [...document.querySelectorAll('[role="menuitem"]')].map((one) => one.textContent?.trim());
async function menu(name = "Winter ad") {
  await press(button(`Actions: ${name}`));
  await until(() => items().length);
}
const choose = (text: string) => press(until(() => [...document.querySelectorAll('[role="menuitem"]')].find((one) => one.textContent?.trim() === text)));
const agree = (text: string) => until(() => [...document.querySelectorAll('[role="alertdialog"] button, [role="dialog"] button')].find((one) => one.textContent?.trim() === text)).then(press);
const field = (label: string) => until(() => [...document.querySelectorAll("label")].find((one) => one.textContent?.startsWith(label))?.querySelector<HTMLInputElement>("input"));
/** Presses Save as a browser does: the button submits its form, unless it is off. */
async function save() {
  const pressed = (await button("Save")) as HTMLButtonElement;
  expect([pressed.type, pressed.disabled]).toEqual(["submit", false]);
  await act(async () => pressed.form!.requestSubmit(pressed));
}
async function opened(address = "/landing-pages/lp1") {
  await show(<LandingPageDetailApp landingPageId="lp1" />, address);
  await until(() => words().includes("Meta pixel"));
}

describe("making a landing page", () => {
  const make = async () => {
    const went = goesTo();
    await show(<LandingPageNewPageApp />);
    await press(until(() => [...document.querySelectorAll("button")].find((one) => one.textContent?.includes("Burnous en laine"))));
    await until(() => went.mock.calls.length);
    return went.mock.calls[0]![0];
  };

  it("shows each product with its picture", async () => {
    await show(<LandingPageNewPageApp />);
    expect((await until(() => document.querySelector("button img"))).getAttribute("src")).toBe(PICTURE.url);
  });

  it("opens the new page in Studio, ready to design", async () => {
    expect(await make()).toBe("/ext/design?landing=lp%20new");
    expect(calls()).toEqual([["POST", "/api/landing-pages", { name: "Burnous en laine", productId: "p1" }]]);
  });

  it("opens the page's own screen in a store without Studio, or for a member who may not open it", async () => {
    seam.extensions.splice(0);
    expect(await make()).toBe("/landing-pages/lp%20new");
    clear();
    vi.restoreAllMocks();
    seam.extensions.push(STUDIO);
    seam.scopes = EVERYTHING.filter((scope) => scope !== "design:view");
    expect(await make()).toBe("/landing-pages/lp%20new");
  });
});

describe("the landing pages list", () => {
  it("shows each page's product picture, its status and where it reports", async () => {
    rows = [
      row(),
      row({ id: "a", name: "Own", status: "published", trackingStanding: "own", tracking: { pixelId: "1", conversionEvent: "Lead", enabled: true, testMode: false } }),
      row({ id: "b", name: "Testing", productImage: null, trackingStanding: "own", tracking: { pixelId: "1", conversionEvent: "Lead", enabled: true, testMode: true } }),
      row({ id: "c", name: "Unused", trackingStanding: "master_switch" }),
      row({ id: "d", name: "Off", status: "archived", trackingStanding: "none" }),
    ];
    await show(<LandingPagesList />);
    await until(() => document.querySelector("table"));
    const cells = [...document.querySelectorAll("tbody tr")].map((one) => [one.querySelector("img")?.getAttribute("src") ?? null, one.querySelector("a")?.getAttribute("href"), ...[...one.querySelectorAll("td")].slice(1, 4).map((cell) => cell.textContent)]);
    expect(cells).toEqual([
      [PICTURE.url, "/landing-pages/lp1", "Draft", "Burnous en laine", "Store pixel"],
      [PICTURE.url, "/landing-pages/a", "Published", "Burnous en laine", "Own pixel"],
      [null, "/landing-pages/b", "Draft", "Burnous en laine", "Own pixel · test"],
      [PICTURE.url, "/landing-pages/c", "Draft", "Burnous en laine", "Not used"],
      [PICTURE.url, "/landing-pages/d", "Archived", "Burnous en laine", "No pixel"],
    ]);
  });

  it("offers what each status allows, and designs in Studio", async () => {
    await show(<LandingPagesList />);
    await menu();
    expect(items()).toEqual(["Design in Studio", "Copy link", "Publish", "Duplicate", "Archive", "Delete"]);
    const went = goesTo();
    await choose("Design in Studio");
    expect(went).toHaveBeenCalledWith("/ext/design?landing=lp1");
    clear();

    page.status = "published";
    await show(<LandingPagesList />);
    await menu();
    expect(items()).toEqual(["Design in Studio", "Open page", "Copy link", "Back to draft", "Duplicate", "Archive", "Delete"]);
    clear();

    page.status = "archived";
    await show(<LandingPagesList />);
    await menu();
    expect(items()).toEqual(["Take out of the archive", "Duplicate", "Delete"]);
    clear();

    seam.scopes = ["landing_pages:read"];
    page.status = "published";
    await show(<LandingPagesList />);
    await menu();
    expect(items()).toEqual(["Open page", "Copy link"]);
  });

  it("offers to archive a page that has orders when it can't be deleted, and shows it archived", async () => {
    await show(<LandingPagesList />);
    await menu();
    await choose("Delete");
    refusal = { code: "LANDING_PAGE_HAS_ORDERS" };
    await agree("Delete");
    await until(() => words().includes("It has orders, so it can't be deleted."));
    await agree("Archive");
    await until(() => document.querySelector("tbody")?.textContent?.includes("Archived"));
    expect(calls().map(([method, path]) => `${method} ${path}`)).toEqual(["DELETE /api/landing-pages/lp1", "POST /api/landing-pages/lp1/archive"]);
  });

  it("does nothing when the merchant changes their mind", async () => {
    await show(<LandingPagesList />);
    await menu();
    await choose("Archive");
    await agree("Cancel");
    await menu();
    await choose("Delete");
    await agree("Cancel");
    expect(calls()).toEqual([]);
  });

  it("says when the pages could not be read, and reads them again", async () => {
    seam.apiFetch.mockRejectedValueOnce(new Error("offline"));
    await show(<LandingPagesList />);
    await press(button("Retry"));
    await until(() => document.querySelector("table"));
  });
});

describe("a landing page's own screen", () => {
  it("names what it sells and leads into Studio on that page", async () => {
    await opened();
    expect(links("Burnous en laine")).toEqual(["/products/p1"]);
    expect(document.querySelector("main img, img")?.getAttribute("src")).toBe(PICTURE.url);
    expect(links("Design in Studio")).toEqual(["/ext/design?landing=lp1"]);
    expect(document.querySelector('input[type="file"]')).toBeNull();
  });

  it("answers the address earlier versions gave it, as its own", async () => {
    await opened("/landing-pages/lp1/studio");
    expect(window.location.pathname).toBe("/landing-pages/lp1");
  });

  it("says who can turn Studio on when it is off", async () => {
    seam.on = new Set();
    await show(<LandingPageDetailApp landingPageId="lp1" />);
    await until(() => words().includes("which is turned off"));
    expect(links("Design in Studio")).toEqual([]);
    expect(words()).not.toContain("npm run extensions");
  });

  it("says how to get Studio when the store has none, and who can give it when the member may not open it", async () => {
    seam.extensions.splice(0);
    await opened();
    expect(links("Design in Studio")).toEqual([]);
    expect(words()).toContain("npm run extensions -- add @wocart/studio");
    clear();
    seam.extensions.push(STUDIO);
    seam.scopes = EVERYTHING.filter((scope) => scope !== "design:view");
    await opened();
    expect(links("Design in Studio")).toEqual([]);
    expect(words()).toContain("An admin can let you open it");
    expect(words()).not.toContain("npm run");
  });

  it("publishes the page and takes it back, keeping what is being typed", async () => {
    await opened();
    expect(links("Open page")).toEqual([]);
    await typeIn(await field("Name"), "Winter ad 2");
    await press(button("Publish"));
    await until(() => words().includes("Shoppers can open this page and order from it."));
    expect(links("Open page")).toEqual(["https://maysa.test/lp/lp-burnous"]);
    expect((await field("Name")).value).toBe("Winter ad 2");
    await press(button("Back to draft"));
    await until(() => words().includes("Shoppers can't open this page."));
    expect(calls().map(([, path]) => path)).toEqual(["/api/landing-pages/lp1/publish", "/api/landing-pages/lp1/unpublish"]);
  });

  it("keeps the new name once it is published", async () => {
    await opened();
    await typeIn(await field("Name"), "Winter ad 2");
    await save();
    await until(() => document.querySelector("h1")?.textContent === "Winter ad 2");
    await press(button("Publish"));
    await until(() => words().includes("Shoppers can open this page and order from it."));
    expect(document.querySelector("h1")?.textContent).toBe("Winter ad 2");
  });

  it("offers an archived page back as a draft, and nothing to design meanwhile", async () => {
    page.status = "archived";
    await opened();
    expect(links("Design in Studio")).toEqual([]);
    await press(button("Take out of the archive"));
    await until(() => links("Design in Studio").length);
    expect(calls().map(([, path]) => path)).toEqual(["/api/landing-pages/lp1/unpublish"]);
  });

  it("keeps the status it has when the server refuses", async () => {
    const said = vi.spyOn(notify, "error");
    await opened();
    refusal = { code: "X" };
    await press(button("Publish"));
    await until(() => said.mock.calls.length);
    expect(words()).toContain("Shoppers can't open this page.");
    expect((await button("Publish")).disabled).toBe(false);
  });

  it("saves only what changed of its name, link and words for Google", async () => {
    await opened();
    expect((await button("Save")).disabled).toBe(true);
    await typeIn(await field("Link"), "Promo Hiver");
    await typeIn(await field("Title"), "Burnous -20%");
    await save();
    await until(() => calls().length);
    expect(calls()).toEqual([["PATCH", "/api/landing-pages/lp1", { slug: "promo-hiver", metaTitle: "Burnous -20%" }]]);
    await until(async () => (await button("Save")).disabled);
  });

  it("warns before changing the link of a page shoppers use", async () => {
    page.status = "published";
    await opened();
    await typeIn(await field("Link"), "hiver");
    await save();
    await until(() => words().includes("/lp/lp-burnous stops working at once."));
    await agree("Cancel");
    expect(calls()).toEqual([]);
    await save();
    await agree("Change the link");
    await until(() => calls().length);
    expect(calls()).toEqual([["PATCH", "/api/landing-pages/lp1", { slug: "hiver" }]]);
  });

  it("never sends a link the store refuses, and says why one is taken", async () => {
    await opened();
    await typeIn(await field("Link"), "é");
    expect((await button("Save")).disabled).toBe(true);
    expect(words()).toContain("3 to 60 small letters, digits or hyphens");
    await typeIn(await field("Link"), "taken");
    refusal = { code: "DUPLICATE_ENTITY", context: { slug: "taken" } };
    await save();
    await until(() => words().includes("The link taken is already used by another landing page"));
    expect((await field("Link")).value).toBe("taken");
  });

  it("asks before leaving with something unsaved", async () => {
    await opened();
    const leaving = () => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(leaving()).toBe(false);
    await typeIn(await field("Name"), "Other");
    expect(leaving()).toBe(true);
    await press(button("Cancel"));
    expect(leaving()).toBe(false);
    expect((await field("Name")).value).toBe("Winter ad");
  });

  it("changes nothing for a member who may only look", async () => {
    seam.scopes = ["landing_pages:read"];
    await opened();
    expect((await field("Name")).disabled).toBe(true);
    const names = [...document.querySelectorAll("button")].map((one) => one.textContent?.trim());
    for (const name of ["Publish", "Save", "Give this page its own pixel"]) expect(names).not.toContain(name);
  });

  it("goes to the copy it makes, and to the list once deleted", async () => {
    const went = goesTo();
    await opened();
    await menu();
    await choose("Duplicate");
    await until(() => went.mock.calls.length);
    expect(went).toHaveBeenLastCalledWith("/landing-pages/lp2");
    await menu();
    await choose("Delete");
    await agree("Delete");
    await until(() => went.mock.calls.length === 2);
    expect(went).toHaveBeenLastCalledWith("/landing-pages");
  });
});

describe("a landing page's pixel", () => {
  const card = () => until(() => [...document.querySelectorAll("section")].find((one) => one.querySelector("h2")?.textContent === "Meta pixel"));
  const says = async () => (await card()).textContent!;

  it("is the store's until the page is given its own", async () => {
    await opened();
    expect(await says()).toContain("Store pixel");
    await press(button("Give this page its own pixel"));
    await typeIn(await field("Meta Pixel ID"), "8888888888");
    await typeIn(await field("Conversions API access token"), "EAAG");
    await act(async () => {
      const event = document.querySelector<HTMLInputElement>('input[type="radio"][value="Purchase_Confirmed"]')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "checked")!.set!.call(event, true);
      event.dispatchEvent(new Event("click", { bubbles: true }));
    });
    tracking = { ...tracking, config: CONFIG, standing: "own" };
    const dialog = document.querySelector('[role="dialog"]')!;
    await press(button("Save", dialog));
    await until(async () => (await says()).includes("Own pixel"));
    expect(calls()).toEqual([["PUT", "/api/landing-pages/lp1/tracking", { pixelId: "8888888888", adAccountName: null, accessToken: "EAAG", conversionEvent: "Purchase_Confirmed", testMode: false, testEventCode: null, enabled: true }]]);
    expect(await says()).toContain("8888888888");
    expect(await says()).toContain("Winter ads");
  });

  it("goes back to the store's", async () => {
    tracking = { ...tracking, config: CONFIG, standing: "own" };
    await opened();
    await press(button("Change the pixel"));
    tracking = { ...tracking, config: null, standing: "store" };
    await press(button("Use the store pixel"));
    await until(async () => (await says()).includes("Store pixel"));
    expect(calls()).toEqual([["DELETE", "/api/landing-pages/lp1/tracking", undefined]]);
  });

  it.each([
    ["tracking_off", "The Meta App is off, so nothing is being sent."],
    ["master_switch", "Turn on per-landing-page pixels in the Meta App"],
    ["switched_off", "This page's own pixel is switched off"],
  ] as const)("says why a pixel it was given is not used: %s", async (standing, reason) => {
    tracking = { config: CONFIG, lastEvent: null, standing, ownPixelAllowed: standing === "switched_off" };
    await opened();
    expect(await says()).toContain("Not used");
    expect(await says()).toContain(reason);
    expect(links("Open the Meta App")).toEqual(standing === "switched_off" ? [] : ["/apps/meta"]);
  });

  it("is not offered before the Meta App allows it, and only leads there a member who may open it", async () => {
    tracking = { ...tracking, standing: "none", ownPixelAllowed: false };
    await opened();
    expect(await says()).toContain("The Meta App is off, so nothing is sent for this page.");
    expect(await says()).toContain("first turn on pixels per landing page");
    expect(await says()).not.toContain("Give this page its own pixel");
    expect(links("Open the Meta App")).toEqual(["/apps/meta"]);
    clear();
    seam.scopes = EVERYTHING.filter((scope) => scope !== "meta:read");
    await opened();
    expect(links("Open the Meta App")).toEqual([]);
  });

  it.each([
    ["sent", null, "Last event received by Meta"],
    ["failed", "Invalid token", "Last event was rejected by Meta"],
    ["skipped", "tracking_off", "Last event was not sent"],
  ])("shows what became of the last event: %s", async (status, error, said) => {
    tracking = { ...tracking, lastEvent: { eventName: "Purchase", stage: "delivered", status, pixelId: "1234567890", error, sentAt: new Date(Date.now() - 7_200_000).toISOString() } };
    await opened();
    expect(await says()).toContain(said);
    expect(await says()).toContain("Purchase ••••7890 · 2 hours ago");
    expect((await says()).includes(String(error))).toBe(status === "failed");
  });

  it("leaves the rest of the page usable when it could not be read", async () => {
    const answer = seam.apiFetch.getMockImplementation()!;
    seam.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path.endsWith("/tracking")) throw new Error("offline");
      return answer(path, init);
    });
    await show(<LandingPageDetailApp landingPageId="lp1" />);
    await button("Retry");
    expect(links("Design in Studio")).toEqual(["/ext/design?landing=lp1"]);
  });
});
