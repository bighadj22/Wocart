// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useCursorPage, type CursorPage } from "./use-cursor-page";

type Answer = CursorPage<string, number>;
type Fetch = (from: number | null) => Promise<Answer>;
let list: ReturnType<typeof useCursorPage<string, number>>;
let root: Root;

function List({ fetchPage }: { fetchPage: Fetch | null }) {
  list = useCursorPage(fetchPage);
  return null;
}
const show = (fetchPage: Fetch | null) => act(async () => root.render(<List fetchPage={fetchPage} />));
const pages = (name: string): Fetch => async (from) => ({ rows: [`${name}-${from ?? 0}`], next: from === null ? 1 : null });

/** A list whose answers arrive when the test says. */
function held() {
  const answers: Array<{ from: number | null; give: (answer: Answer) => Promise<void>; fail: () => Promise<void> }> = [];
  const fetchPage: Fetch = (from) =>
    new Promise((resolve, reject) => answers.push({ from, give: (answer) => act(async () => resolve(answer)), fail: () => act(async () => reject(new Error("offline"))) }));
  return { fetchPage, answers };
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  root = createRoot(document.createElement("div"));
});
afterEach(() => act(() => root.unmount()));

it("a new question keeps the rows shown until its answer, and offers no older ones of the question before", async () => {
  await show(pages("all"));
  expect([list.rows, list.more === null]).toEqual([["all-0"], false]);
  const orders = held();
  await show(orders.fetchPage);
  expect([list.rows, list.more, list.loading]).toEqual([["all-0"], null, true]);
  await orders.answers[0]!.give({ rows: ["orders-0"], next: 1 });
  expect([list.rows, list.loading]).toEqual([["orders-0"], false]);
  expect(list.last).toEqual({ rows: ["orders-0"], next: 1 });
  await act(async () => list.more!());
  expect(orders.answers.map(({ from }) => from)).toEqual([null, 1]);
});

it("a question that failed is asked again from its first page, never continued from the one before", async () => {
  await show(pages("all"));
  const orders = held();
  await show(orders.fetchPage);
  await orders.answers[0]!.fail();
  expect([list.error, list.more, list.loading]).toEqual([new Error("offline"), null, false]);
  await act(async () => list.retry());
  expect([list.error, orders.answers[1]!.from]).toEqual([null, null]);
  await orders.answers[1]!.give({ rows: ["orders-0"], next: null });
  expect(list.rows).toEqual(["orders-0"]);
});

it("drops an answer, or a failure, to a question no longer asked", async () => {
  const [slow, broken] = [held(), held()];
  await show(slow.fetchPage);
  await show(broken.fetchPage);
  await show(pages("new"));
  await slow.answers[0]!.give({ rows: ["slow"], next: 9 });
  await broken.answers[0]!.fail();
  expect([list.rows, list.error, list.loading]).toEqual([["new-0"], null, false]);
});

it("an answer to a question no longer asked does not end the wait for the one asked now", async () => {
  const [slow, asked] = [held(), held()];
  await show(slow.fetchPage);
  await show(asked.fetchPage);
  await slow.answers[0]!.give({ rows: ["slow"], next: null });
  expect([list.rows, list.loading]).toEqual([null, true]);
  await asked.answers[0]!.give({ rows: ["asked"], next: null });
  expect([list.rows, list.loading]).toEqual([["asked"], false]);
});

it("asks nothing when there is nothing to ask", async () => {
  await show(null);
  expect([list.rows, list.loading, list.more]).toEqual([null, false, null]);
});
