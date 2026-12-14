// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({
  fetchIdentity: vi.fn(),
  knownIdentity: vi.fn(),
  watchIdentity: vi.fn(() => () => undefined),
  currentJwt: vi.fn(),
  refreshJwt: vi.fn(),
  SessionUnavailableError: class extends Error {},
}));
vi.mock("@/lib/session", () => session);

const CHOICES = {
  regions: ["eu", "us"],
  recordShares: [1, 0.5, 0.25, 0.1],
  defaults: { enabled: true, recordSessions: true, recordShare: 1, recordTypedText: true, captureClicks: true },
};

const server = vi.hoisted(() => ({
  clarity: null as null | Record<string, unknown>,
  posthog: null as null | Record<string, unknown>,
  refuse: null as null | { code: string },
  calls: [] as Array<{ method: string; path: string; body?: any }>,
}));
vi.mock("@/lib/api", () => {
  class ApiError extends Error {
    constructor(
      message: string,
      public status: number,
      public code?: string,
      public category?: string,
      public context?: Record<string, unknown>,
    ) {
      super(message);
    }
  }
  return {
    ApiError,
    apiFetch: vi.fn(async (path: string, init: RequestInit = {}) => {
      const method = init.method ?? "GET";
      const body = init.body ? JSON.parse(String(init.body)) : undefined;
      server.calls.push({ method, path, ...(body === undefined ? {} : { body }) });
      if (method === "PUT" && server.refuse) throw new ApiError("Refused in English", 400, "VALIDATION_FAILED", "validation", { issues: [{ path: "x", code: server.refuse.code, message: "Refused in English" }] });
      if (method === "GET" && path === "/api/apps")
        return { success: true, data: [{ key: "clarity", category: "marketing", status: server.clarity ? "on" : "not_set_up" }, { key: "posthog", category: "marketing", status: server.posthog ? "on" : "not_set_up" }] };
      if (method === "GET" && path === "/api/apps/clarity") return { success: true, data: { setup: server.clarity, preview: null } };
      if (method === "PUT" && path === "/api/apps/clarity") {
        server.clarity = { enabled: body.enabled, projectId: "3t0wlogvdz" };
        return { success: true, data: { setup: server.clarity, preview: null } };
      }
      if (method === "GET" && path === "/api/apps/posthog") return { success: true, data: { setup: server.posthog, preview: null, choices: CHOICES } };
      if (method === "PUT" && path === "/api/apps/posthog") {
        server.posthog = { ...body, projectKey: KEY, region: body.region ?? "eu" };
        return { success: true, data: { setup: server.posthog, preview: null, choices: CHOICES } };
      }
      if (method === "GET" && path === "/api/event-consumers") return { success: true, data: [] };
      throw new Error(`unexpected ${method} ${path}`);
    }),
  };
});
const notifications = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/notify", () => ({ notify: notifications }));

import AppPageApp from "./components/AppPageApp";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const KEY = "phc_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcdEF";
const SNIPPET = `<script>posthog.init('${KEY}', { api_host: 'https://eu.i.posthog.com', defaults: '2026-08-30' })</script>`;

let root: Root;
let host: HTMLDivElement;
const identity = (role: "admin" | "staff", scopes: string[]) => ({ user: { id: "u2", name: "Samira", email: "samira@example.com" }, role, scopes });
const ADMIN = identity("admin", []);

