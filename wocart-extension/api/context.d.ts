/**
 * What an extension's server code is handed (experimental): built from its
 * passport and holding nothing the passport does not open. A part it did not
 * declare is absent, not a function that refuses. For a member, it may use
 * only the scopes both it and the member hold, so an extension never gives
 * anyone more than they have.
 */
import type { ExtensionData } from "./data.js";
import type { ExtensionMedia } from "./media.js";
import type { SettingValues } from "./settings.js";
import type { ExtensionStorage } from "./storage.js";
export interface ExtensionMember {
    readonly id: string;
    readonly name: string;
    readonly email: string;
    /** Whether the member holds this permission: the platform's, or one of an extension's. */
    can(permission: string): boolean;
}
/** How a browser fetches the store's media: a key's URL is the origin, a slash and the key. */
export interface MediaDelivery {
    kind: "imagekit" | "cloudflare" | "direct";
    /** An absolute URL with no trailing slash, query or fragment. */
    origin: string;
}
export interface ExtensionStoreInfo {
    readonly id: string;
    readonly name: string;
    readonly domain: string | null;
    readonly media: MediaDelivery;
}
export interface ExtensionContext {
    readonly extension: {
        readonly key: string;
        readonly version: string;
    };
    readonly store: ExtensionStoreInfo;
    /** The member it acts for, or `null` for an event, a scheduled job or a shopper's call. */
    readonly member: ExtensionMember | null;
    /** The platform scopes it may use now: its own, and the member's too when there is one. */
    readonly scopes: readonly string[];
    /** The origins of the store's dashboard and API, e.g. `https://admin.maison.dz`: no path, no trailing slash. */
    readonly urls: {
        readonly dashboard: string;
        readonly api: string;
    };
    /** Every setting the passport declares, at the owner's value or its default; `settingsOf(passport, ctx)` gives each its type. */
    readonly settings: SettingValues;
    /** With `storage`: its own collections. */
    readonly storage?: ExtensionStorage;
    /** With `scopes`: the store's data they open, each area only with its scope. */
    readonly data?: ExtensionData;
    /** With `secrets`: a secret it declared; throws when it is not set, naming where to set it. */
    readonly secret?: (name: string) => string;
    /** With `hosts`: `fetch` to the hosts it declared, over https; every redirect is checked again. */
    readonly fetch?: (url: string | URL, init?: RequestInit) => Promise<Response>;
    /** With `storeDb`: the store's whole D1 database (Cloudflare's `D1Database`). */
    readonly db?: unknown;
    /** With `media`: the store's Media Library. */
    readonly media?: ExtensionMedia;
}
