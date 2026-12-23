import { describe, expect, it } from "vitest";
import { byWeek, dayGroups, everyDay, gridOf, inGroupsOf, percentChange, pointsOf, sumOf } from "./graphs";

const daysFrom = (count: number) => everyDay({ from: "2026-10-01", to: new Date(Date.UTC(2026, 9, count)).toISOString().slice(0, 10), days: [] as { date: string }[] }, (date) => ({ date }));

describe("the graphs", () => {
  it("fill every day the server left out, across a month's end", () => {
    const days = everyDay({ from: "2026-02-27", to: "2026-03-02", days: [{ date: "2026-03-01", collected: 5 }] }, (date) => ({ date, collected: 0 }));
    expect(days.map((day) => [day.date, day.collected])).toEqual([["2026-02-27", 0], ["2026-02-28", 0], ["2026-03-01", 5], ["2026-03-02", 0]]);
  });

  it("put days together from the last back, so today's group is always whole", () => {
    expect(inGroupsOf([1, 2, 3, 4, 5], 2)).toEqual([[1], [2, 3], [4, 5]]);
    expect(inGroupsOf([1, 2], 7)).toEqual([[1, 2]]);
    const ninety = Array.from({ length: 90 }, (_, index) => index);
    expect(inGroupsOf(ninety, 7).map((group) => group.length)).toEqual([6, ...Array(12).fill(7)]);
  });

  it("keep a small graph to the points it can show, losing nothing of the total", () => {
    const days = Array.from({ length: 30 }, () => 2);
    expect(pointsOf(days, (day) => day, 10)).toEqual(Array(10).fill(6));
    expect(pointsOf(days.slice(0, 7), (day) => day, 10)).toEqual(Array(7).fill(2));
    expect(pointsOf(days, (day) => day, 7)).toEqual(Array(6).fill(10));
    expect(pointsOf(days, (day) => day, 7).reduce((sum, value) => sum + value, 0)).toBe(60);
  });

  it("are read against round lines that reach the highest bar, whole ones for what is counted", () => {
    expect(gridOf(427_900, false)).toEqual([0, 200_000, 400_000, 600_000]);
    expect(gridOf(1000, false)).toEqual([0, 250, 500, 750, 1000]);
    expect(gridOf(1, true)).toEqual([0, 1]);
    expect(gridOf(3, true)).toEqual([0, 1, 2, 3]);
    expect(gridOf(9, true)).toEqual([0, 5, 10]);
    for (const most of [1, 2, 4, 5, 7, 11, 23, 72, 99, 101, 640, 12_345]) {
      const lines = gridOf(most, true);
      expect([lines.at(-1)! >= most, lines.length <= 5, lines.every(Number.isInteger)], String(most)).toEqual([true, true, true]);
    }
  });

  it("are a bar a day up to a month of days, and a bar a week over that", () => {
    expect([byWeek(daysFrom(31)), byWeek(daysFrom(32))]).toEqual([false, true]);
    expect(dayGroups(daysFrom(31), "en")).toHaveLength(31);
    const weeks = dayGroups(daysFrom(90), "en");
    expect(weeks.map((week) => week.days.length)).toEqual([6, ...Array(12).fill(7)]);
    expect([weeks[0].key, weeks[0].label, weeks[0].title]).toEqual(["2026-10-01", "Oct 1", "Oct 1 – Oct 6"]);
    expect(weeks.at(-1)!.title).toBe("Dec 23 – Dec 29");
  });

  it("name a day by its weekday when there are seven or fewer, and in full in its card", () => {
    expect(dayGroups(daysFrom(7), "en")[0]).toMatchObject({ label: "Thu", title: "Thursday, October 1" });
    expect(dayGroups(daysFrom(8), "en")[0].label).toBe("Oct 1");
  });
});

it("a change is a whole percent of what was, and nothing when nothing was", () => {
  expect([percentChange(5, 0), percentChange(5, 4), percentChange(0, 4)]).toEqual([null, 25, -100]);
  expect(sumOf([{ n: 2 }, { n: 3 }], ({ n }) => n)).toBe(5);
});
