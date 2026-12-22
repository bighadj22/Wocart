// @vitest-environment happy-dom
import { act, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { button, clear, press, show, words } from "@/test-utils/screen";
import { typeIn, until } from "@/test-utils/until";
import { useOffsetPage, type OffsetPageAnswer } from "./use-offset-page";
import { useSettled } from "./use-settled";

afterEach(() => {
  clear();
  vi.useRealTimers();
});

type Fetch = (page: { limit: number; offset: number }) => Promise<OffsetPageAnswer<string>>;
let list: { swap(next: Fetch): void };

function List({ first, onError }: { first: Fetch; onError?: () => void }) {
  const [fetchPage, setFetch] = useStateOf(first);
  list = { swap: (next) => setFetch(next) };
  const { rows, total, failed, page, setPage, pageCount, reload } = useOffsetPage(fetchPage, 2, onError);
  return (
    <p>
      [{rows === null ? "loading" : rows.join(",")}] total {total} page {page}/{pageCount} {failed ? "failed" : "fine"}
      <button onClick={() => setPage(page + 1)}>next</button>
      <button onClick={() => void reload()}>again</button>
    </p>
  );
}

function useStateOf(first: Fetch) {
  const [held, hold] = useState(() => ({ fetchPage: first }));
  return [held.fetchPage, (fetchPage: Fetch) => hold({ fetchPage })] as const;
}

const pageOf = (all: string[]): Fetch => vi.fn(async ({ limit, offset }) => ({ data: all.slice(offset, offset + limit), total: all.length }));

describe("useOffsetPage", () => {
  it("pages, and starts again at the first page when what it lists changes", async () => {
    await show(<List first={pageOf(["a", "b", "c"])} />);
    await until(() => words().includes("[a,b] total 3 page 1/2 fine"));
    await press(button("next"));
    await until(() => words().includes("[c] total 3 page 2/2"));
    const other = pageOf(["x", "y", "z"]);
    await act(async () => list.swap(other));
    await until(() => words().includes("[x,y] total 3 page 1/2"));
    expect(other).toHaveBeenCalledTimes(1);
    expect(other).toHaveBeenCalledWith({ limit: 2, offset: 0 });
  });

  it("steps back from a page a removal left empty", async () => {
    const all = ["a", "b", "c"];
    await show(<List first={pageOf(all)} />);
    await press(button("next"));
    await until(() => words().includes("[c]"));
    all.pop();
    await press(button("again"));
    await until(() => words().includes("[a,b] total 2 page 1/1"));
  });

  it("says when an answer never came, keeps what it showed, and forgets the failure at the next answer", async () => {
    const fetchPage = vi.fn(pageOf(["a"]));
    const onError = vi.fn();
    await show(<List first={fetchPage} onError={onError} />);
    await until(() => words().includes("[a]"));
    fetchPage.mockRejectedValueOnce(new Error("offline"));
    await press(button("again"));
    await until(() => words().includes("[a] total 1 page 1/1 failed"));
    expect(onError).toHaveBeenCalledTimes(1);
    await press(button("again"));
    await until(() => words().includes("fine"));
  });

  it("drops an answer, and a failure, for a list no longer shown", async () => {
    let late!: (answer: OffsetPageAnswer<string>) => void;
    let lost!: (cause: Error) => void;
    await show(<List first={() => new Promise((resolve) => (late = resolve))} />);
    await act(async () => list.swap(() => new Promise((_, reject) => (lost = reject))));
    await act(async () => list.swap(pageOf(["new"])));
    await until(() => words().includes("[new]"));
    await act(async () => {
      late({ data: ["old"], total: 9 });
      lost(new Error("gone"));
    });
    expect(words()).toContain("[new] total 1 page 1/1 fine");
  });
});

function Search() {
  const [typed, setTyped] = useState("");
  return (
    <p>
      <input value={typed} onChange={(event) => setTyped(event.target.value)} />({useSettled(typed)})
    </p>
  );
}

describe("useSettled", () => {
  it("waits for the typing to pause, then says the last thing typed", async () => {
    await show(<Search />);
    vi.useFakeTimers();
    const wait = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));
    const field = document.querySelector("input")!;
    await typeIn(field, "ka");
    await wait(200);
    await typeIn(field, "kar");
    await wait(200);
    expect(words()).toContain("()");
    await wait(60);
    expect(words()).toContain("(kar)");
  });
});
