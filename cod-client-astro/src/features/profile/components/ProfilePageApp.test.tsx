// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ updateUser: vi.fn(), changePassword: vi.fn() }));
vi.mock("@/lib/auth/client", () => ({ authClient: auth }));
const renewIdentity = vi.hoisted(() => vi.fn());
vi.mock("@/lib/session", () => ({ renewIdentity }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/notify", () => ({ notify: toast }));
vi.mock("@/features/auth/components/RequireAuth", () => ({
  RequireAuth: ({ children }: { children: React.ReactNode }) => children,
  useIdentity: () => ({ role: "staff", scopes: [], user: { id: "u1", name: "Amina", email: "amina@shop.dz", language: "ar", image: null } }),
}));
vi.mock("@/features/team/components/MemberPhoto", () => ({ MemberPhoto: ({ onChange, image }: { onChange: (url: string) => void; image: string | null }) => <button type="button" onClick={() => onChange("new.webp")}>photo:{String(image)}</button> }));
vi.mock("@/features/push/NotificationsCard", () => ({ NotificationsCard: () => <h2>Notifications</h2> }));

import ProfilePageApp from "./ProfilePageApp";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  window.localStorage.setItem("locale", "en");
  for (const fn of [...Object.values(auth), ...Object.values(toast), renewIdentity]) fn.mockReset();
  auth.updateUser.mockResolvedValue({ error: null });
  auth.changePassword.mockResolvedValue({ error: null });
  renewIdentity.mockResolvedValue(null);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

async function open(address = "/profile") {
  window.history.replaceState({ index: 4 }, "", address);
  await act(async () => root.render(<ProfilePageApp />));
}
const menu = () => host.querySelector("nav")!;
const headings = () => Array.from(host.querySelectorAll("h2")).map((heading) => heading.textContent);
const go = (label: string) => act(async () => Array.from(menu().querySelectorAll("button")).find((button) => button.textContent === label)!.click());
const press = (label: string) => act(async () => Array.from(host.querySelectorAll("button")).find((button) => button.textContent === label)!.click());
const type = (id: string, text: string) =>
  act(async () => {
    const field = host.querySelector<HTMLInputElement>(`#${id}`)!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
const submit = () => act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));

describe("the profile, a section at a time", () => {
  it("opens on the account, and keeps the open section in the address", async () => {
    await open();
    expect(Array.from(menu().querySelectorAll("button")).map((button) => button.textContent)).toEqual(["Account", "Notifications", "Password", "Appearance"]);
    for (const [label, address] of [["Notifications", "?section=notifications"], ["Password", "?section=password"], ["Appearance", "?section=appearance"], ["Account", ""]]) {
      await go(label!);
      expect(headings()).toEqual([label]);
      expect(menu().querySelector('[aria-current="page"]')!.textContent).toBe(label);
      expect(window.location.search).toBe(address);
    }
    expect(window.history.state).toEqual({ index: 4 });
  });

  it("opens the section a link names, an older link's too, which another choice then replaces", async () => {
    await open("/profile#notifications");
    expect(headings()).toEqual(["Notifications"]);
    await go("Account");
    expect(window.location.pathname + window.location.search + window.location.hash).toBe("/profile");
  });

  it("keeps a name being typed and a new photo while looking at another section, and saves the name", async () => {
    await open();
    await type("profile-name", "Amina B ");
    await press("photo:null");
    await go("Appearance");
    await go("Account");
    expect(host.querySelector<HTMLInputElement>("#profile-name")!.value).toBe("Amina B ");
    expect(host.textContent).toContain("photo:new.webp");
    await submit();
    expect(auth.updateUser).toHaveBeenCalledWith({ name: "Amina B", language: "ar" });
    expect(renewIdentity).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith("Profile saved");
  });

  it("says so when the account can't be saved", async () => {
    auth.updateUser.mockResolvedValue({ error: { status: 500 } });
    await open();
    await submit();
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.success).not.toHaveBeenCalled();
    expect(renewIdentity).not.toHaveBeenCalled();
  });
});

describe("changing one's password", () => {
  const refused = () => host.querySelector('[role="alert"]')?.textContent ?? null;
  const fill = async (current: string, next: string, again: string) => {
    await type("profile-current_password", current);
    await type("profile-new_password", next);
    await type("profile-confirm_password", again);
    await submit();
  };

  it("asks for the current one, eight characters, and the same twice", async () => {
    await open("/profile?section=password");
    await fill("", "longenough", "longenough");
    expect(refused()).toBe("This field is required");
    await fill("old", "short", "short");
    expect(refused()).toContain("8 characters");
    await fill("old", "longenough", "different1");
    expect(refused()).toBe("Passwords do not match");
    expect(auth.changePassword).not.toHaveBeenCalled();
  });

  it("changes it, ends the other sessions and forgets what was typed", async () => {
    await open("/profile?section=password");
    await fill("old", "longenough", "longenough");
    expect(auth.changePassword).toHaveBeenCalledWith({ currentPassword: "old", newPassword: "longenough", revokeOtherSessions: true });
    expect(toast.success).toHaveBeenCalledWith("Password changed successfully");
    expect(Array.from(host.querySelectorAll<HTMLInputElement>('input[type="password"]')).map((input) => input.value)).toEqual(["", "", ""]);
    expect(refused()).toBeNull();
  });

  it("tells a wrong current password from any other failure", async () => {
    await open("/profile?section=password");
    auth.changePassword.mockResolvedValueOnce({ error: { code: "INVALID_PASSWORD" } });
    await fill("bad", "longenough", "longenough");
    expect(refused()).toBe("Your current password is incorrect");
    auth.changePassword.mockRejectedValueOnce(new Error("offline"));
    await submit();
    expect(refused()).toBe("Your password could not be changed. Please try again.");
  });
});
