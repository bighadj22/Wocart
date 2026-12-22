// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { usePagedSearch, type FoundPage } from "./use-paged-search";

type Read = (query: string, from: number | null) => Promise<FoundPage<string, number>>;
let read: ReturnType<typeof vi.fn<Read>>;
let list: ReturnType<typeof usePagedSearch<string, number>>;
let root: Root;

function List({ enabled }: { enabled: boolean }) {
  list = usePagedSearch(read, enabled);
  return null;
}
const show = (enabled = true) => act(async () => root.render(<List enabled={enabled} />));
const wait = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const type = (query: string) => act(async () => list.setQuery(query));

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  read = vi.fn<Read>(async (query, from) => ({ rows: [`${query || "all"}-${from ?? 0}`], next: from === null ? 1 : null }));
  root = createRoot(document.createElement("div"));
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});

it("reads the first page at once, then adds the next until there is none", async () => {
  let arrive = (_: FoundPage<string, number>) => {};
  read.mockImplementationOnce(() => new Promise((resolve) => (arrive = resolve)));
  await show();
  expect([list.rows, list.more, list.loading]).toEqual([null, null, true]);
  await act(async () => arrive({ rows: ["all-0"], next: 1 }));
  expect([list.rows, list.loading]).toEqual([["all-0"], false]);
  await act(async () => list.more!());
  expect(list.rows).toEqual(["all-0", "all-1"]);
  expect(list.more).toBeNull();
});

it("searches once typing pauses, trimmed, from the first page", async () => {
  await show();
  await wait();
  await act(async () => list.more!());
  await type("a");
  await wait(200);
  await type("ab ");
  await wait(200);
  expect(read).toHaveBeenCalledTimes(2);
  expect([list.query, list.answered]).toEqual(["ab ", ""]);
  await wait(60);
  expect(list.answered).toBe("ab");
  expect(read).toHaveBeenLastCalledWith("ab", null);
  expect(list.rows).toEqual(["ab-0"]);
});

it("drops an answer that comes after a newer question", async () => {
  await show();
  await wait();
  let late = (_: FoundPage<string, number>) => {};
  read.mockImplementationOnce(() => new Promise((resolve) => (late = resolve)));
  await type("slow");
  await wait(250);
  await type("fast");
  await wait(250);
  await act(async () => late({ rows: ["slow"], next: null }));
  expect(list.rows).toEqual(["fast-0"]);
  expect(list.loading).toBe(false);
});

it("says what the rows shown answer until the next answer is here", async () => {
  await show();
  await wait();
  await type("slow");
  let arrive = (_: FoundPage<string, number>) => {};
  read.mockImplementationOnce(() => new Promise((resolve) => (arrive = resolve)));
  await wait(250);
  expect([list.rows, list.answered]).toEqual([["all-0"], ""]);
  await act(async () => arrive({ rows: ["slow-0"], next: null }));
  expect([list.rows, list.answered]).toEqual([["slow-0"], "slow"]);
});

it("keeps what it had when a page fails, and can try again", async () => {
  await show();
  await wait();
  read.mockRejectedValueOnce(new Error("offline"));
  await act(async () => list.more!());
  expect(list.rows).toEqual(["all-0"]);
  expect(list.error).toEqual(new Error("offline"));
  await act(async () => list.retry());
  expect([list.rows, list.error]).toEqual([["all-0", "all-1"], null]);
});

it("asks nothing until it may", async () => {
  await show(false);
  await wait(500);
  expect(read).not.toHaveBeenCalled();
  await show(true);
  await wait();
  expect(list.rows).toEqual(["all-0"]);
});
