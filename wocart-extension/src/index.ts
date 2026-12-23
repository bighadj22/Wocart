/**
 * `@wocart/extension`, the contract between a Wocart store and the extensions
 * built into it. Within 1.x it only grows: what an extension uses keeps
 * working. Server code and the passport come from here; the
 * dashboard's from `@wocart/extension/dashboard`, and the modules a screen
 * imports (`wocart:dashboard`, `wocart:dashboard/ui`) are typed by
 * `@wocart/extension/client`.
 */
export {
  ACCESS_LIMITS,
  EXTENSION_LANGUAGES,
  checkPassport,
  defineExtension,
  hostAllowed,
  permissionsOf,
  secretBinding,
  type ExtensionLanguage,
  type ExtensionPassport,
  type Localized,
  type PlatformFacts,
} from "./passport.js";
export {
  BUILT_IN_FIELDS,
  STORAGE_LIMITS,
  checkStorageDeclaration,
  type BuiltInField,
  type Change,
  type CollectionDeclaration,
  type ExtensionCollection,
  type ExtensionStorage,
  type IndexDeclaration,
  type Page,
  type Query,
  type Range,
  type Scalar,
  type StorageDeclaration,
  type StoredDocument,
  type Swap,
  type Where,
} from "./storage.js";
export * from "./data.js";
export * from "./media.js";
export * from "./context.js";
export * from "./routes.js";
export * from "./events.js";
export * from "./schedules.js";
export * from "./server.js";
export * from "./settings.js";
export * from "./storefront.js";
export * from "./tools.js";
export { isRange, isVersion, satisfies } from "./versions.js";
