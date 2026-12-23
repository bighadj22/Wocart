import { expect, it } from "vitest";
import { latinDigits } from "./digits";

it("reads the digits of both Arabic keyboards, and leaves the rest", () => {
  expect(latinDigits("٠١٢٣٤٥٦٧٨٩ ۰۱۲۳۴۵۶۷۸۹ 0-9 دج")).toBe("0123456789 0123456789 0-9 دج");
});
