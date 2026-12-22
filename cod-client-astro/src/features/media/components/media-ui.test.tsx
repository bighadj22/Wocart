// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Identity } from "@/lib/gate";
import { ConfirmDialogProvider } from "@/components/ui";
import type { LibraryImage, MediaFolderInfo, MediaUse } from "../api";

const api = vi.hoisted(() => ({ apiFetch: vi.fn() }));
const auth = vi.hoisted(() => ({ identity: null as Identity | null }));
const uploads = vi.hoisted(() => ({ wait: Promise.resolve() as Promise<void> }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/api", () => ({ ...api, ApiError: class ApiError extends Error { constructor(public readonly code: string) { super(code); } } }));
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

import { ApiError } from "@/lib/api";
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
  name: null,
  folderId: null,
  createdAt: `2026-12-${String(n).padStart(2, "0")}T10:00:00.000Z`,
});

/** The server's library: two images a page, newest first; `shown` are the ones it refuses to delete. */
const server = { images: [] as LibraryImage[], shown: new Set<string>(), folders: [] as MediaFolderInfo[], uses: [] as MediaUse[], down: false };
const refuse = (code: string) => new (ApiError as unknown as new (code: string) => Error)(code);

function answer(path: string, init?: RequestInit) {
  if (server.down) throw new Error("offline");
  const url = new URL(path, "https://api.test");
  if (url.pathname === "/api/media/release") {
    const { keys } = JSON.parse(String(init?.body)) as { keys: string[] };
    const released = keys.filter((key) => !server.shown.has(key));
    server.images = server.images.filter((item) => !released.includes(item.key));
    return { success: true, data: { released, shown: keys.filter((key) => server.shown.has(key)) } };
  }
  const body = init?.body ? (JSON.parse(String(init.body)) as { keys: string[]; key: string; name: string; folderId: string | null }) : null;
  if (url.pathname === "/api/media/uses") return { success: true, data: { uses: server.uses, more: false } };
  if (url.pathname === "/api/media/rename") return { success: true, data: { ...server.images.find((item) => item.key === body!.key)!, name: body!.name } };
  if (url.pathname === "/api/media/move") {
    if (body!.folderId !== null && !server.folders.some((item) => item.id === body!.folderId)) throw refuse("MEDIA_FOLDER_NOT_FOUND");
    server.images = server.images.map((item) => (body!.keys.includes(item.key) ? { ...item, folderId: body!.folderId } : item));
    return { success: true, data: { moved: body!.keys.length } };
  }
  if (url.pathname.startsWith("/api/media/folders")) {
    const id = url.pathname.split("/")[4];
    if (!init?.method) return { success: true, data: server.folders };
    if (body && server.folders.some((item) => item.name === body.name)) throw refuse("MEDIA_FOLDER_NAME_TAKEN");
    if (init.method === "DELETE") {
      server.folders = server.folders.filter((item) => item.id !== id);
      server.images = server.images.map((item) => (item.folderId === id ? { ...item, folderId: null } : item));
      return { success: true, data: { id, name: "" } };
    }
    const folder = { id: id ?? `f${server.folders.length + 1}`, name: body!.name };
    server.folders = [...server.folders.filter((item) => item.id !== id), folder];
    return { success: true, data: folder };
  }
  const folder = url.searchParams.get("folder");
  const search = url.searchParams.get("search") ?? "";
  const inFolder = (item: LibraryImage) => (folder === "products" || folder === "landing" ? item.folderId === null && item.key.startsWith(`${folder}/`) : item.folderId === folder);
  const all = server.images.filter((item) => (!folder || inFolder(item)) && (item.name ?? "").includes(search));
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
  server.folders = [];
  server.uses = [];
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

const show = (ui: React.ReactNode) => act(async () => root.render(<ConfirmDialogProvider>{ui}</ConfirmDialogProvider>));
const text = () => document.body.textContent ?? "";
const sources = () => [...document.querySelectorAll("li.group img")].map((img) => img.getAttribute("src"));
const button = (name: string | RegExp) => {
  const found = [...document.querySelectorAll<HTMLButtonElement>("button")].filter((el) => {
    const label = el.getAttribute("aria-label") ?? el.textContent?.trim() ?? "";
    return typeof name === "string" ? label === name : name.test(label);
  });
  expect(found.length, `button ${name}`).toBeGreaterThan(0);
  return found.at(-1)!;
};
const press = (name: string | RegExp) => act(async () => button(name).click());
const tile = (index: number) => document.querySelectorAll<HTMLElement>("li.group")[index]!;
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

const type = (input: HTMLInputElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
const inDialog = <T extends Element>(selector: string) => [...document.querySelectorAll('[role="dialog"]')].at(-1)!.querySelector<T>(selector)!;
const submit = () => act(async () => void inDialog<HTMLFormElement>("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
const requests = (path: string) => api.apiFetch.mock.calls.filter(([url]) => (url as string).startsWith(path)).map(([, init]) => JSON.parse(String((init as RequestInit | undefined)?.body ?? "null")));

describe("the merchant's folders", () => {
  const summer = { id: "f1", name: "Summer" };

  it("are made, opened and filled by an upload", async () => {
    await show(<MediaPageApp />);
    await press("New folder");
    await type(inDialog("input"), "Summer");
    await submit();
    expect(text()).toContain("This folder is empty");
    await upload(document.querySelector('input[type="file"]')!, "Robe rouge.webp");
    expect(sources()).toEqual(["https://m.test/products/Robe rouge.webp"]);
    expect(tile(0).textContent).toContain("Robe rouge");
    expect(tile(0).textContent).not.toContain(".webp");
    await press("Products and store");
    expect(sources()).toEqual([image(5).thumbUrl, image(4).thumbUrl]);
  });

  it("say why a name is refused, and stay to be corrected", async () => {
    server.folders = [summer];
    await show(<MediaPageApp />);
    await press("New folder");
    await type(inDialog("input"), "Summer");
    await submit();
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain("You already have a folder with this name.");
    await type(inDialog("input"), "Winter");
    await submit();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(server.folders.map((folder) => folder.name)).toEqual(["Summer", "Winter"]);
  });

  it("take the images moved to them, which leave the folder on screen", async () => {
    server.folders = [summer];
    await show(<MediaPageApp />);
    await press("Products and store");
    await check(0);
    await press("Move to");
    await press("Summer");
    expect(sources()).toEqual([image(4).thumbUrl]);
    expect(requests("/api/media/move")).toEqual([{ keys: [image(5).key], folderId: "f1" }]);
    expect(toast.success).toHaveBeenCalledWith("Image moved to “Summer”");
    expect(text()).not.toContain("selected");

    await press("Summer");
    await check(0);
    await press("Move to");
    await press("Take out of this folder");
    expect(sources()).toEqual([]);
    expect(server.images.every((item) => item.folderId === null)).toBe(true);
  });

  it("can be made for the images being moved, which go in it", async () => {
    await show(<MediaPageApp />);
    await check(0);
    await press("Move to");
    await press("New folder");
    await type(inDialog("input"), "Winter");
    await submit();
    expect(requests("/api/media/move")).toEqual([{ keys: [image(5).key], folderId: "f1" }]);
    expect(toast.success).toHaveBeenCalledWith("Image moved to “Winter”");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("keep their images on screen, among all of them, when deleted", async () => {
    server.folders = [summer];
    server.images = [{ ...image(5), folderId: "f1" }];
    await show(<MediaPageApp />);
    await press("Summer");
    await press("Options for the folder Summer");
    await press("Delete folder");
    await press("Delete");
    expect(server.folders).toEqual([]);
    expect(sources()).toEqual([image(5).thumbUrl]);
    expect(button("All").getAttribute("aria-current")).toBe("true");
  });

  it("say when another member deleted the one chosen, and read the folders again", async () => {
    server.folders = [summer];
    await show(<MediaPageApp />);
    server.folders = [];
    await check(0);
    await press("Move to");
    await press("Summer");
    expect(toast.error).toHaveBeenCalledWith("This folder no longer exists.");
    expect(text()).not.toContain("Summer");
    expect(sources()).toHaveLength(2);
  });

  it("are looked at, and not changed, by a member who only reads products", async () => {
    server.folders = [summer];
    auth.identity = { ...auth.identity!, role: "staff", scopes: ["products:read"] } as Identity;
    await show(<MediaPageApp />);
    await press("Summer");
    expect(text()).not.toContain("New folder");
    expect(document.querySelector('[aria-label^="Options for the folder"]')).toBeNull();
  });
});

describe("searching by name", () => {
  it("asks once the merchant stops typing, and shows everything again when cleared", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      server.images = [{ ...image(5), name: "robe" }, { ...image(4), name: "sac" }];
      await show(<MediaPageApp />);
      const field = document.querySelector<HTMLInputElement>('input[type="search"]')!;
      const before = api.apiFetch.mock.calls.length;
      await type(field, "ro");
      await type(field, "robe");
      expect(api.apiFetch.mock.calls.length).toBe(before);
      await act(async () => void vi.advanceTimersByTime(300));
      expect(api.apiFetch.mock.calls.length).toBe(before + 1);
      expect(sources()).toEqual([image(5).thumbUrl]);
      await type(field, "chaussure");
      await act(async () => void vi.advanceTimersByTime(300));
      expect(text()).toContain("No image found");
      await type(field, "");
      await act(async () => void vi.advanceTimersByTime(0));
      expect(sources()).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("one image", () => {
  it("is renamed, and shows its new name in the list", async () => {
    await show(<MediaPageApp />);
    await press(/^Open the image/);
    expect(inDialog("form").textContent).not.toContain("Save");
    await type(inDialog("input"), "Robe rouge");
    await submit();
    expect(requests("/api/media/rename")).toEqual([{ key: image(4).key, name: "Robe rouge" }]);
    expect(tile(1).textContent).toContain("Robe rouge");
  });

  it("says where the store shows it, with the page to change it, and is not deleted from there", async () => {
    server.uses = [
      { place: "product", id: "p 1", title: "Robe" },
      { place: "logo", id: null, title: null },
      { place: "member", id: "u-lina", title: "Lina" },
      { place: "theme", id: null, title: null },
    ];
    await show(<MediaPageApp />);
    await press(/^Open the image/);
    const links = [...document.querySelectorAll('[role="dialog"] section a')].map((link) => [link.getAttribute("href"), link.textContent]);
    expect(links).toEqual([["/products/p%201/edit", "RobeProduct"], ["/settings", "Store logo"], ["/team/u-lina", "LinaTeam member"]]);
    expect(document.querySelector('[role="dialog"] section')!.textContent).toContain("Store design");
    expect(button("Delete").disabled).toBe(true);
  });

  it("can be deleted when nothing shows it", async () => {
    await show(<MediaPageApp />);
    await press(/^Open the image/);
    expect(text()).toContain("Your store does not show this image anywhere.");
    expect(button("Delete").disabled).toBe(false);
  });

  it("is looked for again when the store refuses to delete it", async () => {
    server.shown.add(image(4).key);
    await show(<MediaPageApp />);
    await press(/^Open the image/);
    server.uses = [{ place: "logo", id: null, title: null }];
    await press("Delete");
    await press("Delete");
    expect(document.querySelector('[role="dialog"] section')!.textContent).toContain("Store logo");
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
