import { describe, expect, it } from "vitest";
import {
  activityActionLabel,
  activityEntityLabel,
  filterTeamMembers,
  firstDirection,
  formatRelativeTime,
  formatTeamDate,
  paginateTeamMembers,
  parseActivityMeta,
  parseTeamRoute,
  sortTeamMembers,
  teamErrorMessage,
  scopeLabel,
  teamScopeCount,
  knownPermissions,
  permissionGroups,
} from "./model";
import { SCOPE_CATEGORIES } from "../../../../cod-shared/rbac/scopes";
import type { DashboardExtension } from "@/extensions";
import type { TeamMember } from "./types";

const member = (overrides: Partial<TeamMember> = {}): TeamMember => ({
  id: "user-1",
  name: "Ahmed Benali",
  email: "ahmed@codflow.dz",
  role: "staff",
  status: "active",
  createdAt: "2026-08-26T00:00:00.000Z",
  updatedAt: "2026-08-26T00:00:00.000Z",
  scopes: ["orders:read", "orders:update"],
  ...overrides,
});

const t = (key: string) => key;

describe("team model", () => {
  it("filters members by query, role and status", () => {
    const rows = [
      member(),
      member({ id: "2", name: "Salima", role: "admin", status: "inactive", scopes: ["*"] }),
    ];
    expect(filterTeamMembers(rows, { query: "benali", role: "all", status: "all" }).map((item) => item.id)).toEqual(["user-1"]);
    expect(filterTeamMembers(rows, { query: "", role: "admin", status: "all" }).map((item) => item.id)).toEqual(["2"]);
    expect(filterTeamMembers(rows, { query: "", role: "all", status: "inactive" }).map((item) => item.id)).toEqual(["2"]);
  });

  it("sorts and paginates team collections", () => {
    const rows = [member({ id: "1", name: "Zed" }), member({ id: "2", name: "Amel" }), member({ id: "3", name: "Meriem" })];
    expect(sortTeamMembers(rows, "name", "asc").map((item) => item.id)).toEqual(["2", "3", "1"]);
    expect(paginateTeamMembers(rows, 2, 2).map((item) => item.id)).toEqual(["3"]);
  });

  it("puts the newest member first by when they joined, the most permissions first with admins above all", () => {
    const rows = [
      member({ id: "old", createdAt: "2025-12-31T23:00:00.000Z", scopes: ["a", "b", "c"] }),
      member({ id: "boss", role: "admin", createdAt: "2026-01-02T00:00:00.000Z", scopes: ["*"] }),
      member({ id: "new", createdAt: "2026-11-01T00:00:00+01:00", scopes: ["a"] }),
    ];
    const by = (key: "createdAt" | "permissions") => sortTeamMembers(rows, key, firstDirection(key)).map((item) => item.id);
    expect(by("createdAt")).toEqual(["new", "boss", "old"]);
    expect(by("permissions")).toEqual(["boss", "old", "new"]);
    expect(firstDirection("name")).toBe("asc");
  });

  it("orders names as the reader's language does, and keeps equal members by name from A either way", () => {
    const rows = [member({ id: "z", name: "Zineb" }), member({ id: "e", name: "Élodie" }), member({ id: "f", name: "Farid", status: "inactive" }), member({ id: "a", name: "amel" })];
    expect(sortTeamMembers(rows, "name", "asc", "fr").map((item) => item.id)).toEqual(["a", "e", "f", "z"]);
    const both = [member({ id: "latin", name: "Ahmed" }), member({ id: "arabic", name: "أحمد" })];
    expect(sortTeamMembers(both, "name", "asc", "ar").map((item) => item.id)).toEqual(["arabic", "latin"]);
    expect(sortTeamMembers(both, "name", "asc", "en").map((item) => item.id)).toEqual(["latin", "arabic"]);
    expect(sortTeamMembers(rows, "status", "asc", "fr").map((item) => item.id)).toEqual(["a", "e", "z", "f"]);
    expect(sortTeamMembers(rows, "status", "desc", "fr").map((item) => item.id)).toEqual(["f", "a", "e", "z"]);
  });

  it("counts effective scopes", () => {
    expect(teamScopeCount(member())).toBe(2);
    expect(teamScopeCount(member({ role: "admin", scopes: ["*"] }))).toBeGreaterThan(0);
  });

  it("parses only valid team routes", () => {
    expect(parseTeamRoute("/team")).toEqual({ kind: "list" });
    expect(parseTeamRoute("/team/user-1")).toEqual({ kind: "detail", id: "user-1" });
    expect(parseTeamRoute("/team/user%2F1")).toEqual({ kind: "detail", id: "user/1" });
    expect(parseTeamRoute("/team/")).toEqual({ kind: "list" });
    expect(parseTeamRoute("/orders")).toEqual({ kind: "unknown" });
  });

  it("maps business error codes", () => {
    expect(teamErrorMessage({ code: "USER_NOT_FOUND" }, t)).toBe("error_member_not_found");
    expect(teamErrorMessage({ code: "DUPLICATE_EMAIL" }, t)).toBe("error_duplicate_email");
    expect(teamErrorMessage({ code: "PERMISSION_DENIED" }, t)).toBe("error_permission_denied");
    expect(teamErrorMessage(new Error("boom"), t)).toBe("error_generic");
  });

  it("labels activity actions and entity types with fallbacks", () => {
    expect(activityActionLabel("order.status_changed", t)).toBe("order.status_changed");
    expect(activityActionLabel("order.status_changed", () => "Changed order status")).toBe("Changed order status");
    expect(activityEntityLabel("order", () => "Orders")).toBe("Orders");
    expect(activityEntityLabel("mcp", t)).toBe("mcp");
  });

  it("parses activity metadata and formats values", () => {
    expect(parseActivityMeta('{"role":"admin"}')).toEqual({ role: "admin" });
    expect(parseActivityMeta("not-json")).toBeNull();
    expect(parseActivityMeta(null)).toBeNull();
    expect(formatTeamDate("2026-08-26T00:00:00.000Z", "en")).toBe("8/26/2026");
    expect(formatTeamDate("not-a-date", "en")).toBe("-");
    expect(formatRelativeTime("not-a-date", "en")).toBe("-");
  });
});

