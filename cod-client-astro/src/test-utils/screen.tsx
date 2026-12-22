import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ConfirmDialogProvider } from "@/components/ui";
import { until } from "./until";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A pressed link leaves the test's page where it is. */
const stay = (event: Event) => event.preventDefault();
let root: Root | null = null;

/** Shows a screen in English, as a page would, at this address. */
export async function show(screen: ReactNode, address = "/"): Promise<void> {
  window.localStorage.setItem("locale", "en");
  window.history.replaceState(null, "", address);
  window.addEventListener("click", stay);
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root!.render(<ConfirmDialogProvider>{screen}</ConfirmDialogProvider>));
}

/** Takes the screen away; call it after each test. */
export function clear(): void {
  act(() => root?.unmount());
  root = null;
  window.removeEventListener("click", stay);
  document.body.innerHTML = "";
}

export const words = () => document.body.textContent ?? "";

/** The button with these words, or this name, once it is there. */
export const button = (name: string, within: ParentNode = document) =>
  until(() => [...within.querySelectorAll<HTMLButtonElement>("button")].find((one) => one.textContent?.trim() === name || one.getAttribute("aria-label") === name));

export async function press(target: Element | Promise<Element>): Promise<void> {
  const element = await target;
  await act(async () => void element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
}

/** Opens the choice with this name and takes the option with these words. */
export async function pick(label: string, option: string): Promise<void> {
  await press(until(() => document.querySelector(`button[aria-label="${label}"], button[role="combobox"][aria-label="${label}"]`)));
  const choice = await until(() => [...document.querySelectorAll('[role="option"]')].find((one) => one.textContent?.trim() === option));
  await act(async () => void choice.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true })));
}
