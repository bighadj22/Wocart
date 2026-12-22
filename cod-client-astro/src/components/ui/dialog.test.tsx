// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { Dialog } from "./dialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  window.localStorage.setItem("locale", "en");
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

const widthOf = (className?: string) => {
  act(() => root.render(<Dialog open onClose={() => {}} title="Title" className={className}>body</Dialog>));
  return document.querySelector('[role="dialog"]')!.className.match(/(?:^|\s)(max-w-\S+)/g)?.map((name) => name.trim());
};

it("is the default width unless the dialog asks for its own, which then is the only one", () => {
  expect(widthOf()).toEqual(["max-w-lg"]);
  expect(widthOf("max-w-2xl")).toEqual(["max-w-2xl"]);
  expect(widthOf("max-w-sm text-sm")).toEqual(["max-w-sm"]);
});

it("closes the dialog on top with Escape, and leaves the one under it", () => {
  const closed: string[] = [];
  const show = (busy: boolean, asking: boolean) =>
    act(() =>
      root.render(
        <>
          <Dialog onClose={() => closed.push("panel")} title="Panel" preventClose={busy}>body</Dialog>
          {asking && <Dialog onClose={() => closed.push("question")} title="Question">sure?</Dialog>}
        </>,
      ),
    );
  const escape = () => act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true })));
  show(false, true);
  show(true, true);
  show(false, true);
  escape();
  expect(closed).toEqual(["question"]);
  show(false, false);
  escape();
  expect(closed).toEqual(["question", "panel"]);
});