describe("a permission's name on the Team page", () => {
  const team = (key: string, values?: Record<string, string>) => (values ? `${values.app}/${values.action}` : key);
  const apps = (key: string) => `[${key}]`;

  it("names an App's permission after its App, and any other after its action alone", () => {
    expect(scopeLabel("meta:manage", team, apps)).toBe("[names.meta]/scope_actions.manage");
    expect(scopeLabel("whatsapp-button:read", team, apps)).toBe("[names.whatsapp-button]/scope_actions.read");
    expect(scopeLabel("integrations:read", team, apps)).toBe("scope_actions.read");
    expect(scopeLabel("orders:delete", team, apps)).toBe("scope_actions.delete");
  });
});

describe("the permissions the Team page offers", () => {
  const words = (text: string) => ({ ar: `${text} (ar)`, en: text, fr: `${text} (fr)` });
  const reports: DashboardExtension = {
    passport: {
      key: "sales-reports",
      name: "Sales reports",
      version: "1.2.0",
      publisher: "A store's own developer",
      platform: ">=10.0.0 <11.0.0",
      about: words("Reports on sales"),
      permissions: { view: words("See the reports"), export: words("Export the reports") },
    },
  };
  const platformScopes = Object.values(SCOPE_CATEGORIES).flatMap((category) => [...category.scopes]);

  it("are the platform's, grouped and named as before, when the store has no extension", () => {
    const groups = permissionGroups(t, t, "en", []);
    expect(groups.map((group) => group.key)).toEqual(Object.keys(SCOPE_CATEGORIES));
    expect(groups[0]).toEqual({ key: "dashboard", title: "scope_categories.dashboard", permissions: [{ scope: "dashboard:view", label: "scope_actions.view" }] });
    expect(knownPermissions([])).toEqual(platformScopes);
    expect(teamScopeCount(member({ role: "admin", scopes: ["*"] }), [])).toBe(platformScopes.length);
  });

  it("add one group per extension after the platform's, titled with its name and labelled in the member's language", () => {
    const groups = permissionGroups(t, t, "fr", [reports]);
    expect(groups.slice(0, -1).map((group) => group.key)).toEqual(Object.keys(SCOPE_CATEGORIES));
    expect(groups.at(-1)).toEqual({
      key: "ext-sales-reports",
      title: "Sales reports",
      permissions: [
        { scope: "sales-reports:view", label: "See the reports (fr)" },
        { scope: "sales-reports:export", label: "Export the reports (fr)" },
      ],
    });
  });

  it("leave out an extension that adds no permission", () => {
    expect(permissionGroups(t, t, "en", [{ passport: { ...reports.passport, permissions: {} } }]).at(-1)!.key).toBe("settings");
  });

  it("count an extension's permissions among those a member can be given, and among an admin's", () => {
    expect(knownPermissions([reports])).toEqual([...platformScopes, "sales-reports:view", "sales-reports:export"]);
    expect(teamScopeCount(member({ role: "admin", scopes: ["*"] }), [reports])).toBe(platformScopes.length + 2);
    expect(teamScopeCount(member({ scopes: ["sales-reports:view"] }), [reports])).toBe(1);
  });
});
