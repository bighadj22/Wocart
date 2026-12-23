// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", () => ({ apiFetch }));
const renewIdentity = vi.hoisted(() => vi.fn());
vi.mock("@/lib/session", () => ({ renewIdentity }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const LINA = "https://media.shop.dz/team/lina.webp";
const LINA_NOW = "https://media.shop.dz/team/lina-2.webp";
const answer = (...rows: Array<[string, string]>) => ({ success: true, data: rows.map(([userId, image]) => ({ userId, image })) });

let host: HTMLDivElement;
let root: Root;
let photos: typeof import("./photos");
let MemberAvatar: typeof import("./components/MemberAvatar").MemberAvatar;

beforeEach(async () => {
  vi.resetModules();
  apiFetch.mockReset();
  renewIdentity.mockReset().mockResolvedValue(null);
  photos = await import("./photos");
  ({ MemberAvatar } = await import("./components/MemberAvatar"));
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.useRealTimers();
});

const show = (...ids: Array<string | null>) => act(async () => root.render(ids.map((id, index) => <MemberAvatar key={index} userId={id} name={id ?? "Nobody"} />)));
const shown = () => Array.from(host.querySelectorAll("img")).map((img) => img.getAttribute("src"));

describe("members' photos, where only their ids are known", () => {
  it("are read once for every row, and leave an initial for whoever has none", async () => {
    apiFetch.mockResolvedValue(answer(["lina", LINA]));
    await show("lina", "omar", "lina", null);
    expect(apiFetch.mock.calls).toEqual([["/api/team/photos"]]);
    expect(shown()).toEqual([LINA, LINA]);
    expect(host.textContent).toBe("ON");
  });

  it("are read again only once a minute has passed", async () => {
    vi.useFakeTimers();
    apiFetch.mockResolvedValue(answer(["lina", LINA]));
    await show("lina");
    await show();
    vi.advanceTimersByTime(59_000);
    await show("lina");
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(shown()).toEqual([LINA]);
    await show();
    vi.advanceTimersByTime(2_000);
    await show("lina");
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });

  it("that can't be read leave initials, and are asked for again by the next screen", async () => {
    apiFetch.mockRejectedValueOnce(new Error("offline"));
    await show("lina");
    expect(host.textContent).toBe("L");
    await show();
    apiFetch.mockResolvedValue(answer(["lina", LINA]));
    await show("lina");
    expect(shown()).toEqual([LINA]);
  });

  it("follow a change at once, even over an answer that left before it", async () => {
    let late!: (value: unknown) => void;
    apiFetch.mockReturnValueOnce(new Promise((resolve) => (late = resolve)));
    await show("lina");

    apiFetch.mockResolvedValueOnce({ success: true, data: { image: LINA_NOW } }).mockResolvedValueOnce(answer(["lina", LINA_NOW]));
    await act(async () => void (await photos.sendPhoto({ userId: "lina" }, new File(["x"], "x.png"), false)));
    expect(shown()).toEqual([LINA_NOW]);
    await act(async () => late(answer(["lina", LINA])));
    expect(shown()).toEqual([LINA_NOW]);
  });
});

describe("changing a photo", () => {
  const file = new File(["x"], "x.png", { type: "image/png" });

  it("sends one's own to one's own address and shows it in the menu; another's leaves the menu alone", async () => {
    apiFetch.mockResolvedValue({ success: true, data: { id: "a/b", image: LINA } });
    expect(await photos.sendPhoto({ me: true }, file, true)).toBe(LINA);
    expect(apiFetch).toHaveBeenLastCalledWith("/api/profile/photo", { method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: file });
    expect(renewIdentity).toHaveBeenCalledTimes(1);

    await photos.sendPhoto({ userId: "a/b" }, file, false);
    expect(apiFetch.mock.lastCall![0]).toBe("/api/users/a%2Fb/photo");
    await photos.choosePhoto("u1", "products/shoe.webp", false);
    expect(apiFetch).toHaveBeenLastCalledWith("/api/users/u1/photo/library", { method: "PUT", headers: { "Content-Type": "application/json" }, body: '{"key":"products/shoe.webp"}' });
    await photos.removePhoto({ userId: "u1" }, false);
    expect(apiFetch).toHaveBeenLastCalledWith("/api/users/u1/photo", { method: "DELETE" });
    expect(renewIdentity).toHaveBeenCalledTimes(1);
  });

  it("is still done when the menu can't be refreshed, and says so when it was refused", async () => {
    apiFetch.mockResolvedValueOnce({ success: true, data: { image: null } });
    renewIdentity.mockRejectedValue(new Error("offline"));
    expect(await photos.removePhoto({ me: true }, true)).toBeNull();
    apiFetch.mockRejectedValueOnce(new Error("refused"));
    await expect(photos.removePhoto({ me: true }, true)).rejects.toThrow("refused");
    expect(renewIdentity).toHaveBeenCalledTimes(1);
  });
});
