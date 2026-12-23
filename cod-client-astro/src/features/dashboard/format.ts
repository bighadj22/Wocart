import type { Locale } from "@/i18n/config";
import { intlLocale } from "@/lib/store-time";

/** A day of the week, 0 being Sunday. */
export const weekdayText = (weekday: number, locale: Locale, style: "narrow" | "short" | "long") => new Intl.DateTimeFormat(intlLocale(locale), { weekday: style, timeZone: "UTC" }).format(Date.UTC(2023, 0, 1 + weekday));

/** Four hours of a day, from the hour they start at, on the clock its readers use. */
export function spanText(hour: number, locale: Locale) {
  const at = new Intl.DateTimeFormat(locale === "fr" ? "fr" : intlLocale(locale), { hour: "numeric", timeZone: "UTC" });
  return `${at.format(Date.UTC(2023, 0, 1, hour))} – ${at.format(Date.UTC(2023, 0, 1, hour + 4))}`;
}
