import { describe, expect, it } from "vitest";
import { stockPageOf } from "../../../../cod-shared/inventory/list-view";
import { orderOf, pressColumn, STOCK_ORDERS, stockViewFrom, stockViewSearch, WHOLE_STOCK, withOrder } from "./stock-view";

describe("the stock page's address", () => {
  it("opens as it was left", () => {
    const view = { level: "low", search: "robe & co", sort: "name", direction: "desc" } as const;
    expect(stockViewSearch(view)).toBe("?level=low&search=robe+%26+co&order=name_desc");
    expect(stockViewFrom(stockViewSearch(view))).toEqual(view);
    expect(stockViewSearch({ ...WHOLE_STOCK, search: "  " })).toBe("");
    expect(stockViewFrom("")).toEqual(WHOLE_STOCK);
  });

  it("leaves out what it does not know", () => {
    expect(stockViewFrom("?level=high&order=price_asc")).toEqual(WHOLE_STOCK);
    expect(stockViewFrom("?order=name_up")).toEqual(WHOLE_STOCK);
  });

  it("offers a phone orders the list knows", () => {
    for (const order of STOCK_ORDERS) expect(orderOf(withOrder(WHOLE_STOCK, order))).toBe(order);
  });

  it("a column pressed starts with what matters in it, then turns around", () => {
    const pressed = pressColumn(WHOLE_STOCK, "updated");
    expect(orderOf(pressed)).toBe("updated_desc");
    expect(orderOf(pressColumn(pressed, "updated"))).toBe("updated_asc");
    expect(orderOf(pressColumn(pressed, "name"))).toBe("name_asc");
    expect(orderOf(pressColumn(WHOLE_STOCK, "inventory"))).toBe("inventory_desc");
  });
});

it("one product's address searches its SKU, else its name as far as a search reads", () => {
  const searched = (page: string) => stockViewFrom(page.slice(page.indexOf("?"))).search;
  expect(stockPageOf({ sku: "ROBE-1", name: "Robe" })).toBe("/products/stock?search=ROBE-1");
  expect(searched(stockPageOf({ sku: null, name: "Robe & sac" }))).toBe("Robe & sac");
  const long = "فستان صيفي طويل جدا للنساء بألوان مختلفة";
  const search = searched(stockPageOf({ sku: null, name: long }));
  expect(long.startsWith(search)).toBe(true);
  expect(new TextEncoder().encode(search).length).toBeLessThanOrEqual(48);
  expect(search.length).toBeGreaterThan(20);
});
