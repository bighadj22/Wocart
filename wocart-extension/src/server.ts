/**
 * What an extension adds to the store's server (experimental): its routes,
 * under `/api/ext/<key>`, each requiring a permission and handed the
 * extension's `ctx`. The store's server list names this module.
 */
import type { ExtensionPassport } from "./passport.js";
import type { ExtensionRoute } from "./routes.js";

export interface ServerExtension {
  readonly passport: ExtensionPassport;
  readonly routes?: readonly ExtensionRoute[];
}

export const defineServerExtension = <const Extension extends ServerExtension>(extension: Extension): Extension => extension;
