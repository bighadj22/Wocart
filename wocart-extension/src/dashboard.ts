/**
 * What an extension adds to the store's dashboard (experimental): pages under
 * `/ext/<key>/` that the build makes around each screen, sidebar links shown
 * only to members holding their permission, and its permissions on the Team
 * page. A screen imports only `wocart:dashboard` and `wocart:dashboard/ui`
 * from the dashboard (typed by `@wocart/extension/client`). This descriptor
 * runs only in the build, in Node: the browser gets its links and
 * permissions as data.
 */
import type { LucideIcon } from "lucide-react";
import { EXTENSION_LANGUAGES, permissionsOf, type ExtensionPassport, type Localized } from "./passport.js";

export const EXTENSION_FRAMES = ["dashboard", "full"] as const;
/** `dashboard`: inside the sidebar and top bar. `full`: the whole screen. */
export type ExtensionFrame = (typeof EXTENSION_FRAMES)[number];

export interface ExtensionPage {
  /** `/ext/<key>`, or a static path under it: pages are prerendered, so details go in the query string. */
  readonly path: string;
  /** The absolute path of a module whose default export is a React component that takes no props: `.tsx` or `.jsx` source, or `.js`/`.mjs` compiled. */
  readonly component: string;
  readonly frame: ExtensionFrame;
  /** Members without it see the dashboard's "no access" message, and the screen never mounts. */
  readonly permission: string;
}

export interface ExtensionLink {
  /** One of the extension's pages. */
  readonly href: string;
  readonly label: Localized;
  /** One of lucide-react's icons: the dashboard shows its own copy of it, by name. */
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

export const defineDashboardExtension = <const Extension extends DashboardExtension>(extension: Extension): Extension => extension;

const STATIC_PATH = /^\/ext(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)+$/;
const COMPONENT = /\.(?:[jt]sx|m?js)$/;
const SCOPE = /^[a-z][a-z0-9_-]*:[a-z][a-z0-9_]*$/;
const under = (key: string, path: string) => path === `/ext/${key}` || path.startsWith(`/ext/${key}/`);

/**
 * Every reason these pages and links are refused, each naming the extension;
 * empty when they are accepted. With the platform's scopes, a permission must
 * be one of them or one the passport declares.
 */
export function checkDashboard(extension: DashboardExtension, platformScopes?: readonly string[]): string[] {
  const { passport, pages = [], links = [] } = extension;
  const refusals: string[] = [];
  const name = `Extension "${passport.key}"`;
  const own = new Set(permissionsOf(passport));
  const scopes = platformScopes ? new Set(platformScopes) : null;
  const allowed = (permission: unknown) =>
    typeof permission === "string" && (own.has(permission) || (scopes ? scopes.has(permission) : SCOPE.test(permission) && !permission.startsWith(`${passport.key}:`)));
  const paths = new Set<string>();
  for (const page of pages) {
    const where = `${name}, page ${page.path}`;
    if (typeof page.path !== "string" || !under(passport.key, page.path)) refusals.push(`${where}: it must be /ext/${passport.key} or under it`);
    else if (!STATIC_PATH.test(page.path)) refusals.push(`${where}: its path must be static, lowercase letters, digits and hyphens between slashes`);
    if (paths.has(page.path)) refusals.push(`${where}: another page has this path`);
    paths.add(page.path);
    if (typeof page.component !== "string" || !COMPONENT.test(page.component)) refusals.push(`${where}: its component must be a .tsx, .jsx, .js or .mjs file`);
    if (!(EXTENSION_FRAMES as readonly unknown[]).includes(page.frame)) refusals.push(`${where}: its frame must be ${EXTENSION_FRAMES.join(" or ")}`);
    if (!allowed(page.permission)) refusals.push(`${where}: "${page.permission}" is neither the platform's nor one this extension declares`);
  }
  for (const link of links) {
    if (!paths.has(link.href)) refusals.push(`${name}, link ${link.href}: it must point to one of this extension's pages`);
    if (!allowed(link.permission)) refusals.push(`${name}, link ${link.href}: "${link.permission}" is neither the platform's nor one this extension declares`);
    for (const language of EXTENSION_LANGUAGES.filter((language) => !link.label?.[language]?.trim())) refusals.push(`${name}, link ${link.href}: it has no ${language} label`);
  }
  return refusals;
}
