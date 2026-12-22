// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { until } from "@/test-utils/until";
import { RecordPicker } from "./record-picker";

interface Shoe {
  id: string;
  name: string;
  price: number;
}
const SHOES: Shoe[] = [
  { id: "s1", name: "Boot", price: 10 },
  { id: "s2", name: "Clog", price: 20 },
];
const onChange = vi.fn();
let root: Root;
let host: HTMLDivElement;
const show = (value: Shoe | null) =>
  act(async () => root.render(<RecordPicker value={value} onChange={onChange} search={async () => SHOES} option={({ id, name }) => ({ id, label: name })} placeholder="Find" emptyLabel="None" aria-label="Shoe" />));

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  onChange.mockReset();
});

it("hands over the whole record chosen, and null when it is cleared", async () => {
  await show(null);
  await act(async () => host.querySelector("input")!.focus());
  const second = await until(() => host.querySelectorAll<HTMLElement>('[role="option"] button')[1]);
  await act(async () => second.click());
  expect(onChange).toHaveBeenLastCalledWith(SHOES[1]);
  await show(SHOES[0]!);
  expect(host.textContent).toContain("Boot");
  await act(async () => host.querySelector("button")!.click());
  expect(onChange).toHaveBeenLastCalledWith(null);
});
