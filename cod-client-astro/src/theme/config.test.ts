import { afterEach, describe, expect, it } from "vitest";
import { applyTheme, detectPalette, detectTheme, persistPalette, persistTheme } from "./config";

const originalWindow = globalThis.window;
const originalDocument = globalThis.document;

function installBrowser(savedTheme: string | null = null, savedPalette: string | null = null) {
  const storage = new Map<string, string>();
  if (savedTheme) storage.set("theme", savedTheme);
  if (savedPalette) storage.set("palette", savedPalette);
  const root = {
    classList: {
      toggle: (name: string, enabled: boolean) => {
        if (enabled) root.className += ` ${name}`;
        else root.className = root.className.replace(` ${name}`, "");
      },
    },
    className: "",
    style: { colorScheme: "" },
    dataset: {} as Record<string, string | undefined>,
  };
  const fakeWindow = {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    },
    dispatchEvent: () => true,
  };
  globalThis.window = fakeWindow as unknown as Window & typeof globalThis;
  globalThis.document = { documentElement: root } as unknown as Document;
  return { root, storage };
}

afterEach(() => {
  globalThis.window = originalWindow;
  globalThis.document = originalDocument;
});

describe("theme persistence", () => {
  it("detects a saved light theme", () => {
    installBrowser("light");
    expect(detectTheme()).toBe("light");
  });

  it("persists and applies the selected theme", () => {
    const { root, storage } = installBrowser();

    persistTheme("light");

    expect(storage.get("theme")).toBe("light");
    expect(root.className).not.toContain("dark");
    expect(root.style.colorScheme).toBe("light");
  });

  it("applies dark mode through the document class", () => {
    const { root } = installBrowser();

    applyTheme("dark");

    expect(root.className).toContain("dark");
    expect(root.style.colorScheme).toBe("dark");
  });

  it("switches at once when the browser cannot animate it", () => {
    const { root } = installBrowser();
    const seen: string[] = [];
    (globalThis.window as unknown as { dispatchEvent: (event: Event) => boolean }).dispatchEvent = (event) => {
      seen.push(`${event.type}:${root.className.includes("dark") ? "dark" : "light"}`);
      return true;
    };

    persistTheme("dark", {} as Element);

    expect(root.className).toContain("dark");
    expect(seen).toEqual(["codflow:theme:dark"]);
  });
});

describe("palette persistence", () => {
  it("is mono until another palette is saved", () => {
    installBrowser();
    expect(detectPalette()).toBe("mono");
  });

  it("ignores a saved value that is not a palette", () => {
    installBrowser(null, "neon");
    expect(detectPalette()).toBe("mono");
  });

  it("saves a palette and marks the document with it", () => {
    const { root, storage } = installBrowser();

    persistPalette("ocean");

    expect(storage.get("palette")).toBe("ocean");
    expect(root.dataset.palette).toBe("ocean");
    expect(detectPalette()).toBe("ocean");
  });

  it("clears the mark when mono comes back", () => {
    const { root } = installBrowser(null, "sage");
    persistPalette("sage");

    persistPalette("mono");

    expect(root.dataset.palette).toBeUndefined();
  });
});
