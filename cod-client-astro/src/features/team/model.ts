import { SCOPE_CATEGORIES } from "../../../../cod-shared/rbac/scopes";
import { EXTENSIONS, type BrowserExtension } from "@/extensions";
import type { Locale } from "@/i18n/config";
import { isAppKey } from "../../../../cod-shared/apps/catalog";
import type { ActivityLogMeta, TeamMember, TeamRole, TeamStatus } from "./types";

export type TeamRoute =
  | { kind: "list" }
  | { kind: "detail"; id: string }
  | { kind: "unknown" };

export function parseTeamRoute(pathname: string): TeamRoute {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/team") return { kind: "list" };
  const match = path.match(/^\/team\/([^/]+)$/);
  if (!match) return { kind: "unknown" };
  try {
    const id = decodeURIComponent(match[1]);
    if (!id) return { kind: "unknown" };
    return { kind: "detail", id };
  } catch {
    return { kind: "unknown" };
  }
}

export const TEAM_SORTS = ["name", "createdAt", "role", "status", "permissions", "email"] as const;
export type TeamSortKey = (typeof TEAM_SORTS)[number];
export type SortDirection = "asc" | "desc";

/** The direction meant by choosing a sort: the newest member and the most permissions first, everything else from A. */
export const firstDirection = (key: TeamSortKey): SortDirection => (key === "createdAt" || key === "permissions" ? "desc" : "asc");

export interface TeamFilters {
  query: string;
  role: TeamRole | "all";
  status: TeamStatus | "all";
}

export function filterTeamMembers(users: TeamMember[], filters: TeamFilters) {
  const q = filters.query.trim().toLocaleLowerCase();
  return users.filter((user) => {
    if (filters.role !== "all" && user.role !== filters.role) return false;
    if (filters.status !== "all" && user.status !== filters.status) return false;
    if (q && `${user.name} ${user.email}`.toLocaleLowerCase().indexOf(q) === -1) return false;
    return true;
  });
}

/** Members in the order of a column, words as the reader's language orders them; equal ones by name, from A. */
export function sortTeamMembers(users: TeamMember[], key: TeamSortKey, direction: SortDirection, locale?: Locale) {
  const sign = direction === "asc" ? 1 : -1;
  const words = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
  const compare = (left: TeamMember, right: TeamMember) => {
    if (key === "permissions") return teamScopeCount(left) - teamScopeCount(right);
    if (key === "createdAt") return Date.parse(left.createdAt) - Date.parse(right.createdAt);
    return words.compare(left[key], right[key]);
  };
  return [...users].sort((left, right) => sign * compare(left, right) || words.compare(left.name, right.name));
}

export function paginateTeamMembers(users: TeamMember[], page: number, pageSize: number) {
  const safePage = Math.max(1, page);
  const safePageSize = Math.max(1, pageSize);
  return users.slice((safePage - 1) * safePageSize, safePage * safePageSize);
}

type Translate = (key: string, values?: Record<string, string>) => string;

/** Every permission a member can be given: the platform's, then each extension's built into this store. */
export const knownPermissions = (extensions: readonly BrowserExtension[] = EXTENSIONS): string[] => [
  ...Object.values(SCOPE_CATEGORIES).flatMap((category) => [...category.scopes]),
  ...extensions.flatMap(({ passport }) => Object.keys(passport.permissions).map((action) => `${passport.key}:${action}`)),
];

export interface PermissionGroup {
  readonly key: string;
  readonly title: string;
  readonly permissions: ReadonlyArray<{ readonly scope: string; readonly label: string }>;
}

/** The permissions as the Team page groups and names them: the platform's by the part of the store they open, then one group per extension, in its own words. */
export function permissionGroups(team: Translate, apps: Translate, locale: Locale, extensions: readonly BrowserExtension[] = EXTENSIONS): PermissionGroup[] {
  const platform = Object.entries(SCOPE_CATEGORIES).map(([key, category]) => ({
    key,
    title: team(`scope_categories.${key}`),
    permissions: category.scopes.map((scope) => ({ scope, label: scopeLabel(scope, team, apps) })),
  }));
  const added = extensions
    .filter(({ passport }) => Object.keys(passport.permissions).length > 0)
    .map(({ passport }) => ({
      key: `ext-${passport.key}`,
      title: passport.name,
      permissions: Object.entries(passport.permissions).map(([action, label]) => ({ scope: `${passport.key}:${action}`, label: label[locale] })),
    }));
  return [...platform, ...added];
}

/** Number of permissions a member effectively holds. Admins hold every one. */
export function teamScopeCount(user: Pick<TeamMember, "role" | "scopes">, extensions: readonly BrowserExtension[] = EXTENSIONS) {
  if (user.role === "admin") return knownPermissions(extensions).length;
  return Array.isArray(user.scopes) ? user.scopes.length : 0;
}

/** A permission as the Team page names it: its action, and for an App's, which App. */
export function scopeLabel(scope: string, team: Translate, apps: Translate) {
  const [resource, action = ""] = scope.split(":");
  const label = team(`scope_actions.${action}`);
  return isAppKey(resource) ? team("scope_app", { app: apps(`names.${resource}`), action: label }) : label;
}

export function teamErrorMessage(cause: unknown, t: (key: string) => string) {
  const code = cause && typeof cause === "object" && "code" in cause ? String(cause.code) : "";
  if (code === "USER_NOT_FOUND") return t("error_member_not_found");
  if (code === "DUPLICATE_EMAIL") return t("error_duplicate_email");
  if (code === "PERMISSION_DENIED") return t("error_permission_denied");
  if (code === "OWN_ACCOUNT") return t("error_own_account");
  if (code === "LAST_ADMIN") return t("error_last_admin");
  return t("error_generic");
}

export function parseActivityMeta(raw: string | null): ActivityLogMeta | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ActivityLogMeta;
  } catch {
    return null;
  }
}

/** Dot-path action label with raw-key fallback. */
export function activityActionLabel(action: string, t: (key: string) => string) {
  const label = t(`activity_log.actions.${action}`);
  return label.startsWith("activity_log.actions.") ? action : label;
}

/** Entity-type label with raw fallback. */
export function activityEntityLabel(entityType: string, t: (key: string) => string) {
  const label = t(`activity_log.filters.${entityType}`);
  return label.startsWith("activity_log.filters.") ? entityType : label;
}

export function formatTeamDate(value: string, locale: "ar" | "en" | "fr") {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-DZ" : `${locale}-DZ`).format(date);
}

/** Short relative time ("3 min ago") — falls back to the raw date. */
export function formatRelativeTime(value: string, locale: "ar" | "en" | "fr") {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  const rtf = new Intl.RelativeTimeFormat(locale === "ar" ? "ar" : "en", { numeric: "auto" });
  if (seconds < 60) return rtf.format(-seconds, "second");
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return rtf.format(-minutes, "minute");
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return rtf.format(-hours, "hour");
  const days = Math.floor(hours / 24);
  if (days < 30) return rtf.format(-days, "day");
  return formatTeamDate(value, locale);
}
