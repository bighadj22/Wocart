// @vitest-environment happy-dom
/** The bars as they are read: with the pointer, with the keys, and by a screen reader. */
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { clear, show } from "@/test-utils/screen";
import { BarsChart, type Bar } from "./BarsChart";

const bar = (value: number, index: number, more: Partial<Bar> = {}): Bar => ({ key: `b${index}`, value, label: `d${index}`, title: `Day ${index}`, lines: [{ label: "Spent", value: String(value) }], ...more });
const chart = async (bars: Bar[]) => show(<BarsChart bars={bars} grid={[0, 50, 100]} formatTick={String} caption="Costs" />);
const card = () => document.querySelector<HTMLElement>(".cf-dock");
const active = () => document.querySelector("[data-active]")?.getAttribute("data-bar") ?? null;
const key = (name: string) => act(async () => void document.querySelector('[role="img"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true })));
const point = (at: string) => act(async () => void document.querySelector(`[data-bar="${at}"]`)!.dispatchEvent(new PointerEvent("pointerover", { bubbles: true })));

afterEach(clear);

describe("bars over time", () => {
  it("open on the last one that holds something, its card above it", async () => {
    await chart([10, 20, 30, 20, 10, 20, 30, 0].map((value, index) => bar(value, index)));
    expect(active()).toBe("b6");
    expect(card()!.textContent).toBe("Day 6Spent30");
    expect(card()!.style.bottom).toContain("30%");
  });

  it("stand the card beside a bar too tall for it, on the side with room", async () => {
    await chart([95, 20, 30, 20, 10, 20, 30, 95].map((value, index) => bar(value, index)));
    expect([card()!.style.top, card()!.style.left, card()!.style.transform]).toEqual(["0px", "87.5%", "translateX(-100%)"]);
    await point("b0");
    expect([card()!.style.left, card()!.style.transform]).toEqual(["12.5%", ""]);
  });

  it("keep the card of a few bars until one is read, so it hides none of them", async () => {
    await chart([10, 20, 30].map((value, index) => bar(value, index)));
    expect([active(), card()]).toEqual(["b2", null]);
    await key("ArrowLeft");
    expect([active(), card()!.textContent]).toEqual(["b2", "Day 2Spent30"]);
    await key("ArrowLeft");
    expect(active()).toBe("b1");
    await key("Home");
    await key("ArrowLeft");
    expect(active()).toBe("b0");
    await key("End");
    await key("ArrowRight");
    expect(active()).toBe("b2");
  });

  it("made of parts are all bright until one is read, then the others turn paler", async () => {
    const parts = (a: number, b: number) => ({ parts: [{ value: a, fill: "cf-delivered" }, { value: b, fill: "cf-returned" }] });
    await chart([bar(30, 0, parts(20, 10)), bar(20, 1, parts(20, 0)), bar(0, 2, parts(0, 0))]);
    const pale = () => document.querySelectorAll(".opacity-45").length;
    expect([active(), card(), pale()]).toEqual([null, null, 0]);
    expect([...document.querySelectorAll('[data-bar="b1"] .cf-returned')]).toHaveLength(0);
    await point("b0");
    expect([active(), card()!.textContent, pale()]).toEqual(["b0", "Day 0Spent30", 1]);
  });

  it("say every value to a screen reader", async () => {
    await chart([10, 0].map((value, index) => bar(value, index)));
    expect(document.querySelector('[role="img"]')!.getAttribute("aria-label")).toBe("Costs");
    expect([...document.querySelectorAll("tr")].map((row) => row.textContent)).toEqual(["Day 0Spent: 10", "Day 1Spent: 0"]);
  });
});
