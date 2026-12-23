// @vitest-environment happy-dom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn(), ApiError: class ApiError extends Error { constructor(message: string, public status: number, public code?: string) { super(message); } } }));
const photos = vi.hoisted(() => ({ sendPhoto: vi.fn(), choosePhoto: vi.fn(), removePhoto: vi.fn() }));
vi.mock("@/features/team/photos", () => photos);
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/notify", () => ({ notify: toast }));
const me = vi.hoisted(() => ({ role: "admin" }));
vi.mock("@/features/auth/components/RequireAuth", () => ({
  useIdentity: () => ({ role: me.role, scopes: ["products:read"], user: { id: "me", email: "me@shop.dz" } }),
  canScope: () => true,
}));
vi.mock("@/features/media/components/MediaPickerDialog", () => ({
  MediaPickerDialog: ({ onPick }: { onPick: (images: Array<{ key: string }>) => void }) => (
    <button type="button" onClick={() => onPick([{ key: "products/shoe.webp" }])}>
      pick
    </button>
  ),
}));

import { MemberPhoto } from "./MemberPhoto";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const URL_NOW = "https://media.shop.dz/team/a.webp";
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  window.localStorage.setItem("locale", "en");
  me.role = "admin";
  for (const fn of [...Object.values(photos), ...Object.values(toast)]) fn.mockReset();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

function Field({ userId, start }: { userId: string; start: string | null }) {
  const [image, setImage] = useState(start);
  return <MemberPhoto userId={userId} name="Lina" image={image} onChange={setImage} />;
}
const open = (userId: string, start: string | null = null) => act(async () => root.render(<Field userId={userId} start={start} />));
const labels = () => Array.from(host.querySelectorAll("button")).map((button) => button.textContent!.trim());
const click = (label: string) => act(async () => Array.from(document.querySelectorAll("button")).find((button) => button.textContent!.trim() === label)!.click());
const choices = () => Array.from(document.querySelectorAll('[role="menu"] button')).map((button) => button.textContent!.trim());
const pick = (file: File) =>
  act(async () => {
    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", { value: [file], configurable: true });
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
const png = new File(["x"], "x.png", { type: "image/png" });

describe("a member's photo", () => {
  it("of one's own is added and removed by a staff member, without the Media Library", async () => {
    me.role = "staff";
    await open("me");
    expect(labels()).toEqual(["Add a photo"]);
    photos.sendPhoto.mockResolvedValue(URL_NOW);
    await pick(png);
    expect(photos.sendPhoto).toHaveBeenCalledWith({ me: true }, png, true);
    expect(host.querySelector("img")!.getAttribute("src")).toBe(URL_NOW);
    expect(toast.success).toHaveBeenLastCalledWith("Photo saved");
    await click("Change photo");
    expect(choices()).toEqual(["Upload a photo", "Remove photo"]);

    photos.removePhoto.mockResolvedValue(null);
    await click("Remove photo");
    expect(photos.removePhoto).toHaveBeenCalledWith({ me: true }, true);
    expect(toast.success).toHaveBeenLastCalledWith("Photo removed");
    expect(host.querySelector("img")).toBeNull();
    expect(labels()).toEqual(["Add a photo"]);
  });

  it("of anyone is chosen from the Media Library by an admin", async () => {
    await open("u-lina");
    await click("Add a photo");
    expect(choices()).toEqual(["Upload a photo", "Choose from library"]);
    await click("Choose from library");
    photos.choosePhoto.mockResolvedValue(URL_NOW);
    await click("pick");
    expect(photos.choosePhoto).toHaveBeenCalledWith("u-lina", "products/shoe.webp", false);
    expect(host.querySelector("img")!.getAttribute("src")).toBe(URL_NOW);
  });

  it("keeps what is shown and says why when a file is refused, here or by the store", async () => {
    await open("me", URL_NOW);
    await pick(new File(["x"], "x.pdf", { type: "application/pdf" }));
    expect(photos.sendPhoto).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledTimes(1);

    photos.sendPhoto.mockRejectedValueOnce(new ApiError("no", 503, "MEDIA_NOT_CONFIGURED")).mockRejectedValueOnce(new Error("?"));
    await pick(png);
    await pick(png);
    const said = toast.error.mock.calls.map(([message]) => message);
    expect(new Set(said).size).toBe(3);
    expect(said[2]).toBe("The photo could not be saved. Please try again.");
    expect(said.some((message) => message.includes("feedback."))).toBe(false);
    expect(host.querySelector("img")!.getAttribute("src")).toBe(URL_NOW);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("takes one change at a time", async () => {
    let done!: (value: string) => void;
    photos.sendPhoto.mockReturnValue(new Promise((resolve) => (done = resolve)));
    await open("me");
    await pick(png);
    expect(labels()).toEqual(["Uploading…"]);
    await click("Uploading…");
    expect(Array.from(document.querySelectorAll<HTMLButtonElement>('[role="menu"] button')).every((button) => button.disabled)).toBe(true);
    await pick(png);
    expect(photos.sendPhoto).toHaveBeenCalledTimes(1);
    await act(async () => done(URL_NOW));
    expect(labels()).toEqual(["Change photo"]);
  });
});
