import type { McpProps } from "./props";

interface MemberRow {
  role: "admin" | "staff";
  status: string;
  name: string | null;
  email: string;
}

/**
 * A grant as the member stands now: none when they were turned off or
 * removed; else the permissions they granted and still hold. A grant never
 * widens: an admin's grant stays an admin's only while they are one, and a
 * member made admin since keeps the permissions they granted.
 */
export async function liveGrant(d1: D1Database, props: McpProps): Promise<McpProps | null> {
  const [member, scopes] = await d1.batch([
    d1.prepare("SELECT role, status, name, email FROM users WHERE id = ?1").bind(props.userId),
    d1.prepare("SELECT scope FROM user_scopes WHERE user_id = ?1").bind(props.userId),
  ]);
  const row = (member?.results as MemberRow[] | undefined)?.[0];
  if (!row || row.status !== "active") return null;
  const held = new Set(((scopes?.results ?? []) as { scope: string }[]).map((entry) => entry.scope));
  const admin = row.role === "admin";
  return {
    ...props,
    role: admin && props.role === "admin" ? "admin" : "staff",
    scopes: admin ? [...props.scopes] : props.scopes.filter((scope) => held.has(scope)),
    name: row.name ?? props.name,
    email: row.email,
  };
}
