import { expect, it } from "vitest";
import { sectionOf } from "./section";

const IDS = ["account", "notifications", "password"] as const;
const open = (address: string) => sectionOf(IDS, new URL(address, "https://app.shop.dz/profile"));

it("opens the section an address names, an older link's too, and the first for anything else", () => {
  expect(open("?section=password")).toBe("password");
  expect(open("#notifications")).toBe("notifications");
  expect(open("?section=password#notifications")).toBe("password");
  expect(open("?section=nope")).toBe("account");
  expect(open("#")).toBe("account");
  expect(open("")).toBe("account");
});
