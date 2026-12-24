/**
 * An extension's settings: the choices its passport declares and the store's
 * owner makes. The dashboard builds the form, the platform keeps the values
 * and checks each one, and `ctx.settings` always holds every declared setting,
 * at its default until the owner changes it. A key or password is a secret,
 * never a setting: every member who may open the extension's page sees these.
 */
import type { Localized } from "./passport.js";

interface SettingBase {
  readonly label: Localized;
  /** One line under the field. */
  readonly hint?: Localized;
}
export interface TextSetting extends SettingBase {
  readonly type: "text" | "url" | "email";
  /** Empty when left out. */
  readonly default?: string;
  /** 500 when left out; at most 5000. */
  readonly maxLength?: number;
  /** A text of several lines. */
  readonly multiline?: boolean;
}
export interface NumberSetting extends SettingBase {
  readonly type: "number";
  readonly default: number;
  readonly min?: number;
  readonly max?: number;
  /** Whole numbers only. */
  readonly integer?: boolean;
}
export interface SwitchSetting extends SettingBase {
  readonly type: "switch";
  readonly default: boolean;
}
export interface ChoiceSetting extends SettingBase {
  readonly type: "choice";
  readonly options: readonly { readonly value: string; readonly label: Localized }[];
  /** One of its options' values. */
  readonly default: string;
}
export type SettingField = TextSetting | NumberSetting | SwitchSetting | ChoiceSetting;
export type SettingValue = string | number | boolean;
export type SettingsDeclaration = Readonly<Record<string, SettingField>>;
export type SettingValues = Readonly<Record<string, SettingValue>>;

export const SETTING_TYPES = ["text", "url", "email", "number", "switch", "choice"] as const satisfies readonly SettingField["type"][];
export const SETTINGS_LIMITS = { fields: 32, options: 50, text: 5000, defaultText: 500 } as const;

const NAME = /^[a-z][a-zA-Z0-9]{0,47}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LANGUAGES = ["ar", "en", "fr"] as const;
const FIELDS: Readonly<Record<SettingField["type"], readonly string[]>> = {
  text: ["default", "maxLength", "multiline"],
  url: ["default", "maxLength"],
  email: ["default", "maxLength"],
  number: ["default", "min", "max", "integer"],
  switch: ["default"],
  choice: ["default", "options"],
};

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const missing = (where: string, label: unknown): string[] =>
  LANGUAGES.filter((language) => !isRecord(label) || typeof label[language] !== "string" || (label[language] as string).trim() === "").map((language) => `${where} has no ${language} text`);

/** Why this value is not one the field takes, or null when it is. */
export function settingProblem(field: SettingField, value: unknown): string | null {
  switch (field.type) {
    case "switch":
      return typeof value === "boolean" ? null : "must be on or off";
    case "choice":
      return field.options.some((option) => option.value === value) ? null : "must be one of its options";
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value)) return "must be a number";
      if (field.integer && !Number.isSafeInteger(value)) return "must be a whole number";
      if (field.min !== undefined && value < field.min) return `must be at least ${field.min}`;
      return field.max !== undefined && value > field.max ? `must be at most ${field.max}` : null;
    default: {
      if (typeof value !== "string") return "must be text";
      const max = field.maxLength ?? SETTINGS_LIMITS.defaultText;
      if (value.length > max) return `must be at most ${max} characters`;
      if (value === "" || field.type === "text") return null;
      if (field.type === "email") return EMAIL.test(value) ? null : "must be an email address";
      return URL.canParse(value) && new URL(value).protocol === "https:" ? null : "must be an https:// address";
    }
  }
}

const defaultOf = (field: SettingField): SettingValue => field.default ?? "";

/** Every problem with the settings a passport declares; empty when they are accepted. */
export function checkSettingsDeclaration(settings: unknown): string[] {
  if (settings === undefined) return [];
  if (!isRecord(settings)) return ["its settings are { name: field }"];
  const problems: string[] = [];
  const names = Object.keys(settings);
  if (names.length > SETTINGS_LIMITS.fields) problems.push(`it declares ${names.length} settings; at most ${SETTINGS_LIMITS.fields}`);
  for (const name of names) {
    const where = `its setting "${name}"`;
    const field = settings[name];
    if (!NAME.test(name)) problems.push(`${where} must be 1–48 letters and digits, starting with a lowercase letter`);
    if (!isRecord(field) || !(SETTING_TYPES as readonly unknown[]).includes(field.type)) {
      problems.push(`${where} must have a type: ${SETTING_TYPES.join(", ")}`);
      continue;
    }
    const typed = field as unknown as SettingField;
    const before = problems.length;
    problems.push(...missing(where, typed.label));
    if (typed.hint !== undefined) problems.push(...missing(`${where}'s hint`, typed.hint));
    for (const extra of Object.keys(field).filter((key) => !["type", "label", "hint", ...FIELDS[typed.type]].includes(key))) problems.push(`${where} has "${extra}", which a ${typed.type} setting does not take`);
    if (typed.type === "number") {
      for (const bound of ["min", "max"] as const) if (typed[bound] !== undefined && !Number.isFinite(typed[bound])) problems.push(`${where}'s ${bound} must be a number`);
    } else if (typed.type === "choice") {
      const options: unknown = typed.options;
      if (!Array.isArray(options) || options.length < 1 || options.length > SETTINGS_LIMITS.options || !options.every((option) => isRecord(option) && typeof option.value === "string" && option.value !== "" && option.value.length <= 100)) {
        problems.push(`${where} must have 1 to ${SETTINGS_LIMITS.options} options, each { value, label }`);
      } else {
        for (const option of options as ChoiceSetting["options"]) problems.push(...missing(`${where}'s option "${option.value}"`, option.label));
        if (new Set(options.map((option) => option.value)).size !== options.length) problems.push(`${where} has two options with one value`);
      }
    } else if (typed.type !== "switch" && typed.maxLength !== undefined && (!Number.isSafeInteger(typed.maxLength) || typed.maxLength < 1 || typed.maxLength > SETTINGS_LIMITS.text)) {
      problems.push(`${where}'s maxLength must be 1 to ${SETTINGS_LIMITS.text}`);
    }
    if (problems.length === before) {
      const problem = settingProblem(typed, defaultOf(typed));
      if (problem) problems.push(`${where}'s default ${problem}`);
    }
  }
  return problems;
}

/** Every declared setting's value: what is stored when the field still takes it, else its default. */
export function resolveSettings(declared: SettingsDeclaration | undefined, stored: Readonly<Record<string, unknown>>): SettingValues {
  const entries = Object.entries(declared ?? {}).map(([name, field]) => {
    const value = Object.hasOwn(stored, name) ? stored[name] : undefined;
    return [name, value !== undefined && settingProblem(field, value) === null ? (value as SettingValue) : defaultOf(field)] as const;
  });
  return Object.freeze(Object.fromEntries(entries));
}

type ValueOf<Field> = Field extends { type: "number" } ? number : Field extends { type: "switch" } ? boolean : Field extends { type: "choice"; options: readonly { value: infer Value }[] } ? Value : string;
/** The values of a passport's settings, each with its own type. */
export type SettingsOf<Passport> = Passport extends { readonly settings?: infer Declared extends SettingsDeclaration } ? { readonly [Name in keyof Declared]: ValueOf<Declared[Name]> } : Record<never, never>;

/** `ctx.settings`, typed by the passport that declares them. */
export const settingsOf = <const Passport extends { readonly settings?: SettingsDeclaration }>(_passport: Passport, ctx: { readonly settings: SettingValues }): SettingsOf<Passport> => ctx.settings as SettingsOf<Passport>;
