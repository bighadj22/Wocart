import { afterEach, describe, expect, it, vi } from "vitest";

const hotToast = vi.hoisted(() =>
  Object.assign(
    vi.fn(() => "toast-1"),
    { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() },
  ),
);

vi.mock("react-hot-toast", () => ({ toast: hotToast }));

import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ACTION_TOAST_MS, consumeFlashToast, notify } from "./notify";

type Drawn = ReactElement<{ children?: ReactNode; onClick?: () => void; type?: string }>;
function drawnAction() {
  const [draw, options] = hotToast.mock.calls[0] as unknown as [(shown: { id: string }) => Drawn, { duration: number }];
  const content = draw({ id: "toast-1" });
  const button = (content.props.children as ReactNode[]).find((child) => isValidElement(child) && (child as Drawn).props.type === "button") as Drawn;
  return { content, button, options };
}

function makeStorage() {
  const values = new Map<string, string>();
  return {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => values.set(key, value)),
    removeItem: vi.fn((key: string) => values.delete(key)),
  };
}

describe("notify", () => {
  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it("shows immediate success and error feedback", () => {
    notify.success("Saved");
    notify.error("Failed");

    expect(hotToast.success).toHaveBeenCalledWith("Saved");
    expect(hotToast.error).toHaveBeenCalledWith("Failed");
  });

  it("shows a queued toast once after navigation", () => {
    const sessionStorage = makeStorage();
    vi.stubGlobal("window", { sessionStorage });

    notify.flashSuccess("Created");
    expect(hotToast.success).not.toHaveBeenCalled();

    consumeFlashToast();
    consumeFlashToast();

    expect(hotToast.success).toHaveBeenCalledOnce();
    expect(hotToast.success).toHaveBeenCalledWith("Created");
  });

  it("falls back to an immediate toast when storage is unavailable", () => {
    vi.stubGlobal("window", {
      sessionStorage: {
        setItem: vi.fn(() => {
          throw new Error("unavailable");
        }),
      },
    });

    notify.flashError("Failed");

    expect(hotToast.error).toHaveBeenCalledWith("Failed");
  });

  it("ignores malformed queued feedback", () => {
    const sessionStorage = makeStorage();
    sessionStorage.setItem("codflow:toast", "not-json");
    vi.stubGlobal("window", { sessionStorage });

    expect(() => consumeFlashToast()).not.toThrow();
    expect(hotToast.success).not.toHaveBeenCalled();
    expect(hotToast.error).not.toHaveBeenCalled();
  });

  it("shows a message with one button that takes the message down and runs once pressed", () => {
    const run = vi.fn();
    notify.action("Hero removed", { label: "Undo", run });

    const { content, button, options } = drawnAction();
    expect(renderToStaticMarkup(content)).toContain("Hero removed");
    expect(renderToStaticMarkup(button)).toContain(">Undo</button>");
    expect(options.duration).toBe(ACTION_TOAST_MS);
    expect(run).not.toHaveBeenCalled();

    button.props.onClick!();
    expect(hotToast.dismiss).toHaveBeenCalledWith("toast-1");
    expect(run).toHaveBeenCalledOnce();
  });

  it("gives a way to take the message down without pressing it", () => {
    const run = vi.fn();
    const takeDown = notify.action("Hero removed", { label: "Undo", run });
    expect(hotToast.dismiss).not.toHaveBeenCalled();

    takeDown();
    expect(hotToast.dismiss).toHaveBeenCalledWith("toast-1");
    expect(run).not.toHaveBeenCalled();
  });

  it("stays long enough to read and press", () => {
    expect(ACTION_TOAST_MS).toBeGreaterThanOrEqual(8000);
  });
});
