/**
 * An extension's passport (experimental): what it is, who publishes it, the
 * platform versions it works with, the permissions it adds, and everything it
 * reaches beyond its own screens: its data, the store's data, outside hosts
 * and secrets. A store's build checks every passport against its platform
 * and refuses the store if one fails; `checkPassport` without a platform
 * gives an extension's author the same refusals that hold on every platform.
 */
import { type SettingsDeclaration } from "./settings.js";
import { type StorageDeclaration } from "./storage.js";
/** The dashboard's languages: every label an extension shows is given in each. */
export declare const EXTENSION_LANGUAGES: readonly ["ar", "en", "fr"];
export type ExtensionLanguage = (typeof EXTENSION_LANGUAGES)[number];
export type Localized = Readonly<Record<ExtensionLanguage, string>>;
export interface ExtensionPassport<Key extends string = string, Action extends string = string> {
    /** Names everything the extension adds: `/api/ext/<key>`, `/ext/<key>`, `<key>:<action>`, `<key>_<tool>`. */
    readonly key: Key;
    readonly name: string;
    /** Semver. */
    readonly version: string;
    readonly publisher: string;
    /** The platform versions it works with: `^x.y.z`, or comparators such as `>=10.3.0 <11.0.0`. */
    readonly platform: string;
    /** One line on what it does, shown in the store's list of what is built into it. */
    readonly about: Localized;
    /** Each action becomes the permission `<key>:<action>`, given on the Team page. */
    readonly permissions: Readonly<Record<Action, Localized>>;
    /** Its own data: collections, and the fields it searches each by. Kept in the store's database, bound to its key. */
    readonly storage?: StorageDeclaration;
    /** The platform's scopes it reads and writes store data with; a writing scope includes its reading. Some are never given. */
    readonly scopes?: readonly string[];
    /** The outside hosts it calls; any other is refused. */
    readonly hosts?: readonly string[];
    /** The secrets it needs, each with what it is for: the owner types them in the extension's form, or the store's server sets `EXT_<KEY>__<NAME>`. Never in code. */
    readonly secrets?: Readonly<Record<string, Localized>>;
    /** The choices the store's owner makes, in a form the dashboard builds; read as `ctx.settings`. */
    readonly settings?: SettingsDeclaration;
    /** The whole store database: only for an extension Wocart trusts, and shown to the owner as such. */
    readonly storeDb?: true;
    /** The store's Media Library (`ctx.media`): its images, and uploads behind the permission `<key>:<upload>`. */
    readonly media?: {
        readonly upload: NoInfer<Action>;
    };
}
export declare const defineExtension: <const Key extends string, const Action extends string, const Settings extends SettingsDeclaration = Record<never, never>>(passport: ExtensionPassport<Key, Action> & {
    readonly settings?: Settings;
}) => ExtensionPassport<Key, Action> & {
    readonly settings?: Settings;
};
export declare const permissionsOf: (passport: ExtensionPassport) => string[];
/** What a store's platform adds to the check: its version, the keys it keeps, and which scopes it gives. */
export interface PlatformFacts {
    readonly version: string;
    /** Names an extension cannot take: the platform's own routes and the resource of each of its permissions. */
    readonly takenKeys: ReadonlySet<string>;
    /** Why the platform does not give this scope, or null when it does. */
    scopeProblem(scope: string): string | null;
}
export declare const PASSPORT_FIELDS: readonly string[];
export declare const ACCESS_LIMITS: {
    readonly hosts: 16;
    readonly secrets: 16;
};
/** Whether `hostname` is one the extension declared: exactly, or under a `*.` host (not the bare domain). */
export declare function hostAllowed(hosts: readonly string[], hostname: string): boolean;
/**
 * Where a declared secret is read from: `EXT_<KEY>__<NAME>`. No extension can
 * name one of the platform's secrets, nor another extension's: keys have no
 * underscores and names no double ones, so every pair gives its own name.
 */
export declare const secretBinding: (key: string, name: string) => string;
export interface AccessDeclaration {
    readonly scopes?: readonly string[];
    readonly hosts?: readonly string[];
    readonly secrets?: Readonly<Record<string, unknown>>;
    readonly storeDb?: unknown;
}
/** Every problem with what an extension declares it reaches; empty when it is accepted. Labels are checked with the passport's. */
export declare function checkAccessDeclaration(access: AccessDeclaration, scopeProblem?: (scope: string) => string | null): string[];
/** The problems with a label that must be given in every dashboard language. */
export declare function labelProblems(where: string, label: unknown): string[];
/**
 * Every reason a passport is refused, each naming the extension; empty when
 * it is accepted. With a platform's facts, also what that platform refuses:
 * a key it keeps, a scope it does not give, a range it is outside.
 */
export declare function checkPassport(passport: ExtensionPassport, platform?: PlatformFacts): string[];
