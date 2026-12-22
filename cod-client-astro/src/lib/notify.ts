import { createElement, type ReactElement } from "react";
import { toast } from "react-hot-toast";

const FLASH_KEY = "codflow:toast";

/** How long a message with a button stays: long enough to read it and press. */
export const ACTION_TOAST_MS = 8000;

export interface ToastAction {
  label: string;
  run: () => void;
}

type FlashToast = {
  message: string;
  type: "success" | "error";
};

function show({ message, type }: FlashToast): void {
  toast[type](message);
}

function flash(message: string, type: FlashToast["type"]): void {
  if (typeof window === "undefined") return;

  try {
    window.sessionStorage.setItem(FLASH_KEY, JSON.stringify({ message, type } satisfies FlashToast));
  } catch {
    show({ message, type });
  }
}

export const notify = {
  success(message: string): void {
    toast.success(message);
  },
  error(message: string): void {
    toast.error(message);
  },
  /** A message with one button, such as Undo after a removal. Pressing it takes the message down and runs it. Returns a way to take it down otherwise. */
  action(message: string, action: ToastAction): () => void {
    const id = toast(
      (shown) =>
        createElement(
          "span",
          { className: "flex items-center gap-3" },
          createElement("span", { className: "min-w-0" }, message),
          createElement(
            "button",
            {
              type: "button",
              onClick: () => {
                toast.dismiss(shown.id);
                action.run();
              },
              className:
                "shrink-0 rounded px-1 font-semibold underline underline-offset-2 outline-none hover:no-underline focus-visible:ring-2 focus-visible:ring-ring",
            },
            action.label,
          ),
        ),
      { duration: ACTION_TOAST_MS },
    );
    return () => toast.dismiss(id);
  },
  flashSuccess(message: string): void {
    flash(message, "success");
  },
  flashError(message: string): void {
    flash(message, "error");
  },
};

export interface Card {
  leaving: boolean;
  close: () => void;
}

/** Shows a card of its own look at the top corner of any page, for as long as nothing hovers it. Returns how to take it down. */
export function showCard(id: string, render: (card: Card) => ReactElement, durationMs: number): () => void {
  const close = () => toast.dismiss(id);
  toast.custom(({ visible }) => render({ leaving: !visible, close }), { id, duration: durationMs, position: "top-right", removeDelay: 200 });
  return close;
}

export function consumeFlashToast(): void {
  if (typeof window === "undefined") return;

  let value: string | null;
  try {
    value = window.sessionStorage.getItem(FLASH_KEY);
    window.sessionStorage.removeItem(FLASH_KEY);
  } catch {
    return;
  }

  if (!value) return;

  try {
    const parsed = JSON.parse(value) as Partial<FlashToast>;
    if (typeof parsed.message !== "string" || (parsed.type !== "success" && parsed.type !== "error")) return;
    show({ message: parsed.message, type: parsed.type });
  } catch {}
}
