/**
 * The extensions built into this store (experimental). `#extensions` is the
 * empty list in the open source (`./none.ts`); a build adds its own with the
 * bundler's alias, e.g. Wrangler's `alias = { "#extensions" = "./my-extensions.ts" }`.
 */
import installed, * as list from "#extensions";
import type { ExtensionPackage } from "../../../cod-shared/extensions/verified";
import { builtExtension, type BuiltExtension } from "./gate";
import { assertServerExtensions, permissionCatalog, type ServerExtension } from "./slots";
import { prepareExtensionTools } from "./tools";

export const EXTENSIONS: readonly ServerExtension[] = installed;

const packages: readonly ExtensionPackage[] = (list as { packages?: readonly ExtensionPackage[] }).packages ?? [];

/** Each extension's package, by key, as the build installed it; empty for a list written before packages were recorded. */
export const EXTENSION_PACKAGES: ReadonlyMap<string, ExtensionPackage> = new Map(packages.length === EXTENSIONS.length ? EXTENSIONS.map((extension, index) => [extension.passport.key, packages[index]!]) : []);

assertServerExtensions(installed, EXTENSION_PACKAGES);

/** Each extension as the gate opens it, by key. */
export const BUILT: ReadonlyMap<string, BuiltExtension> = new Map(EXTENSIONS.map((extension) => [extension.passport.key, builtExtension(extension, EXTENSION_PACKAGES.get(extension.passport.key))]));

/** Each extension's MCP tools, ready to register when the owner's switch lets them through. */
export const EXTENSION_AGENT_TOOLS = prepareExtensionTools(EXTENSIONS, EXTENSION_PACKAGES);

/** Every permission a member can be given in this store. */
export const PERMISSIONS = permissionCatalog(EXTENSIONS);

export { mountExtensionRoutes, type ServerExtension } from "./slots";
export { defineTool, type ExtensionTool, type ToolRisk } from "./tools";
