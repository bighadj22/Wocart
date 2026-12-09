// @vitest-environment happy-dom
/**
 * A dashboard built with an extension, as a build makes one: `#extensions`
 * points at another list. Its link shows in the sidebar only to members
 * holding its permission, and the Apps page lists what the server says is
 * built into the store.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const words = (text: string) => ({ ar: `${text} (ar)`, en: text, fr: `${text} (fr)` });

vi.mock("#extensions", async () => {
  const { Package } = await import("lucide-react");
  return {
    default: [
      {
        passport: {
          key: "sales-reports",
          name: "Sales reports",
          version: "1.2.0",
          publisher: "A store's own developer",
          platform: ">=10.0.0 <11.0.0",
          about: words("Reports on sales"),
          permissions: { view: words("See the reports") },
        },
        links: [{ href: "/ext/sales-reports", label: words("Reports"), icon: Package, permission: "sales-reports:view" }],
      },
    ],
  };
});

const session = vi.hoisted(() => ({
  fetchIdentity: vi.fn(),
  knownIdentity: vi.fn(),
  watchIdentity: vi.fn(() => () => {}),
  SessionUnavailableError: class extends Error {},
}));
vi.mock("@/lib/session", () => session);
const settings = vi.hoisted(() => ({ getStoreSummary: vi.fn() }));
vi.mock("@/features/settings/api", () => settings);
const apps = vi.hoisted(() => ({ listApps: vi.fn(), listBuiltInExtensions: vi.fn(), appRequest: vi.fn(), removeApp: vi.fn() }));
vi.mock("@/features/apps/api", () => apps);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const member = (role: "admin" | "staff", scopes: string[]) => ({ user: { id: "u1", name: "Lina", email: "lina@example.com" }, role, scopes });
let root: Root;
let host: HTMLDivElement;

async function render(node: React.ReactNode, identity: ReturnType<typeof member>, path = "/dashboard") {
  session.fetchIdentity.mockResolvedValue(identity);
  session.knownIdentity.mockReturnValue(identity);
  window.history.pushState({}, "", path);
  await act(async () => root.render(node));
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  window.localStorage.setItem("locale", "en");
  settings.getStoreSummary.mockResolvedValue({ name: "Maysa", domain: "maysashop.online", logo: null });
  apps.listApps.mockResolvedValue([]);
  apps.listBuiltInExtensions.mockReset();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

const link = () => host.querySelector('a[href="/ext/sales-reports"]');

describe("the sidebar of a dashboard built with an extension", () => {
  it("shows the extension's link, in the member's language, to a member holding its permission and to an admin", async () => {
    const { FrameSidebar } = await import("@/components/layout/frame");
    await render(<FrameSidebar />, member("staff", ["sales-reports:view"]));
    expect(link()?.textContent).toContain("Reports");
    act(() => root.unmount());
    root = createRoot(host);
    window.localStorage.setItem("locale", "fr");
    await render(<FrameSidebar />, member("admin", []));
    expect(link()?.textContent).toContain("Reports (fr)");
  });

  it("hides it from a member without that permission", async () => {
    const { FrameSidebar } = await import("@/components/layout/frame");
    await render(<FrameSidebar />, member("staff", ["landing_pages:read"]));
    expect(host.querySelector('a[href="/landing-pages"]')).not.toBeNull();
    expect(link()).toBeNull();
  });
});

describe("the Apps page", () => {
  const extension = {
    key: "sales-reports",
    name: "Sales reports",
    version: "1.2.0",
    publisher: "A store's own developer",
    platform: ">=10.0.0 <11.0.0",
    about: words("Reports on sales"),
    permissions: [{ permission: "sales-reports:view", label: words("See the reports") }],
    access: { scopes: [], personalData: false, hosts: [], secrets: [], storage: [], storeDb: false, media: null },
    routes: [],
    tools: [],
  };
  const section = () => host.querySelector('section[aria-labelledby="apps-built-in"]');

  it("lists what is built into the store: name, version, publisher, what it does and the permissions it adds", async () => {
    apps.listBuiltInExtensions.mockResolvedValue([extension]);
    const { default: AppsPageApp } = await import("@/features/apps/components/AppsPageApp");
    await render(<AppsPageApp />, member("admin", []), "/apps");
    expect(section()?.querySelector("h2")?.textContent).toBe("Built into this store");
    const item = section()?.querySelector('[data-extension="sales-reports"]');
    expect(item?.textContent).toContain("Sales reports");
    expect(item?.textContent).toContain("Version 1.2.0, by A store's own developer");
    expect([...item!.querySelectorAll("span")].map((node) => node.textContent)).toEqual(expect.arrayContaining(["Reports on sales", "See the reports"]));
    expect(item?.textContent).not.toMatch(/\((ar|fr)\)/);
  });

  it("shows no such section when nothing is built in", async () => {
    apps.listBuiltInExtensions.mockResolvedValue([]);
    const { default: AppsPageApp } = await import("@/features/apps/components/AppsPageApp");
    await render(<AppsPageApp />, member("admin", []), "/apps");
    expect(apps.listBuiltInExtensions).toHaveBeenCalled();
    expect(section()).toBeNull();
  });

  it("says so when the list cannot be read, and reads it again on retry", async () => {
    apps.listBuiltInExtensions.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce([extension]);
    const { default: AppsPageApp } = await import("@/features/apps/components/AppsPageApp");
    await render(<AppsPageApp />, member("admin", []), "/apps");
    const alert = [...host.querySelectorAll('[role="alert"]')].find((node) => node.textContent?.includes("What is built into this store could not be loaded."));
    expect(alert).toBeDefined();
    await act(async () => (alert!.querySelector("button") as HTMLButtonElement).click());
    await act(async () => {
      await Promise.resolve();
    });
    expect(section()).not.toBeNull();
  });
});
