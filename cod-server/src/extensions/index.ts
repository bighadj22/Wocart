/**
 * The extensions built into this store (experimental). `#extensions` is the
 * empty list in the open source (`./none.ts`); a build adds its own with the
 * bundler's alias, e.g. Wrangler's `alias = { "#extensions" = "./my-extensions.ts" }`.
 */
import installed from "#extensions";
import { assertServerExtensions, permissionCatalog, type ServerExtension } from "./slots";
import { extensionToolTables } from "./tools";

assertServerExtensions(installed);

export const EXTENSIONS: readonly ServerExtension[] = installed;

/** The extensions' share of each table the MCP server reads by tool name. */
export const EXTENSION_TOOLS = extensionToolTables(EXTENSIONS);

/** Every permission a member can be given in this store. */
export const PERMISSIONS = permissionCatalog(EXTENSIONS);

export { mountExtensionRoutes, type ServerExtension } from "./slots";
export { defineExtensionTool, type ExtensionTool, type ToolRisk } from "./tools";
