import { expect, it } from "vitest";
import { dayText, spanText, weekdayText } from "./format";

it("names a store day without moving it, wherever the browser is", () => {
  expect(dayText("2026-12-01", "en", "long")).toBe("Tuesday, December 1");
  expect(dayText("2026-12-01", "en", "short")).toBe("Dec 1");
  expect(dayText("2026-12-01", "fr", "weekday")).toBe("mar.");
});

it("starts the week on Sunday, as the server counts it", () => {
  expect([0, 4, 6].map((weekday) => weekdayText(weekday, "en", "long"))).toEqual(["Sunday", "Thursday", "Saturday"]);
});

it("says four hours on the clock its readers use, up to midnight", () => {
  expect(spanText(20, "en").replace(/\u202f/g, " ")).toBe("8 PM – 12 AM");
  expect(spanText(20, "fr").replace(/[\u202f\u00a0]/g, " ")).toBe("20 h – 00 h");
  expect(spanText(8, "ar")).toContain("8");
});
