// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { SearchPicker, type PickerOption } from "./search-picker";

const search = vi.fn(async (query: string): Promise<PickerOption[]> => [{ id: "a", label: `Amel ${query}`.trim() }]);

function Picker() {
  const [value, setValue] = useState<PickerOption | null>(null);
  return (
    <>
      <SearchPicker value={value} onChange={setValue} search={search} placeholder="Find" emptyLabel="None" />
      <button type="button" id="reset" onClick={() => setValue(null)}>
        reset
      </button>
    </>
  );
}

let root: Root;
let host: HTMLDivElement;
const settle = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const field = () => host.querySelector("input")!;
const options = () => [...host.querySelectorAll<HTMLElement>('[role="option"] button')];
const open = async () => {
  await act(async () => field().focus());
  await settle(1);
};

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  window.localStorage.setItem("locale", "en");
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(<Picker />));
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.clearAllMocks();
});

it("lists matches on focus, and closes when the focus leaves it", async () => {
  await open();
  expect(options()).toHaveLength(1);
  await act(async () => host.querySelector<HTMLElement>("#reset")!.focus());
  expect(options()).toHaveLength(0);
});

it("stays open while the focus moves to one of its matches", async () => {
  await open();
  await act(async () => options()[0]!.focus());
  expect(options()).toHaveLength(1);
});

it("pressing a match keeps the focus in the box, so the list is still there for the click", async () => {
  await open();
  const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
  await act(async () => void options()[0]!.dispatchEvent(press));
  expect(press.defaultPrevented).toBe(true);
});

it("starts from an empty search once its choice was used", async () => {
  await open();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(), "am");
    field().dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settle(300);
  expect(search).toHaveBeenLastCalledWith("am");
  await act(async () => options()[0]!.click());
  expect(host.textContent).toContain("Amel am");
  await act(async () => host.querySelector<HTMLElement>("#reset")!.click());
  expect(field().value).toBe("");
  expect(options()).toHaveLength(0);
});

it("says the search failed instead of that nothing matches, and recovers with the next one", async () => {
  search.mockRejectedValueOnce(new Error("offline"));
  await open();
  expect(host.textContent).toContain("An error occurred");
  expect(host.textContent).not.toContain("None");
  search.mockResolvedValueOnce([]);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(), "zz");
    field().dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settle(300);
  expect(host.textContent).toContain("None");
});
