// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Identity } from "@/lib/gate";
import type { LibraryImage } from "../api";

const api = vi.hoisted(() => ({ apiFetch: vi.fn() }));
const auth = vi.hoisted(() => ({ identity: null as Identity | null }));
const uploads = vi.hoisted(() => ({ wait: Promise.resolve() as Promise<void> }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/api", () => ({ ...api, ApiError: class ApiError extends Error {} }));
vi.mock("@/lib/notify", () => ({ notify: toast }));
vi.mock("@/features/auth/components/RequireAuth", () => ({
  RequireAuth: ({ children }: { children: React.ReactNode }) => children,
  useIdentity: () => auth.identity,
  canScope: (identity: Identity | null, scope: string) => identity?.role === "admin" || Boolean(identity?.scopes.includes(scope)),
}));
vi.mock("@/features/uploads/useImageUpload", () => ({
  useImageUpload: (folder: string) => ({ progress: null, upload: async (file: File) => {
      await uploads.wait;
      return { key: `${folder}/${file.name}`, url: `https://m.test/${folder}/${file.name}`, width: 10, height: 10 };
    },
  }),
}));

import MediaPageApp from "./MediaPageApp";
import { PickFromLibrary } from "./PickFromLibrary";
import { ImageUploader } from "@/features/uploads/components/ImageUploader";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const image = (n: number, folder = "products"): LibraryImage => ({
  key: `${folder}/${n}.webp`,
  url: `https://m.test/${folder}/${n}.webp`,
  thumbUrl: `https://m.test/${folder}/${n}.webp?tr=w-400`,
  width: 800,
  height: 600,
  createdAt: `2026-12-${String(n).padStart(2, "0")}T10:00:00.000Z`,
});

/** The server's library: two images a page, newest first; `shown` are the ones it refuses to delete. */
const server = { images: [] as LibraryImage[], shown: new Set<string>(), down: false };

function answer(path: string, init?: RequestInit) {
  if (server.down) throw new Error("offline");
  const url = new URL(path, "https://api.test");
  if (url.pathname === "/api/media/release") {
    const { keys } = JSON.parse(String(init?.body)) as { keys: string[] };
    const released = keys.filter((key) => !server.shown.has(key));
    server.images = server.images.filter((item) => !released.includes(item.key));
    return { success: true, data: { released, shown: keys.filter((key) => server.shown.has(key)) } };
  }
  const folder = url.searchParams.get("folder");
  const all = server.images.filter((item) => !folder || item.key.startsWith(`${folder}/`));
  const from = Number(url.searchParams.get("after") ?? 0);
  return { success: true, data: all.slice(from, from + 2), count: 2, nextCursor: from + 2 < all.length ? String(from + 2) : null };
}

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  window.localStorage.setItem("locale", "en");
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  server.images = [image(5), image(4), image(3, "landing")];
  server.shown = new Set();
  server.down = false;
  uploads.wait = Promise.resolve();
  auth.identity = { user: { id: "u1", name: "Samia", email: "s@example.com" }, role: "admin", scopes: [] } as unknown as Identity;
  for (const fn of [api.apiFetch, toast.success, toast.error]) fn.mockReset();
  api.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => answer(path, init));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

const show = (ui: React.ReactNode) => act(async () => root.render(ui));
const text = () => document.body.textContent ?? "";
const sources = () => [...document.querySelectorAll("li img")].map((img) => img.getAttribute("src"));
const button = (name: string | RegExp) => {
  const found = [...document.querySelectorAll<HTMLButtonElement>("button")].filter((el) => {
    const label = el.getAttribute("aria-label") ?? el.textContent?.trim() ?? "";
    return typeof name === "string" ? label === name : name.test(label);
  });
  expect(found.length, `button ${name}`).toBeGreaterThan(0);
  return found.at(-1)!;
};
const press = (name: string | RegExp) => act(async () => button(name).click());
const tile = (index: number) => document.querySelectorAll<HTMLElement>("li")[index]!;
const check = (index: number) => act(async () => tile(index).querySelector<HTMLButtonElement>('[role="checkbox"]')!.click());
const upload = (input: HTMLInputElement, ...names: string[]) =>
  act(async () => {
    Object.defineProperty(input, "files", { configurable: true, value: names.map((name) => new File(["x"], name, { type: "image/webp" })) });
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });

describe("the media library page", () => {
  it("shows small previews, a page at a time, until there are no more", async () => {
    await show(<MediaPageApp />);
    expect(sources()).toEqual([image(5).thumbUrl, image(4).thumbUrl]);
    await press("Load more");
    expect(sources()).toHaveLength(3);
    expect(text()).not.toContain("Load more");
  });

  it("shows one folder at a time", async () => {
    await show(<MediaPageApp />);
    await check(0);
    await press("Clear");
    await press("Landing pages");
    expect(sources()).toEqual([image(3, "landing").thumbUrl]);
    expect(text()).not.toContain("selected");
  });

  it("deletes what nothing shows, and marks what the store still uses", async () => {
    server.shown.add(image(4).key);
    await show(<MediaPageApp />);
    await check(0);
    await check(1);
    expect(text()).toContain("2 images selected");
    await press("Delete");
    expect(server.images).toHaveLength(3);
    await press("Delete");
    expect(sources()).toEqual([image(4).thumbUrl]);
    expect(tile(0).textContent).toContain("In use");
    expect(toast.success).toHaveBeenCalledWith("Image deleted");
    expect(toast.error).toHaveBeenCalledWith("1 image is still used in your store. Remove it from there first.");
  });

  it("leaves the image open when its deletion is not confirmed", async () => {
    await show(<MediaPageApp />);
    await press(/^Open the image/);
    await press("Delete");
    expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
    await act(async () => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    expect(text()).toContain("800 × 600");
    expect(server.images).toHaveLength(3);
  });

  it("reads on when a whole page was deleted", async () => {
    await show(<MediaPageApp />);
    await check(0);
    await check(1);
    await press("Delete");
    await press("Delete");
    expect(sources()).toEqual([image(3, "landing").thumbUrl]);
  });

  it("keeps an image and says so when its deletion fails", async () => {
    await show(<MediaPageApp />);
    await check(0);
    await press("Delete");
    server.down = true;
    await press("Delete");
    expect(sources()).toHaveLength(2);
    expect(toast.error).toHaveBeenCalledWith("The action could not be completed. Please try again.");
  });

  it("puts new images first, in the folder on screen", async () => {
    await show(<MediaPageApp />);
    await press("Landing pages");
    await upload(document.querySelector('input[type="file"]')!, "a.webp", "b.webp");
    expect(sources()).toEqual(["https://m.test/landing/b.webp", "https://m.test/landing/a.webp", image(3, "landing").thumbUrl]);
  });

  it("keeps an upload out of a folder opened while it was on its way", async () => {
    let arrive = () => {};
    uploads.wait = new Promise((resolve) => (arrive = resolve));
    await show(<MediaPageApp />);
    await upload(document.querySelector('input[type="file"]')!, "late.webp");
    await press("Landing pages");
    await act(async () => arrive());
    expect(sources()).toEqual([image(3, "landing").thumbUrl]);
  });

  it("offers a retry when the images cannot be read", async () => {
    server.down = true;
    await show(<MediaPageApp />);
    expect(text()).toContain("Your images could not be loaded.");
    server.down = false;
    await press("Retry");
    expect(sources()).toHaveLength(2);
  });

  it("lets a member who only reads products look, and nothing else", async () => {
    auth.identity = { ...auth.identity!, role: "staff", scopes: ["products:read"] } as Identity;
    await show(<MediaPageApp />);
    expect(sources()).toHaveLength(2);
    expect(document.querySelector('[role="checkbox"]')).toBeNull();
    expect(text()).not.toContain("Upload images");
    await press(/^Open the image/);
    expect(text()).toContain("800 × 600");
    expect(text()).not.toContain("Delete");
  });

  it("is closed to a member who cannot read products", async () => {
    auth.identity = { ...auth.identity!, role: "staff", scopes: ["orders:read"] } as Identity;
    await show(<MediaPageApp />);
    expect(api.apiFetch).not.toHaveBeenCalled();
    expect(sources()).toHaveLength(0);
  });
});

describe("choosing from the library", () => {
  it("gives several images in the order they were chosen, never one already there", async () => {
    const picked = vi.fn();
    server.images = [image(5), image(4)];
    await show(<PickFromLibrary multiple taken={[image(5).key]} onPick={picked} />);
    await press("Choose from library");
    expect(tile(0).textContent).toContain("Added");
    expect(tile(0).querySelector("button")!.disabled).toBe(true);
    await act(async () => tile(1).querySelector("button")!.click());
    await upload(document.querySelector('input[type="file"]')!, "new.webp");
    await press("Add 2 images");
    expect(picked).toHaveBeenCalledWith([
      { key: image(4).key, url: image(4).url, width: 800, height: 600 },
      { key: "products/new.webp", url: "https://m.test/products/new.webp", width: 10, height: 10 },
    ]);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("gives one image: another choice replaces the first", async () => {
    const changed = vi.fn();
    await show(<ImageUploader value={null} onChange={changed} alt="Logo" />);
    await press("Choose from library");
    await act(async () => tile(0).querySelector("button")!.click());
    await act(async () => tile(1).querySelector("button")!.click());
    await press("Use this image");
    expect(changed.mock.calls).toEqual([[{ key: image(4).key, url: image(4).url, width: 800, height: 600 }]]);
  });

  it("is not offered to a member who cannot read products", async () => {
    auth.identity = { ...auth.identity!, role: "staff", scopes: ["product_groups:manage"] } as Identity;
    await show(<PickFromLibrary onPick={vi.fn()} />);
    expect(document.querySelector("button")).toBeNull();
  });
});
