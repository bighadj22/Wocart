// @vitest-environment happy-dom
/** The list an editor offers where a theme takes an extension's block. */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", () => ({ apiFetch }));
import { useStorefrontBlocks } from "./blocks";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function read() {
  const seen: unknown[] = [];
  const root = createRoot(document.createElement("div"));
  const Probe = () => (seen.push(useStorefrontBlocks()), null);
  await act(async () => root.render(<Probe />));
  act(() => root.unmount());
  return seen;
}

it("is null until the store answers, then the blocks it answered", async () => {
  const blocks = [{ block: "sizes/table", extension: "Sizes", label: { ar: "أ", en: "T", fr: "T" }, about: null, needsProduct: true }];
  apiFetch.mockResolvedValueOnce({ data: blocks });
  expect(await read()).toEqual([null, blocks]);
  expect(apiFetch).toHaveBeenCalledExactlyOnceWith("/api/extensions/blocks");
});

it("stays null when the store cannot say, so nothing is called missing", async () => {
  apiFetch.mockRejectedValueOnce(new Error("offline"));
  expect(await read()).toEqual([null]);
});