beforeEach(() => {
  window.localStorage.setItem("locale", "en");
  server.clarity = null;
  server.posthog = null;
  server.refuse = null;
  server.calls = [];
  notifications.success.mockClear();
  notifications.error.mockClear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

const settle = async () => {
  for (let i = 0; i < 6; i++) {
    await act(async () => {
      await vi.dynamicImportSettled();
    });
  }
};
async function open(appKey: "clarity" | "posthog", who = ADMIN) {
  session.knownIdentity.mockReturnValue(who);
  session.fetchIdentity.mockResolvedValue(who);
  await act(async () => root.render(<AppPageApp appKey={appKey} />));
  await settle();
}
const text = () => document.body.textContent ?? "";
const button = (label: string) => Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent?.trim() === label);
const writes = () => server.calls.filter((call) => call.method !== "GET");
const textInput = () => document.querySelector<HTMLInputElement>('input[type="text"]')!;
const select = (label: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.parentElement!.querySelector("select")!;
const switchFor = (label: string) => Array.from(document.querySelectorAll<HTMLElement>("span")).find((span) => span.textContent === label)!.closest("div")!.querySelector<HTMLButtonElement>('button[role="switch"]')!;
const click = async (element: Element | undefined) => {
  expect(element).toBeTruthy();
  await act(async () => (element as HTMLElement).click());
  await settle();
};
async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function choose(element: HTMLSelectElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(element, value);
    element.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

describe("the Clarity App's page", () => {
  it("says where the id is, takes Clarity's tracking code, and shows the id it kept", async () => {
    await open("clarity");
    expect(text()).toContain("open Settings → Overview and copy the Project ID");
    expect(text()).toContain("set Settings → Masking to Relaxed");
    await type(textInput(), '(window, document, "clarity", "script", "3t0wlogvdz");');
    await click(button("Save changes"));
    expect(writes()).toEqual([{ method: "PUT", path: "/api/apps/clarity", body: { projectId: '(window, document, "clarity", "script", "3t0wlogvdz");', enabled: true } }]);
    expect(textInput().value).toBe("3t0wlogvdz");
    expect(text()).not.toContain("open Settings → Overview and copy the Project ID");
    expect(notifications.success).toHaveBeenCalled();
  });

  it("turns it off and keeps the id", async () => {
    server.clarity = { enabled: true, projectId: "3t0wlogvdz" };
    await open("clarity");
    expect(textInput().value).toBe("3t0wlogvdz");
    await click(switchFor("Record my storefront"));
    await click(button("Save changes"));
    expect(writes()[0]!.body).toEqual({ projectId: "3t0wlogvdz", enabled: false });
  });

  it("says why the server refused the id, in the member's language", async () => {
    server.refuse = { code: "INVALID_PROJECT_ID" };
    await open("clarity");
    await type(textInput(), "nope");
    await click(button("Save changes"));
    expect(text()).toContain("This is not a Clarity Project ID");
    expect(text()).not.toContain("Refused in English");
    expect(notifications.error).toHaveBeenCalledWith(expect.stringContaining("This is not a Clarity Project ID"));
  });

  it("asks for the id before sending anything", async () => {
    await open("clarity");
    await click(button("Save changes"));
    expect(writes()).toEqual([]);
    expect(text()).toContain("Paste your Clarity Project ID.");
  });

  it("lets a member who may only look see it, and change nothing", async () => {
    server.clarity = { enabled: true, projectId: "3t0wlogvdz" };
    await open("clarity", identity("staff", ["clarity:read"]));
    expect(textInput().value).toBe("3t0wlogvdz");
    expect(textInput().closest("fieldset")!.disabled).toBe(true);
    expect(button("Save changes")).toBeUndefined();
  });
});

describe("the PostHog App's page", () => {
  it("never picks the region: none is chosen until the merchant or their snippet says", async () => {
    await open("posthog");
    expect(select("Data region").value).toBe("");
    await type(textInput(), SNIPPET);
    expect(select("Data region").value).toBe("eu");
    await click(button("Save changes"));
    expect(writes()).toEqual([
      { method: "PUT", path: "/api/apps/posthog", body: { enabled: true, recordSessions: true, recordShare: 1, recordTypedText: true, captureClicks: true, projectKey: SNIPPET, region: "eu" } },
    ]);
    expect(textInput().value).toBe(KEY);
  });

  it("sends a bare key with no region, and shows why the server wants one", async () => {
    server.refuse = { code: "REGION_REQUIRED" };
    await open("posthog");
    await type(textInput(), KEY);
    await click(button("Save changes"));
    expect(writes()[0]!.body.region).toBeNull();
    expect(text()).toContain("Choose where your PostHog project keeps its data: EU or US.");
  });

  it("sends every choice the merchant makes", async () => {
    await open("posthog");
    await type(textInput(), KEY);
    await choose(select("Data region"), "us");
    await choose(select("Visits recorded"), "0.25");
    await click(switchFor("Show what shoppers type"));
    await click(switchFor("Capture clicks"));
    await click(button("Save changes"));
    expect(writes()[0]!.body).toEqual({ enabled: true, projectKey: KEY, region: "us", recordSessions: true, recordShare: 0.25, recordTypedText: false, captureClicks: false });
  });

  it("hides the recording choices while visits are not recorded", async () => {
    await open("posthog");
    expect(text()).toContain("Visits recorded");
    await click(switchFor("Record visits"));
    expect(text()).not.toContain("Visits recorded");
    expect(Array.from(document.querySelectorAll("span")).some((span) => span.textContent === "Show what shoppers type")).toBe(false);
    expect(text()).toContain("5,000 recordings a month");
  });

  it("never claims PostHog cannot see what shoppers type", async () => {
    await open("posthog");
    expect(text()).toContain("recordings show what they type in the order form");
    expect(text()).not.toContain("never their name, phone or address");
  });

  it("opens on the saved setup", async () => {
    server.posthog = { enabled: false, projectKey: KEY, region: "us", recordSessions: true, recordShare: 0.5, recordTypedText: false, captureClicks: true };
    await open("posthog");
    expect(textInput().value).toBe(KEY);
    expect(select("Data region").value).toBe("us");
    expect(select("Visits recorded").value).toBe("0.5");
    expect(switchFor("Send my storefront to PostHog").getAttribute("aria-checked")).toBe("false");
    expect(switchFor("Show what shoppers type").getAttribute("aria-checked")).toBe("false");
  });
});
