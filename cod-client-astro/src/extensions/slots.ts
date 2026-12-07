/**
 * Where an extension's screens join the dashboard (experimental): pages under
 * `/ext/<key>/` that the build makes around each screen, sidebar links shown
 * only to members holding their permission, and the extension's permissions on
 * the Team page. A build that breaks a rule is refused (`astro build` fails),
 * never a page in use.
 */
import { isAbsolute } from "node:path";
import type { LucideIcon } from "lucide-react";
import { ALL_SCOPES } from "../../../cod-shared/rbac/scopes";
import { EXTENSION_LANGUAGES, checkExtensions, permissionsOf, type ExtensionPassport, type Localized } from "../../../cod-shared/extensions/passport";

export const EXTENSION_FRAMES = ["dashboard", "full"] as const;
/** `dashboard`: inside the sidebar and top bar. `full`: the whole screen. */
export type ExtensionFrame = (typeof EXTENSION_FRAMES)[number];

export interface ExtensionPage {
  /** `/ext/<key>`, or a static path under it: pages are prerendered, so details go in the query string. */
  readonly path: string;
  /** A `.tsx` or `.jsx` module whose default export is a React component that takes no props. */
  readonly component: string;
  readonly frame: ExtensionFrame;
  /** Members without it see the dashboard's "no access" message, and the screen never mounts. */
  readonly permission: string;
}

export interface ExtensionLink {
  /** One of the extension's pages. */
  readonly href: string;
  readonly label: Localized;
  readonly icon: LucideIcon;
  /** Shown only to members holding it (admins see every link). */
  readonly permission: string;
}

export interface DashboardExtension {
  readonly passport: ExtensionPassport;
  readonly pages?: readonly ExtensionPage[];
  readonly links?: readonly ExtensionLink[];
  /** Absolute folders whose files hold the Tailwind classes its screens use. Without it, the package each screen's file is in. */
  readonly sources?: readonly string[];
}

const STATIC_PATH = /^\/ext(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)+$/;
const COMPONENT = /\.[jt]sx$/;
const under = (key: string, path: string) => path === `/ext/${key}` || path.startsWith(`/ext/${key}/`);

/** Every reason the dashboard refuses these extensions; empty when it accepts them. */
export function checkDashboardExtensions(extensions: readonly DashboardExtension[]): string[] {
  const refusals = checkExtensions(extensions.map((extension) => extension.passport));
  for (const { passport, pages = [], links = [], sources = [] } of extensions) {
    const name = `Extension "${passport.key}"`;
    for (const source of sources.filter((source) => !isAbsolute(source))) refusals.push(`${name}, source ${JSON.stringify(source)}: it must be an absolute path`);
    const allowed = new Set<string>([...ALL_SCOPES, ...permissionsOf(passport)]);
    const paths = new Set<string>();
    for (const page of pages) {
      const where = `${name}, page ${page.path}`;
      if (!under(passport.key, page.path)) refusals.push(`${where}: it must be /ext/${passport.key} or under it`);
      else if (!STATIC_PATH.test(page.path)) refusals.push(`${where}: its path must be static, lowercase letters, digits and hyphens between slashes`);
      if (paths.has(page.path)) refusals.push(`${where}: another page has this path`);
      paths.add(page.path);
      if (!COMPONENT.test(page.component)) refusals.push(`${where}: its component must be a .tsx or .jsx file`);
      if (!(EXTENSION_FRAMES as readonly string[]).includes(page.frame)) refusals.push(`${where}: its frame must be ${EXTENSION_FRAMES.join(" or ")}`);
      if (!allowed.has(page.permission)) refusals.push(`${where}: "${page.permission}" is neither the platform's nor one this extension declares`);
    }
    for (const link of links) {
      if (!paths.has(link.href)) refusals.push(`${name}, link ${link.href}: it must point to one of this extension's pages`);
      if (!allowed.has(link.permission)) refusals.push(`${name}, link ${link.href}: "${link.permission}" is neither the platform's nor one this extension declares`);
      for (const language of EXTENSION_LANGUAGES.filter((language) => !link.label?.[language]?.trim())) refusals.push(`${name}, link ${link.href}: it has no ${language} label`);
    }
  }
  return refusals;
}
