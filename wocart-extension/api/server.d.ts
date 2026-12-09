/**
 * What an extension adds to the store's server (experimental): its routes,
 * under `/api/ext/<key>`, each requiring a permission and handed the
 * extension's `ctx`, and the MCP tools that run some of them for an AI agent.
 * The store's server list names this module.
 */
import type { ExtensionPassport } from "./passport.js";
import type { ExtensionRoute } from "./routes.js";
import type { ExtensionTool } from "./tools.js";
export interface ServerExtension {
    readonly passport: ExtensionPassport;
    readonly routes?: readonly ExtensionRoute[];
    /** Each runs one of `routes` for an agent, once the store owner turns them on. */
    readonly tools?: readonly ExtensionTool[];
}
export declare const defineServerExtension: <const Extension extends ServerExtension>(extension: Extension) => Extension;
