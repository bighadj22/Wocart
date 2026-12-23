/**
 * The extensions built into this dashboard (experimental), as the browser has
 * them: `#extensions` is the empty list in the open source, and the list the
 * build writes from a store's own (`browserList`).
 */
import installed from "#extensions";
import type { BrowserExtension } from "./slots";

export const EXTENSIONS: readonly BrowserExtension[] = installed;

export type { BrowserExtension, BrowserPanel, PanelPlace, PanelProps, DashboardExtension, ExtensionFrame, ExtensionLink, ExtensionPage } from "./slots";
