import type { ExtensionSetting } from "./types";
import { storeDataLabel } from "./model";

type Translate = (key: string, values?: Record<string, string>) => string;

/** One thing an extension asks for, in the owner's words. `grant` is an entry of its state's `grants`. */
export function grantLabel(grant: string, team: Translate, apps: Translate): string {
  if (grant.startsWith("scope:")) return apps("built_in.grant_scope", { data: storeDataLabel(grant.slice("scope:".length), team, apps) });
  if (grant.startsWith("host:")) return apps("built_in.grant_host", { host: grant.slice("host:".length) });
  if (grant === "media") return apps("built_in.media_note");
  if (grant === "storefront") return apps("built_in.grant_storefront");
  return grant === "store-db" ? apps("built_in.grant_store_db") : grant;
}

const DAY_OF_WEEK = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/** When a job runs: "Every 15 minutes", "Every day at 20:00", "Every Sunday at 08:00". */
export function timingText(job: { every: string; at: string | null; on: string | null }, locale: string, apps: Translate): string {
  if (job.every === "day") return apps("built_in.every_day", { at: job.at ?? "" });
  if (job.every !== "week") return apps(`built_in.every_${job.every}`);
  const day = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" }).format(Date.UTC(2023, 0, 1 + DAY_OF_WEEK.indexOf(job.on ?? "sunday")));
  return apps("built_in.every_week", { day, at: job.at ?? "" });
}

export type FormValues = Record<string, string | boolean>;

/** What the form's fields hold for these settings: a number is typed, so it is text until it is saved. */
export const formValues = (settings: readonly ExtensionSetting[]): FormValues => Object.fromEntries(settings.map(({ name, value }) => [name, typeof value === "boolean" ? value : String(value ?? "")]));

/** What is wrong with a typed value, as a message key, before the server is asked; null when it can be saved. */
export function fieldProblem(setting: ExtensionSetting, typed: string | boolean): { key: string; values?: Record<string, string> } | null {
  if (typeof typed === "boolean" || setting.type === "choice") return null;
  if (setting.type === "number") {
    const number = Number(typed);
    if (typed.trim() === "" || !Number.isFinite(number)) return { key: "built_in.invalid_number" };
    if (setting.integer && !Number.isInteger(number)) return { key: "built_in.invalid_whole" };
    if (setting.min !== null && number < setting.min) return { key: "built_in.invalid_min", values: { min: String(setting.min) } };
    return setting.max !== null && number > setting.max ? { key: "built_in.invalid_max", values: { max: String(setting.max) } } : null;
  }
  if (typed === "" || setting.type === "text") return null;
  if (setting.type === "email") return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(typed) ? null : { key: "built_in.invalid_email" };
  return typed.startsWith("https://") && URL.canParse(typed) ? null : { key: "built_in.invalid_url" };
}

/** Only what changed, each value in its setting's own type. */
export function changedSettings(settings: readonly ExtensionSetting[], values: FormValues): Record<string, string | number | boolean> {
  const saved = formValues(settings);
  return Object.fromEntries(settings.filter(({ name }) => values[name] !== saved[name]).map(({ name, type }) => [name, type === "number" ? Number(values[name]) : values[name]!]));
}
