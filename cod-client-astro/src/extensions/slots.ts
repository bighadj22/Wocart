/**
 * Where an extension's screens join the dashboard (experimental): pages under
 * `/ext/<key>/` that the build makes around each screen, sidebar links shown
 * only to members holding their permission, and the extension's permissions on
 * the Team page. A build that breaks a rule is refused (`astro build` fails),
 * never a page in use.
 */
import { isAbsolute } from "node:path";
import { ALL_SCOPES } from "../../../cod-shared/rbac/scopes";
import { checkExtensions } from "../../../cod-shared/extensions/passport";
import { checkDashboard, type DashboardExtension } from "../../../wocart-extension/src/dashboard";

export {
  EXTENSION_FRAMES,
  type DashboardExtension,
  type ExtensionFrame,
  type ExtensionLink,
  type ExtensionPage,
} from "../../../wocart-extension/src/dashboard";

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
