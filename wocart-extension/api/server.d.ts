/**
 * What an extension adds to the store's server (experimental): its routes,
 * under `/api/ext/<key>`, each requiring a permission and handed the
 * extension's `ctx`, the MCP tools that run some of them for an AI agent, what
 * it does when something happens in the store, its scheduled jobs, and the
 * blocks it shows shoppers. The store's server list names this module.
 */
import type { EventHandlers } from "./events.js";
import type { ExtensionPassport } from "./passport.js";
import type { ExtensionRoute } from "./routes.js";
import type { ExtensionSchedules } from "./schedules.js";
import type { StorefrontBlocks } from "./storefront.js";
import type { ExtensionTool } from "./tools.js";
export interface ServerExtension {
    readonly passport: ExtensionPassport;
    readonly routes?: readonly ExtensionRoute[];
    /** Each runs one of `routes` for an agent, once the store owner turns them on. */
    readonly tools?: readonly ExtensionTool[];
    /** Run after something happened in the store, never on a shopper's request. */
    readonly events?: EventHandlers;
    /** Jobs the store runs on its own. */
    readonly schedules?: ExtensionSchedules;
    /** What it shows shoppers, by name: the merchant places each in Studio, and the theme draws it. */
    readonly storefront?: StorefrontBlocks;
}
export declare const defineServerExtension: <const Extension extends ServerExtension>(extension: Extension) => Extension;
