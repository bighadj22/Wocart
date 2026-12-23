// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { exportPage, readEvery, saveFile, type ExportPage } from "./export";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("a page as the server answers it", () => {
  expect(exportPage({ data: ["a"], nextCursor: "n", total: 4 })).toEqual({ rows: ["a"], next: "n", total: 4 });
});

describe("reading every row", () => {
  const PAGES: Record<string, ExportPage<string>> = { "": { rows: ["a", "b"], next: "1", total: 5 }, "1": { rows: ["c", "d"], next: "2", total: null }, "2": { rows: ["e"], next: null, total: null } };

  it("goes from page to page, saying how far it is", async () => {
    const read = vi.fn(async (from: string | null) => PAGES[from ?? ""]!);
    const said: Array<[number, number]> = [];
    expect(await readEvery(read, (...far) => said.push(far), new AbortController().signal)).toEqual(["a", "b", "c", "d", "e"]);
    expect(read.mock.calls).toEqual([[null], ["1"], ["2"]]);
    expect(said).toEqual([[2, 5], [4, 5], [5, 5]]);
  });

  it("never says more is done than there is, when rows were added since they were counted", async () => {
    const said: Array<[number, number]> = [];
    await readEvery(async () => ({ rows: ["a", "b"], next: null, total: 1 }), (...far) => said.push(far), new AbortController().signal);
    expect(said).toEqual([[2, 2]]);
  });

  it("stops where it is told to, and says nothing more", async () => {
    const stop = new AbortController();
    const read = vi.fn(async (from: string | null) => (from === "1" && stop.abort(), PAGES[from ?? ""]!));
    const said = vi.fn();
    expect(await readEvery(read, said, stop.signal)).toBeNull();
    expect([read.mock.calls.length, said.mock.calls.length]).toEqual([2, 1]);
  });

  it("a page that fails fails the whole: half a file is worse than none", async () => {
    await expect(readEvery(async (from) => (from ? Promise.reject(new Error("offline")) : PAGES[""]!), () => {}, new AbortController().signal)).rejects.toThrow("offline");
  });
});

it("a file is saved under its name, its address kept while the browser may still read it", () => {
  vi.useFakeTimers();
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:one");
  const revoke = vi.spyOn(URL, "revokeObjectURL").mockReturnValue();
  const saved: Array<[string, string]> = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    saved.push([this.getAttribute("href")!, this.download]);
  });
  saveFile(new Blob(["x"]), "orders.xlsx");
  expect(saved).toEqual([["blob:one", "orders.xlsx"]]);
  vi.advanceTimersByTime(30_000);
  expect(revoke).not.toHaveBeenCalled();
  vi.advanceTimersByTime(60_000);
  expect(revoke).toHaveBeenCalledWith("blob:one");
});
