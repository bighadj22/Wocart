/**
 * Where an extension's screens join the dashboard (experimental): pages under
 * `/ext/<key>/`, sidebar links shown only to members holding their
 * permission, and the extension's permissions on the Team page. A build that
 * breaks a rule is refused (`astro build` fails), never a page in use.
 */
import type { LucideIcon } from "lucide-react";
import { ALL_SCOPES } from "../../../cod-shared/rbac/scopes";
import { EXTENSION_LANGUAGES, checkExtensions, permissionsOf, type ExtensionPassport, type Localized } from "../../../cod-shared/extensions/passport";

export interface ExtensionPage {
  /** `/ext/<key>` or under it, in Astro's route syntax. */
  readonly pattern: string;
  /** The `.astro` file that renders it. */
  readonly entrypoint: string;
}

export interface ExtensionLink {
  /** `/ext/<key>` or under it. */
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
}

const under = (key: string, path: string) => path === `/ext/${key}` || path.startsWith(`/ext/${key}/`);

/** Every reason the dashboard refuses these extensions; empty when it accepts them. */
export function checkDashboardExtensions(extensions: readonly DashboardExtension[]): string[] {
  const refusals = checkExtensions(extensions.map((extension) => extension.passport));
  for (const { passport, pages = [], links = [] } of extensions) {
    const name = `Extension "${passport.key}"`;
    const allowed = new Set<string>([...ALL_SCOPES, ...permissionsOf(passport)]);
    for (const page of pages) {
      if (!under(passport.key, page.pattern)) refusals.push(`${name}, page ${page.pattern}: it must be /ext/${passport.key} or under it`);
      if (!page.entrypoint.endsWith(".astro")) refusals.push(`${name}, page ${page.pattern}: its entrypoint must be an .astro file`);
    }
    for (const link of links) {
      if (!under(passport.key, link.href)) refusals.push(`${name}, link ${link.href}: it must point to /ext/${passport.key} or under it`);
      if (!allowed.has(link.permission)) refusals.push(`${name}, link ${link.href}: "${link.permission}" is neither the platform's nor one this extension declares`);
      for (const language of EXTENSION_LANGUAGES.filter((language) => !link.label?.[language]?.trim())) refusals.push(`${name}, link ${link.href}: it has no ${language} label`);
    }
  }
  return refusals;
}

