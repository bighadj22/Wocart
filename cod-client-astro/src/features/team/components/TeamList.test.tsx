// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TeamMember } from "@/features/team/types";

const api = vi.hoisted(() => ({ listAllTeamMembers: vi.fn(), rotateTeamMemberApiKey: vi.fn(), setTeamMemberStatus: vi.fn() }));
vi.mock("@/features/team/api", () => api);
vi.mock("@/lib/notify", () => ({ notify: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/features/auth/components/RequireAuth", () => ({
  useIdentity: () => ({ role: "admin", scopes: ["*"], user: { id: "boss", email: "boss@shop.dz" } }),
  canScope: () => true,
}));

import { ConfirmDialogProvider } from "@/components/ui";
import { TeamList } from "./TeamList";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const member = (id: string, name: string, createdAt: string, scopes: string[], image: string | null = null) =>
  ({ id, name, email: `${id}@shop.dz`, role: "staff", status: "active", image, scopes, createdAt, updatedAt: createdAt }) as TeamMember;

let host: HTMLDivElement;
let root: Root;

beforeEach(async () => {
  window.localStorage.setItem("locale", "en");
  api.listAllTeamMembers.mockResolvedValue([
    member("omar", "Omar", "2026-03-01T00:00:00.000Z", ["a"]),
    member("amel", "Amel", "2026-01-01T00:00:00.000Z", ["a", "b"], "https://media.shop.dz/team/amel.webp"),
    member("sara", "Sara", "2026-02-01T00:00:00.000Z", ["a", "b", "c"]),
  ]);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () =>
    root.render(
      <ConfirmDialogProvider>
        <TeamList />
      </ConfirmDialogProvider>,
    ),
  );
  await act(async () => {});
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

const rows = () => Array.from(host.querySelectorAll("tbody tr")).map((row) => row.querySelector("a")!.textContent!.trim());
const cards = () => Array.from(host.querySelectorAll("article")).map((card) => card.querySelector("a")!.textContent!.trim());
const header = (label: string) => act(async () => Array.from(host.querySelectorAll<HTMLButtonElement>("th button")).find((button) => button.textContent!.includes(label))!.click());

describe("the team list", () => {
  it("shows a member's photo in the table and on a phone's card", () => {
    expect(Array.from(host.querySelectorAll("img")).map((img) => img.getAttribute("src"))).toEqual(Array(2).fill("https://media.shop.dz/team/amel.webp"));
  });

  it("is sorted by a column's header, the newest and the most permissions first, then the other way", async () => {
    expect(rows()).toEqual(["Amel", "Omar", "Sara"]);
    await header("Joined");
    expect(rows()).toEqual(["Omar", "Sara", "Amel"]);
    await header("Joined");
    expect(rows()).toEqual(["Amel", "Sara", "Omar"]);
    await header("Permissions");
    expect(rows()).toEqual(["Sara", "Amel", "Omar"]);
  });

  it("is sorted on a phone, which has no headers, by one choice", async () => {
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Sort by"]')!.click());
    const choice = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find((option) => option.textContent!.trim() === "Newest first")!;
    await act(async () => choice.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true })));
    expect(cards()).toEqual(["Omar", "Sara", "Amel"]);
  });
});
