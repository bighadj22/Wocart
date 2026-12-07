/**
 * The extensions built into this dashboard (experimental): `#extensions` is
 * the empty list in the open source; `WOCART_EXTENSIONS` names a build's own.
 */
import installed from "#extensions";
import type { DashboardExtension } from "./slots";

export const EXTENSIONS: readonly DashboardExtension[] = installed;

export type { DashboardExtension, ExtensionFrame, ExtensionLink, ExtensionPage } from "./slots";
