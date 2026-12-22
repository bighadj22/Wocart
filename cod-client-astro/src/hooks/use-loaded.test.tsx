// @vitest-environment happy-dom
import { act, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { clear, press, show, words } from "@/test-utils/screen";
import { useLoaded } from "./use-loaded";

afterEach(clear);

/** Answers held until the test gives them. */
function held() {
  const waiting: Array<{ resolve: (value: string) => void; reject: (cause: Error) => void }> = [];
  const load = vi.fn(() => new Promise<string>((resolve, reject) => void waiting.push({ resolve, reject })));
  return { load, answer: (index: number, value: string) => act(async () => waiting[index]!.resolve(value)), fail: (index: number) => act(async () => waiting[index]!.reject(new Error("offline"))) };
}

let change: (load: (() => Promise<string>) | null) => void;
function Screen({ first }: { first: (() => Promise<string>) | null }) {
  const [load, setLoad] = useState(() => first);
  change = (next) => setLoad(() => next);
  const { data, loading, failed, reload } = useLoaded(load);
  return (
    <button type="button" onClick={reload}>
      {`${data ?? "none"}|${loading ? "loading" : "still"}|${failed ? "failed" : "fine"}`}
    </button>
  );
}
const again = () => press(document.querySelector("button")!);

it("waits, answers, and keeps the answer while the next is asked for", async () => {
  const [a, b] = [held(), held()];
  await show(<Screen first={a.load} />);
  expect(words()).toBe("none|loading|fine");
  await a.answer(0, "one");
  expect(words()).toBe("one|still|fine");
  await act(async () => change(b.load));
  expect(words()).toBe("one|loading|fine");
  await b.answer(0, "two");
  expect(words()).toBe("two|still|fine");
});

it("drops an answer, or a failure, to what is no longer asked for", async () => {
  const [a, b, c] = [held(), held(), held()];
  await show(<Screen first={a.load} />);
  await act(async () => change(b.load));
  await act(async () => change(c.load));
  await a.answer(0, "late");
  await b.fail(0);
  expect(words()).toBe("none|loading|fine");
  await c.answer(0, "now");
  expect(words()).toBe("now|still|fine");
});

it("says it failed, and asks again when told to", async () => {
  const a = held();
  await show(<Screen first={a.load} />);
  await a.fail(0);
  expect(words()).toBe("none|still|failed");
  await again();
  expect(words()).toBe("none|loading|fine");
  await a.answer(1, "back");
  expect(words()).toBe("back|still|fine");
  expect(a.load).toHaveBeenCalledTimes(2);
});

it("asks nothing when there is nothing to read", async () => {
  await show(<Screen first={null} />);
  expect(words()).toBe("none|still|fine");
  await again();
  expect(words()).toBe("none|still|fine");
});
