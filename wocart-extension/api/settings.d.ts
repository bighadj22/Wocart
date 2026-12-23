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
    readonly options: readonly {
        readonly value: string;
        readonly label: Localized;
    }[];
    /** One of its options' values. */
    readonly default: string;
}
export type SettingField = TextSetting | NumberSetting | SwitchSetting | ChoiceSetting;
export type SettingValue = string | number | boolean;
export type SettingsDeclaration = Readonly<Record<string, SettingField>>;
export type SettingValues = Readonly<Record<string, SettingValue>>;
export declare const SETTING_TYPES: readonly ["text", "url", "email", "number", "switch", "choice"];
export declare const SETTINGS_LIMITS: {
    readonly fields: 32;
    readonly options: 50;
    readonly text: 5000;
    readonly defaultText: 500;
};
/** Why this value is not one the field takes, or null when it is. */
export declare function settingProblem(field: SettingField, value: unknown): string | null;
/** Every problem with the settings a passport declares; empty when they are accepted. */
export declare function checkSettingsDeclaration(settings: unknown): string[];
/** Every declared setting's value: what is stored when the field still takes it, else its default. */
export declare function resolveSettings(declared: SettingsDeclaration | undefined, stored: Readonly<Record<string, unknown>>): SettingValues;
type ValueOf<Field> = Field extends {
    type: "number";
} ? number : Field extends {
    type: "switch";
} ? boolean : Field extends {
    type: "choice";
    options: readonly {
        value: infer Value;
    }[];
} ? Value : string;
/** The values of a passport's settings, each with its own type. */
export type SettingsOf<Passport> = Passport extends {
    readonly settings?: infer Declared extends SettingsDeclaration;
} ? {
    readonly [Name in keyof Declared]: ValueOf<Declared[Name]>;
} : Record<never, never>;
/** `ctx.settings`, typed by the passport that declares them. */
export declare const settingsOf: <const Passport extends {
    readonly settings?: SettingsDeclaration;
}>(_passport: Passport, ctx: {
    readonly settings: SettingValues;
}) => SettingsOf<Passport>;
export {};
