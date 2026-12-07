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
  platform: string;
  about: Localized;
  permissions: Array<{ permission: string; label: Localized }>;
}

/** What every App's page body is given by the App Page around it. */
export interface AppBodyProps {
  canManage: boolean;
  /** Tell the App Page its setup changed, so its App Status is read again. */
  onSaved: () => void;
}
