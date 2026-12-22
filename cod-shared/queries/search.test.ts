import { describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/d1";
import { customers } from "../db/schema";
import { phoneAsStored, safeLikeTerm, searchIn } from "./search";

describe("phoneAsStored", () => {
  it.each([
    ["0555123456", "0555123456"],
    ["0555 12 34 56", "0555123456"],
    ["0555-12-34-56", "0555123456"],
    ["(0555) 12.34.56", "0555123456"],
    ["+213 555 12 34 56", "0555123456"],
    ["+213 0555 12 34 56", "0555123456"],
    ["+213 555", "0555"],
    ["213555123456", "0555123456"],
    ["00213555123456", "0555123456"],
    ["12 34", "1234"],
  ])("%s is stored as %s", (typed, stored) => {
    expect(phoneAsStored(typed)).toBe(stored);
  });

  it("leaves the middle of a number alone, whatever its digits", () => {
    expect(phoneAsStored("2134")).toBe("2134");
    expect(phoneAsStored("002134")).toBe("002134");
    expect(phoneAsStored("213412345678")).toBe("213412345678");
  });

  it("leaves what is not a phone as typed", () => {
    for (const typed of ["Amina B.", "robe-2", "c 16", "+", "a@b.dz"]) expect(phoneAsStored(typed)).toBe(typed);
  });
});

describe("searchIn", () => {
  const db = drizzle({} as never);
  const sqlOf = (search: string | undefined) => db.select({ id: customers.id }).from(customers).where(searchIn(search, { text: [customers.name], phones: [customers.phone] })).toSQL();

  it("looks for the words as typed in a text, and as stored in a phone", () => {
    const { sql, params } = sqlOf(" +213 555 12 ");
    expect(sql).toContain('("customers"."name" like ? or "customers"."phone" like ?)');
    expect(params).toEqual(["%+213 555 12%", "%055512%"]);
  });

  it("asks nothing when nothing was typed", () => {
    for (const search of [undefined, "", "   "]) expect(sqlOf(search).sql).not.toContain("where");
  });

  it("keeps a long search within what D1 accepts", () => {
    const { params } = sqlOf("ع".repeat(60));
    expect(new TextEncoder().encode(String(params[0])).length).toBeLessThanOrEqual(50);
    expect(safeLikeTerm("abc")).toBe("abc");
  });
});
