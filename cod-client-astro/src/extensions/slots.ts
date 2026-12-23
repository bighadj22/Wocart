/**
 * Where an extension's screens join the dashboard (experimental): pages under
 * `/ext/<key>/` that the build makes around each screen, sidebar links shown
 * only to members holding their permission, panels inside the store's own
 * pages, and the extension's permissions on the Team page. A build that breaks a rule is refused (`astro build` fails),
 * never a page in use.
 */
import { isAbsolute } from "node:path";
import type { ComponentType } from "react";
import { ALL_SCOPES } from "../../../cod-shared/rbac/scopes";
import { checkExtensions } from "../../../cod-shared/extensions/passport";
import { checkDashboard, type DashboardExtension, type ExtensionLink, type PanelPlace } from "../../../wocart-extension/src/dashboard";
import type { ExtensionPassport } from "../../../wocart-extension/src/passport";

export {
  EXTENSION_FRAMES,
  type DashboardExtension,
  type ExtensionFrame,
  type ExtensionLink,
  type ExtensionPage,
  type ExtensionPanel,
  type PanelPlace,
} from "../../../wocart-extension/src/dashboard";

/** What a panel's component is given: where it stands, and the record its page shows. */
export interface PanelProps {
  readonly place: PanelPlace;
  /** The order's, product's or customer's id; null on the home page. */
  readonly id: string | null;
}

/** A panel as the browser has it: its code is loaded when its page shows it. */
export interface BrowserPanel {
  readonly place: PanelPlace;
  readonly title: ExtensionLink["label"];
  readonly permission: string;
  readonly load: () => Promise<{ default: ComponentType<PanelProps> }>;
}

/** What the browser has of an extension: its name, its permissions, its sidebar links and its panels. Its descriptor runs only in the build. */
export interface BrowserExtension {
  readonly passport: Pick<ExtensionPassport, "key" | "name" | "permissions">;
  readonly links?: readonly ExtensionLink[];
  readonly panels?: readonly BrowserPanel[];
}

/** Every reason the dashboard refuses these extensions; empty when it accepts them. */
export function checkDashboardExtensions(extensions: readonly DashboardExtension[]): string[] {
  const refusals = checkExtensions(extensions.map((extension) => extension.passport));
  for (const extension of extensions) {
    const name = `Extension "${extension.passport.key}"`;
    for (const source of (extension.sources ?? []).filter((source) => !isAbsolute(source))) refusals.push(`${name}, source ${JSON.stringify(source)}: it must be an absolute path`);
    refusals.push(...checkDashboard(extension, ALL_SCOPES));
  }
  return refusals;
}
