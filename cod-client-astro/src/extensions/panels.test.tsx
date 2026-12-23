// @vitest-environment happy-dom
/**
 * Extensions' panels inside the dashboard's own pages: whose code is loaded,
 * what it is given, and that one that fails takes nothing with it.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PanelProps } from "./index";

const words = (text: string) => ({ ar: `${text} (ar)`, en: text, fr: `${text} (fr)` });
const seam = vi.hoisted(() => ({ extensions: [] as unknown[], on: null as ReadonlySet<string> | null, identity: { role: "staff", scopes: [] as string[] } }));
vi.mock("#extensions", () => ({ default: seam.extensions }));
vi.mock("./active", () => ({ useActiveExtensions: () => seam.on }));
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("@/features/auth/components/RequireAuth", () => ({
  RequireAuth: ({ children }: { children: React.ReactNode }) => children,
  useIdentity: () => seam.identity,
  canScope: (identity: { role: string; scopes: string[] }, scope: string) => identity.role === "admin" || identity.scopes.includes(scope),
}));

import { ExtensionPanels } from "./panels";
import { useExtension } from "./runtime";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLDivElement;
const loaded = { points: 0 };
function Points({ place, id }: PanelProps) {
  const { key } = useExtension();
  if (id === "broken") throw new Error("no such customer");
  return <p data-points="">{`${key} ${place} ${id}`}</p>;
}
const panel = (over: object = {}) => ({ place: "customer", title: words("Points"), permission: "loyalty:view", load: async () => { loaded.points += 1; return { default: Points }; }, ...over });
const extension = (key: string, panels: unknown[]) => ({ passport: { key, name: key.toUpperCase(), permissions: {} }, panels });

beforeEach(() => {
  window.localStorage.setItem("locale", "en");
  loaded.points = 0;
  seam.extensions.length = 0;
  seam.extensions.push(extension("loyalty", [panel()]));
  seam.on = new Set(["loyalty", "other"]);
  seam.identity = { role: "staff", scopes: ["loyalty:view"] };
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

async function show(id: string | null, place: PanelProps["place"] = "customer") {
  await act(async () => root.render(<div><h1>The page</h1><ExtensionPanels place={place} id={id} /></div>));
  await act(async () => { await vi.dynamicImportSettled(); });
}
const cards = () => [...host.querySelectorAll("[data-extension-panel]")];

describe("an extension's panel", () => {
  it("is a card of the page's, titled by the dashboard and given the record the page shows", async () => {
    await show("cus_1");
    expect(cards().map((card) => [card.getAttribute("data-extension-panel"), card.querySelector("h2")?.textContent, card.querySelector("header p")?.textContent])).toEqual([["loyalty", "Points", "From LOYALTY"]]);
    expect(host.querySelector("[data-points]")?.textContent).toBe("loyalty customer cus_1");
  });

  it.each([
    ["its extension is off", () => { seam.on = new Set(["other"]); }],
    ["it is not known yet whether it is on", () => { seam.on = null; }],
    ["the member lacks its permission", () => { seam.identity = { role: "staff", scopes: ["customers:read"] }; }],
    ["the page is another", () => { seam.extensions[0] = extension("loyalty", [panel({ place: "order" })]); }],
  ])("is not shown, nor its code loaded, while %s", async (_, given) => {
    given();
    await show("cus_1");
    expect(cards()).toEqual([]);
    expect(loaded.points).toBe(0);
  });

  it("that throws or cannot load says so in its own card, and the page and the other panels stay", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    seam.extensions.push(extension("other", [panel({ permission: "loyalty:view", load: async () => { throw new Error("chunk is gone"); } }), panel({ load: async () => ({ default: () => <p data-fine="">fine</p> }) })]));
    await show("broken");
    expect(cards().map((card) => card.querySelector("header + div")?.textContent)).toEqual(["LOYALTY could not show this. The rest of the page works.", "OTHER could not show this. The rest of the page works.", "fine"]);
    expect(host.querySelector("h1")?.textContent).toBe("The page");
    await show("cus_2");
    expect(host.querySelector("[data-points]")?.textContent).toBe("loyalty customer cus_2");
  });
});
