import type { AppCategory, AppKey } from "../../../../cod-shared/apps/catalog";
import type { AppStatus } from "../../../../cod-shared/queries/apps";
import type { Localized } from "../../../../cod-shared/extensions/passport";

export type { AppCategory, AppKey, AppStatus };

/** One App as `GET /api/apps` lists it. */
export interface AppSummary {
  key: AppKey;
  category: AppCategory;
  status: AppStatus;
}

/** One extension as `GET /api/extensions` lists it: code the store was built with. */
export interface BuiltInExtension {
  key: string;
  name: string;
  version: string;
  publisher: string;
  /** The publisher that verified it (installed from npm under that publisher's own scope), or null. */
  verifiedBy: string | null;
  /** Its npm package, as the build installed it; null when the build did not record it. */
  package: { name: string; version: string; source: "registry" | "folder" | "other" } | null;
  platform: string;
  about: Localized;
  permissions: Array<{ permission: string; label: Localized }>;
  /** What it reaches beyond its own code: store data, outside hosts, secrets, its own collections, the whole database. */
  access: {
    scopes: Array<{ scope: string; declared: boolean; personalData: boolean }>;
    personalData: boolean;
    hosts: string[];
    secrets: Array<{ name: string; label: Localized; binding: string; set: boolean }>;
    storage: Array<{ collection: string; indexes: string[][]; unique: string[][] }>;
    storeDb: boolean;
    media: { upload: string } | null;
  };
  routes: Array<{ method: string; path: string; permission: string }>;
  /** Its MCP tools: each runs one of its routes, with that route's permission. */
  tools: Array<{ name: string; title: string; route: string; permission: string; risk: "read" | "write" | "destructive" }>;
  /** The admin's switch for its tools; null when it has none. */
  mcp: ExtensionToolsSwitch | null;
}

/** Whether agents may use an extension's tools, and the fingerprint an admin consents to when turning them on. */
export interface ExtensionToolsSwitch {
  state: "on" | "off" | "not-turned-on" | "changed";
  fingerprint: string;
}

/** What every App's page body is given by the App Page around it. */
export interface AppBodyProps {
  canManage: boolean;
  /** Tell the App Page its setup changed, so its App Status is read again. */
  onSaved: () => void;
}
