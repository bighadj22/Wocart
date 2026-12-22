// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FormPage } from "./form-page";
import { Field } from "./field";

const seen: string[] = [];
let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  window.localStorage.setItem("locale", "en");
  seen.length = 0;
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(function (this: HTMLElement) {
    seen.push(this.textContent ?? "");
  });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

/** A form whose save says `answer`, after `wait` when it asks the server. */
function Form({ answer, wait }: { answer: string; wait?: Promise<void> }) {
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [, redraw] = useState(0);
  async function save() {
    if (!wait) return setError(answer);
    setSaving(true);
    await wait;
    setError(answer);
    setSaving(false);
  }
  return (
    <FormPage title="Form" backHref="/" onSave={() => void save()} saving={saving}>
      <Field label="One">
        <input onInput={() => redraw((n) => n + 1)} />
      </Field>
      <Field label="Two" error={error}>
        <input />
      </Field>
      <button type="button" id="later" onClick={() => setError("Later")}>
        later
      </button>
    </FormPage>
  );
}
const save = () => [...host.querySelectorAll("button")].find((one) => one.textContent === "Save")!;
const click = (element: Element) => act(async () => (element as HTMLElement).click());

it("a refused save brings its first error into sight", async () => {
  await act(async () => root.render(<Form answer="Missing" />));
  await click(save());
  expect(seen).toEqual(["Missing"]);
});

it("waits for the server's answer before looking for the error", async () => {
  let done = () => {};
  const wait = new Promise<void>((resolve) => (done = resolve));
  await act(async () => root.render(<Form answer="Refused" wait={wait} />));
  await click(save());
  expect(seen).toEqual([]);
  await act(async () => done());
  expect(seen).toEqual(["Refused"]);
});

it("moves nothing for an error that comes without a save, or while typing after one", async () => {
  await act(async () => root.render(<Form answer="Missing" />));
  await click(host.querySelector("#later")!);
  expect(seen).toEqual([]);
  await click(save());
  await act(async () => void host.querySelector("input")!.dispatchEvent(new Event("input", { bubbles: true })));
  expect(seen).toEqual(["Missing"]);
});
