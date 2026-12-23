import type { Locale } from "@/i18n/config";

export const tagOf = (locale: Locale) => (locale === "ar" ? "ar-DZ" : `${locale}-DZ`);

const DAY_STYLES = {
  short: { day: "numeric", month: "short" },
  weekday: { weekday: "short" },
  long: { weekday: "long", day: "numeric", month: "long" },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>;

/** A store day, YYYY-MM-DD, as a person says it. */
export const dayText = (date: string, locale: Locale, style: keyof typeof DAY_STYLES) => new Intl.DateTimeFormat(tagOf(locale), { ...DAY_STYLES[style], timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

/** A day of the week, 0 being Sunday. */
export const weekdayText = (weekday: number, locale: Locale, style: "narrow" | "short" | "long") => new Intl.DateTimeFormat(tagOf(locale), { weekday: style, timeZone: "UTC" }).format(Date.UTC(2023, 0, 1 + weekday));

/** Four hours of a day, from the hour they start at, on the clock its readers use. */
export function spanText(hour: number, locale: Locale) {
  const at = new Intl.DateTimeFormat(locale === "fr" ? "fr" : tagOf(locale), { hour: "numeric", timeZone: "UTC" });
  return `${at.format(Date.UTC(2023, 0, 1, hour))} – ${at.format(Date.UTC(2023, 0, 1, hour + 4))}`;
}
