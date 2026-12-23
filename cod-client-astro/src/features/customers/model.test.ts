import { describe, expect, it } from "vitest";
import { customerCanDelete, customerViewFrom, customerViewSearch, EVERY_CUSTOMER, isNarrowed, parseCustomerRoute, pressColumn, withOrder, type CustomerView } from "./model";

const view = (changes: Partial<CustomerView> = {}): CustomerView => ({ ...EVERY_CUSTOMER, ...changes });

describe("the customer list's view", () => {
  it("goes into the address and comes back the same", () => {
    const narrowed = view({ search: "Ahmed & fils", wilaya: "16", group: "g 1", tag: "t/1", risky: "true", sort: "spent", direction: "asc" });
    expect(customerViewSearch(narrowed)).toBe("?search=Ahmed+%26+fils&wilaya=16&group=g+1&tag=t%2F1&risky=true&order=spent_asc");
    expect(customerViewFrom(customerViewSearch(narrowed))).toEqual(narrowed);
  });

  it("leaves the address clean when nothing is chosen", () => {
    expect(customerViewSearch(EVERY_CUSTOMER)).toBe("");
    expect(customerViewSearch(view({ search: "  " }))).toBe("");
    expect(customerViewFrom("")).toEqual(EVERY_CUSTOMER);
  });

  it("ignores what an address cannot mean", () => {
    expect(customerViewFrom("?wilaya=alger&risky=maybe&order=age_desc")).toEqual(EVERY_CUSTOMER);
    expect(withOrder(EVERY_CUSTOMER, "name_up")).toBe(EVERY_CUSTOMER);
  });

  it("is narrowed by any filter, and by no order", () => {
    for (const changes of [{ search: "a" }, { wilaya: "16" }, { group: "g" }, { tag: "t" }, { risky: "true" as const }]) expect(isNarrowed(view(changes)), JSON.stringify(changes)).toBe(true);
    expect(isNarrowed(view({ search: "  ", sort: "spent", direction: "asc" }))).toBe(false);
  });

  it("a column pressed again and again: its natural order, the other way, then the newest customers", () => {
    const presses = (column: "name" | "orders") => {
      const orders: string[] = [];
      let now = view({ wilaya: "16" });
      for (let n = 0; n < 4; n += 1) {
        now = pressColumn(now, column);
        orders.push(`${now.sort}_${now.direction}`);
      }
      expect(now.wilaya).toBe("16");
      return orders;
    };
    expect(presses("orders")).toEqual(["orders_desc", "orders_asc", "created_desc", "orders_desc"]);
    expect(presses("name")).toEqual(["name_asc", "name_desc", "created_desc", "name_asc"]);
    expect(pressColumn(view({ sort: "spent", direction: "asc" }), "orders")).toMatchObject({ sort: "orders", direction: "desc" });
  });
});

describe("customers model", () => {
  it("deletes only a customer with no order", () => {
    expect(customerCanDelete({ totalOrders: 0 })).toBe(true);
    expect(customerCanDelete({ totalOrders: 1 })).toBe(false);
  });

  it("parses only valid customer routes", () => {
    expect(parseCustomerRoute("/customers")).toEqual({ kind: "list" });
    expect(parseCustomerRoute("/customers/new/")).toEqual({ kind: "new" });
    expect(parseCustomerRoute("/customers/cust%2F1")).toEqual({ kind: "detail", id: "cust/1" });
    expect(parseCustomerRoute("/customers/cust-1/edit")).toEqual({ kind: "edit", id: "cust-1" });
    expect(parseCustomerRoute("/customers/new/edit")).toEqual({ kind: "unknown" });
    expect(parseCustomerRoute("/customers/cust-1/unknown")).toEqual({ kind: "unknown" });
  });
});
