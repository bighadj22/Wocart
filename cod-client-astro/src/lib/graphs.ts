/** What the graphs are made of: days filled in, put together, and measured against round lines. */
import { dayText, shiftDay } from "@/lib/store-time";

/** Every day of a window, oldest first, a day the server left out filled in by `none`. */
export function everyDay<T extends { date: string }>({ from, to, days }: { from: string; to: string; days: T[] }, none: (date: string) => T): T[] {
  const byDate = new Map(days.map((day) => [day.date, day]));
  const all: T[] = [];
  for (let date = from; date <= to; date = shiftDay(date, 1)) all.push(byDate.get(date) ?? none(date));
  return all;
}

/** Days put together `size` by `size`, counted back from the last, so only the first group can be short. */
export function inGroupsOf<T>(days: T[], size: number): T[][] {
  const groups: T[][] = [];
  for (let end = days.length; end > 0; end -= size) groups.unshift(days.slice(Math.max(0, end - size), end));
  return groups;
}

/** One measure over the days, added up into at most `most` points: what a small graph can show. */
export function pointsOf<T>(days: T[], measure: (day: T) => number, most: number): number[] {
  return inGroupsOf(days, Math.max(1, Math.ceil(days.length / most))).map((group) => group.reduce((sum, day) => sum + measure(day), 0));
}

/** The gridlines a graph is read against, from 0 up to its top: at most five, on round numbers, whole ones for things that are counted. */
export function gridOf(most: number, whole: boolean): number[] {
  const rough = Math.max(most, whole ? 1 : 0.01) / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const steps = [1, 2, 2.5, 5, 10].map((step) => step * magnitude);
  const step = steps.find((one) => one >= rough && (!whole || Number.isInteger(one))) ?? 1;
  return Array.from({ length: Math.max(1, Math.ceil(most / step)) + 1 }, (_, index) => index * step);
}

const WEEK = 7;
/** Over this many days, a bar is a week. */
const MOST_DAYS = 31;

export const byWeek = (days: readonly unknown[]) => days.length > MOST_DAYS;

export interface DayGroup<T> {
  key: string;
  /** In a few letters, for under a bar. */
  label: string;
  /** In full. */
  title: string;
  days: T[];
}

/** What each bar holds: a day, or a week of them when there are many. */
export function dayGroups<T extends { date: string }>(days: T[], locale: string): DayGroup<T>[] {
  return inGroupsOf(days, byWeek(days) ? WEEK : 1).map((group) => {
    const [first, last] = [group[0].date, group[group.length - 1].date];
    return {
      key: first,
      label: dayText(first, locale, days.length <= WEEK ? "weekday" : "short"),
      title: first === last ? dayText(first, locale, "long") : `${dayText(first, locale, "short")} – ${dayText(last, locale, "short")}`,
      days: group,
    };
  });
}

export const sumOf = <T>(items: readonly T[], of: (item: T) => number) => items.reduce((sum, item) => sum + of(item), 0);

/** Percent change against the time before; null when there was nothing then. */
export function percentChange(current: number, previous: number): number | null {
  return previous === 0 ? null : Math.round(((current - previous) / previous) * 100);
}
