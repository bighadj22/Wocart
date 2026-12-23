// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { clear, press, show } from "@/test-utils/screen";
import type { OrderView } from "@/features/orders/model";
import { OrderQueueCards } from "./OrderQueueCards";

const counts: Record<OrderView, number> = { all: 431, to_confirm: 94, to_prepare: 7, to_ship: 62, on_the_way: 12, delivered: 1181, returns: 75, cancelled: 0, callbacks: 0, attention: 0, archived: 0 };
const cards = () => [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
const said = () => cards().map((card) => card.textContent);
afterEach(clear);

describe("the steps above the orders", () => {
  it("are one card each, with how many orders it holds, the open one marked", async () => {
    const onChoose = vi.fn();
    await show(<OrderQueueCards view="to_ship" counts={counts} callbacksDue={0} onChoose={onChoose} />, "/orders");
    expect(said()).toEqual(["431All", "94To confirm", "7To prepare", "62To ship", "12On the way", "1,181Delivered", "75Returns", "0Cancelled"]);
    expect(cards().filter((card) => card.getAttribute("aria-selected") === "true").map((card) => card.textContent)).toEqual(["62To ship"]);
    await press(cards()[1]!);
    expect(onChoose).toHaveBeenCalledWith("to_confirm");
  });

  it("add the callbacks with those due, the orders that need the merchant, and the archived, when there are some or one is open", async () => {
    await show(<OrderQueueCards view="all" counts={{ ...counts, callbacks: 5, attention: 3 }} callbacksDue={2} onChoose={() => {}} />, "/orders");
    expect(said().slice(8)).toEqual(["2 due5Callbacks", "3Needs attention"]);
    clear();
    await show(<OrderQueueCards view="archived" counts={counts} callbacksDue={0} onChoose={() => {}} />, "/orders");
    expect(said().slice(8)).toEqual(["0Archived"]);
  });

  it("keep their place before the numbers arrive", async () => {
    await show(<OrderQueueCards view="all" counts={null} callbacksDue={0} onChoose={() => {}} />, "/orders");
    expect(said()).toHaveLength(8);
    expect(said()[0]).toBe("–All");
  });
});
