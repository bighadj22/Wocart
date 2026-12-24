// @vitest-environment happy-dom
/**
 * An extension's screen, as the page the build makes mounts it: after
 * sign-in and the page's permission, with the member's language, their
 * permissions and the store's API.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({
  fetchIdentity: vi.fn(),
  knownIdentity: vi.fn(),
  watchIdentity: vi.fn(() => () => {}),
}));
vi.mock("@/lib/session", () => session);
const seam = vi.hoisted(() => {
  class ApiError extends Error {
    constructor(message: string, readonly status: number, readonly code?: string) {
      super(message);
    }
  }
  return { ApiError, apiFetch: vi.fn() };
});
vi.mock("@/lib/api", () => seam);
const on = vi.hoisted(() => ({ keys: null as ReadonlySet<string> | null }));
vi.mock("../active", () => ({ useActiveExtensions: () => on.keys }));

import { ApiError, useExtension, type ExtensionRuntime } from "./index";
import { ExtensionRoot } from "./runtime";
import { useConfirmDialog } from "./ui";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const member = (role: "admin" | "staff", scopes: string[]) => ({ user: { id: "u1", name: "Lina", email: "lina@example.com" }, role, scopes });
let root: Root;
let host: HTMLDivElement;
let seen: ExtensionRuntime | null;
let mounts: number;

function Screen() {
  seen = useExtension();
  mounts += 1;
  return <p data-screen="">The reports</p>;
}

async function open(identity: ReturnType<typeof member> | null, permission = "sales-reports:view", frame: "dashboard" | "full" = "dashboard") {
  session.fetchIdentity.mockResolvedValue(identity);
  session.knownIdentity.mockReturnValue(identity ?? undefined);
  await act(async () =>
    root.render(
      <ExtensionRoot extension="sales-reports" permission={permission} frame={frame}>
        <Screen />
      </ExtensionRoot>,
    ),
  );
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  window.localStorage.setItem("locale", "en");
  on.keys = new Set(["sales-reports"]);
  seen = null;
  mounts = 0;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  seam.apiFetch.mockReset();
});

describe("an extension page", () => {
  it("mounts the screen for a member holding the page's permission", async () => {
    await open(member("staff", ["sales-reports:view"]));
    expect(host.querySelector("[data-screen]")?.textContent).toBe("The reports");
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });

  it("mounts it for an admin, who holds every permission", async () => {
    await open(member("admin", []));
    expect(host.querySelector("[data-screen]")).not.toBeNull();
  });

  it("shows the dashboard's no-access message to a member without it, and never mounts the screen", async () => {
    await open(member("staff", ["orders:read", "sales-reports:export"]));
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("You do not have permission to access this page. Please contact your administrator if you believe this is an error.");
    expect(mounts).toBe(0);
  });

  it("offers a way back to the dashboard on a full-screen page, which has no sidebar", async () => {
    await open(member("staff", ["orders:read"]), "sales-reports:view", "full");
    const back = host.querySelector<HTMLAnchorElement>("a[data-extension-back]");
    expect([back?.getAttribute("href"), back?.textContent]).toEqual(["/", "Back to dashboard"]);
    expect(mounts).toBe(0);
  });

  it("leaves the way back to the sidebar on a dashboard page", async () => {
    await open(member("staff", ["orders:read"]), "sales-reports:view", "dashboard");
    expect(host.querySelector("a")).toBeNull();
  });

  it("never mounts the screen of an extension that is off, and leads whoever can turn it on to its page", async () => {
    on.keys = new Set(["other"]);
    await open(member("admin", []));
    const off = () => host.querySelector('[data-extension-off="sales-reports"]');
    expect([off()?.querySelector("h2")?.textContent, off()?.querySelector("a")?.getAttribute("href")]).toEqual(["This extension is off", "/apps/extensions/sales-reports"]);
    act(() => root.unmount());
    root = createRoot(host);
    await open(member("staff", ["sales-reports:view"]), "sales-reports:view", "full");
    expect([off()?.querySelector("p")?.textContent, off()?.querySelector("a")?.getAttribute("href")]).toEqual(["An admin can turn it on.", "/"]);
    expect(mounts).toBe(0);
  });

  it("waits while it is not known whether the extension is on", async () => {
    on.keys = null;
    await open(member("admin", []));
    expect(host.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(mounts).toBe(0);
  });

  it("holds the screen back until the server answers who is signed in", async () => {
    session.fetchIdentity.mockReturnValue(new Promise(() => {}));
    session.knownIdentity.mockReturnValue(undefined);
    await act(async () =>
      root.render(
        <ExtensionRoot extension="sales-reports" permission="sales-reports:view" frame="dashboard">
          <Screen />
        </ExtensionRoot>,
      ),
    );
    expect(host.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(mounts).toBe(0);
  });
});

describe("the dashboard's dialogs", () => {
  it("lets the screen ask the member to confirm, as every dashboard page can", async () => {
    let confirmed: Promise<boolean> | null = null;
    function Asking() {
      const confirm = useConfirmDialog();
      return (
        <button type="button" data-remove="" onClick={() => (confirmed = confirm({ title: "Remove the hero?", confirmLabel: "Remove", tone: "danger" }))}>
          Remove
        </button>
      );
    }
    session.fetchIdentity.mockResolvedValue(member("staff", ["sales-reports:view"]));
    session.knownIdentity.mockReturnValue(member("staff", ["sales-reports:view"]));
    await act(async () =>
      root.render(
        <ExtensionRoot extension="sales-reports" permission="sales-reports:view" frame="full">
          <Asking />
        </ExtensionRoot>,
      ),
    );
    await act(async () => host.querySelector<HTMLButtonElement>("[data-remove]")!.click());
    expect(confirmed).not.toBeNull();
    expect(document.body.textContent).toContain("Remove the hero?");
  });
});

describe("useExtension", () => {
  it("gives the screen its key, the member's language and direction, and their permissions", async () => {
    window.localStorage.setItem("locale", "ar");
    await open(member("staff", ["sales-reports:view", "orders:read"]));
    expect(seen).toMatchObject({ key: "sales-reports", locale: "ar", dir: "rtl" });
    expect([seen!.can("orders:read"), seen!.can("sales-reports:export")]).toEqual([true, false]);
  });

  it("is left to right in English and French", async () => {
    window.localStorage.setItem("locale", "fr");
    await open(member("staff", ["sales-reports:view"]));
    expect(seen).toMatchObject({ locale: "fr", dir: "ltr" });
  });

  it("works only on an extension page", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(act(async () => root.render(<Screen />))).rejects.toThrow("useExtension() works only in a screen or panel the dashboard mounts");
  });
});

describe("the screen's API", () => {
  it("calls the extension's own routes through the dashboard's client, signed in as the member", async () => {
    seam.apiFetch.mockResolvedValue({ success: true, data: { orders: 3 } });
    await open(member("staff", ["sales-reports:view"]));
    expect(await seen!.api("/api/ext/sales-reports/summary", { method: "POST" })).toEqual({ success: true, data: { orders: 3 } });
    expect(seam.apiFetch).toHaveBeenCalledWith("/api/ext/sales-reports/summary", { method: "POST" });
  });

  it("passes the API's refusal on as the ApiError the screen imports", async () => {
    seam.apiFetch.mockRejectedValue(new seam.ApiError("Not allowed", 403, "FORBIDDEN"));
    await open(member("staff", ["sales-reports:view"]));
    const refusal = await seen!.api("/api/ext/sales-reports").catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(ApiError);
    expect(refusal).toMatchObject({ status: 403, code: "FORBIDDEN" });
  });

  it("keeps the query a route is given", async () => {
    await open(member("staff", ["sales-reports:view"]));
    await seen!.api("/api/ext/sales-reports?month=12&q=a%20b");
    expect(seam.apiFetch).toHaveBeenCalledWith("/api/ext/sales-reports?month=12&q=a%20b", undefined);
  });

  it.each([
    ["https://evil.test/api/ext/sales-reports"], ["//evil.test/api/ext/sales-reports"], ["/\\evil.test/api/ext/sales-reports"], ["@evil.test/api/ext/sales-reports"], ["api/ext/sales-reports"],
    ["/api/orders"], ["/api/team"], ["/api/extensions/sales-reports/state"], ["/api/ext/other/notes"], ["/api/ext/sales-reports-old"], ["/api/ext/sales-reports/../other/notes"],
    ["/api/ext/sales-reports/../../orders"], ["/api/ext/sales-reports/%2e%2e/%2E%2E/orders"], ["/api/ext/sales-reports/..\\..\\orders"], ["/api/ext/sales-reports/\t../../orders"], ["/api/ext/x/../../orders?/api/ext/sales-reports/"],
  ])("refuses %s: a screen reaches its own routes and nothing else of the store's, whoever is signed in", async (path) => {
    await open(member("admin", []));
    await expect(seen!.api(path)).rejects.toThrow(`"${path}" must be /api/ext/sales-reports or under it`);
    expect(seam.apiFetch).not.toHaveBeenCalled();
  });
});
