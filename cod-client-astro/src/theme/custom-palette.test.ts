// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { applyPalette, detectCustomPalette, detectPalette, detectSidebar, forgetCustomPalette, persistCustomPalette, persistPalette, persistSidebar } from "./config";
import { generatePalette, paletteCss } from "./generate";

const style = () => document.getElementById("cf-palette-custom");

beforeEach(() => {
  localStorage.clear();
  document.head.innerHTML = "";
  delete document.documentElement.dataset.palette;
  delete document.documentElement.dataset.sidebar;
});

describe("a palette made from the member's own colour", () => {
  it("is kept on the device and draws the dashboard at once", () => {
    const made = generatePalette("#e4572e");
    persistCustomPalette(made);
    expect(detectPalette()).toBe("custom");
    expect(detectCustomPalette()).toEqual(made);
    expect(document.documentElement.dataset.palette).toBe("custom");
    expect(style()?.textContent).toBe(paletteCss(made));
  });

  it("is replaced, not stacked, when the member picks another colour", () => {
    persistCustomPalette(generatePalette("#e4572e"));
    persistCustomPalette(generatePalette("#2a9d8f"));
    expect(document.querySelectorAll("#cf-palette-custom")).toHaveLength(1);
    expect(style()?.textContent).toBe(paletteCss(generatePalette("#2a9d8f")));
  });

  it("stays kept while another palette is chosen, ready to come back to", () => {
    persistCustomPalette(generatePalette("#e4572e"));
    persistPalette("sage");
    expect(document.documentElement.dataset.palette).toBe("sage");
    expect(detectCustomPalette()?.base).toBe("#e4572e");
  });

  it("goes back to Mono when it is forgotten while in use", () => {
    persistCustomPalette(generatePalette("#e4572e"));
    forgetCustomPalette();
    expect(detectPalette()).toBe("mono");
    expect(detectCustomPalette()).toBeNull();
    expect(document.documentElement.dataset.palette).toBeUndefined();
    expect(style()).toBeNull();
  });

  it("is Mono when what the device kept is not a whole palette", () => {
    localStorage.setItem("palette", "custom");
    localStorage.setItem("palette-custom", JSON.stringify({ light: { bg: "red;}body{display:none" }, dark: {} }));
    expect(detectPalette()).toBe("mono");
    applyPalette("custom");
    expect(document.documentElement.dataset.palette).toBeUndefined();
    expect(style()).toBeNull();
  });
});

describe("the sidebar's own style", () => {
  it("is dark until the member picks another, and names no style for dark", () => {
    expect(detectSidebar()).toBe("dark");
    persistSidebar("light");
    expect(detectSidebar()).toBe("light");
    expect(document.documentElement.dataset.sidebar).toBe("light");
    persistSidebar("dark");
    expect(document.documentElement.dataset.sidebar).toBeUndefined();
  });

  it("is dark when what the device kept is not a style", () => {
    localStorage.setItem("sidebar", "purple");
    expect(detectSidebar()).toBe("dark");
  });

  it("is kept whatever the palette", () => {
    persistSidebar("colour");
    persistPalette("ocean");
    persistPalette("mono");
    expect(detectSidebar()).toBe("colour");
    expect(document.documentElement.dataset.sidebar).toBe("colour");
  });
});

describe("the page's first paint", () => {
  const layout = readFileSync(join(process.cwd(), "src/layouts/BaseLayout.astro"), "utf8");
  const script = /<script is:inline>([\s\S]*?)<\/script>/.exec(layout)![1]!;
  const firstPaint = () => {
    (window as unknown as { __codflowPrefsBound?: boolean }).__codflowPrefsBound = true;
    new Function(script)();
  };

  it("draws a kept palette before the dashboard loads, exactly as the dashboard would", () => {
    const made = generatePalette("#7b2cbf");
    localStorage.setItem("palette", "custom");
    localStorage.setItem("palette-custom", JSON.stringify(made));
    firstPaint();
    expect(document.documentElement.dataset.palette).toBe("custom");
    expect(style()?.textContent).toBe(paletteCss(made));
  });

  it("writes nothing into the page from a kept value that is not plain colours", () => {
    localStorage.setItem("palette", "custom");
    localStorage.setItem("palette-custom", JSON.stringify({ light: { bg: "#fff;}body{display:none" }, dark: { bg: "#000000" } }));
    firstPaint();
    expect(document.documentElement.dataset.palette).toBeUndefined();
    expect(style()).toBeNull();
  });

  it("draws the kept sidebar style before the dashboard loads, and only a known one", () => {
    localStorage.setItem("sidebar", "colour");
    firstPaint();
    expect(document.documentElement.dataset.sidebar).toBe("colour");
    localStorage.setItem("sidebar", "x\" onload=\"");
    firstPaint();
    expect(document.documentElement.dataset.sidebar).toBeUndefined();
  });
});
