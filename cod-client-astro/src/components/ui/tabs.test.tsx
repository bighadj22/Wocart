// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Tabs } from "./list";

const ITEMS = [
  { key: "a", label: "A" },
  { key: "b", label: "B" },
  { key: "c", label: "C" },
];

let root: Root;
let host: HTMLDivElement;
let contentWidth = 600;
let resized: () => void = () => {};
const watched: string[] = [];
const disconnected = vi.fn();

const box = (left: number, width: number) => ({ left, width, right: left + width, top: 0, bottom: 0, height: 0, x: left, y: 0, toJSON: () => null }) as DOMRect;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  contentWidth = 600;
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(() => contentWidth);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(300);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return this.getAttribute("role") === "tablist" ? box(20, 300) : box(20 + 200 * ["A", "B", "C"].indexOf(this.textContent ?? ""), 200);
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(notify: () => void) {
        resized = notify;
      }
      observe(element: Element) {
        watched.push(element.getAttribute("role") ?? "");
      }
      disconnect = disconnected;
    },
  );
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const show = (value: string) => act(() => root.render(<Tabs items={ITEMS} value={value} onChange={() => {}} label="Views" />));
const scrolled = () => host.querySelector('[role="tablist"]')!.scrollLeft;

it("brings the chosen tab to the middle when the tabs are wider than the screen", () => {
  show("c");
  expect(scrolled()).toBe(350);
});

it("follows the choice when it changes", () => {
  show("a");
  const before = scrolled();
  show("b");
  expect(scrolled() - before).toBe(150);
});

it("leaves tabs that all fit where they are", () => {
  contentWidth = 300;
  show("c");
  expect(scrolled()).toBe(0);
});

it("watches the strip and every tab, whose counts arrive later", () => {
  watched.length = 0;
  show("a");
  expect(watched).toEqual(["tablist", "tab", "tab", "tab"]);
});

it("centers once the page it was hidden in is revealed", () => {
  contentWidth = 0;
  show("c");
  expect(scrolled()).toBe(0);
  contentWidth = 600;
  act(() => resized());
  expect(scrolled()).toBe(350);
});

it("stops watching when it leaves the page", () => {
  show("a");
  disconnected.mockClear();
  act(() => root.render(<p />));
  expect(disconnected).toHaveBeenCalledTimes(1);
});
