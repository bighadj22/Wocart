/**
 * Users Queries
 *
 * Read functions + API-key rotation. Cache-invalidating writes
 * (createUser, updateUser, grantScope, revokeScope) live in
 * cod-server so they can invoke the scope cache.
 */

import { and, asc, eq, getTableColumns, like, or, sql } from "drizzle-orm";
import { users } from "../db/schema";
import type { AppDb } from "../db/client";

export interface UserFilters {
  role?: "admin" | "staff";
  status?: "active" | "inactive";
  search?: string;
  limit?: number;
  offset?: number;
}

/** The permissions given to the member of the row, as a JSON list. */
const heldScopes = sql<string>`(select json_group_array(held.scope) from (select s.scope from user_scopes s where s.user_id = users.id order by s.scope) held)`;

/**
 * A member as any response may show them: every permission for an admin, and
 * never the API key, which only rotateApiKey() reveals, once.
 */
function withScopes<T extends { apiKey: string | null; role: "admin" | "staff"; held: string }>({ apiKey: _, held, ...user }: T) {
  return { ...user, scopes: user.role === "admin" ? ["*"] : (JSON.parse(held) as string[]) };
}

/** The members, oldest first: a fixed order, so reading page after page meets each one once. */
export async function getAllUsers(db: AppDb, filters?: UserFilters) {
  const conditions = [];

  if (filters?.role) {
    conditions.push(eq(users.role, filters.role));
  }

  if (filters?.status) {
    conditions.push(eq(users.status, filters.status));
  }

  if (filters?.search) {
    conditions.push(
      or(
        like(users.name, `%${filters.search}%`),
        like(users.email, `%${filters.search}%`),
      ),
    );
  }

  const rows = await db
    .select({ ...getTableColumns(users), held: heldScopes })
    .from(users)
    .where(and(...conditions))
    .orderBy(asc(users.createdAt), asc(users.id))
    .limit(filters?.limit || 50)
    .offset(filters?.offset || 0)
    .all();
  return rows.map(withScopes);
}

export async function getUserById(db: AppDb, userId: string) {
  const row = await db
    .select({ ...getTableColumns(users), held: heldScopes })
    .from(users)
    .where(eq(users.id, userId))
    .get();
  return row ? withScopes(row) : null;
}

/**
 * Rotate (regenerate) the API key for a user.
 * Returns the new raw key — store it securely, it will not be retrievable again.
 */
export async function rotateApiKey(
  db: AppDb,
  userId: string,
): Promise<{ apiKey: string }> {
  const apiKey = `cod_${crypto.randomUUID().replace(/-/g, "")}`;

  await db
    .update(users)
    .set({ apiKey, updatedAt: new Date() })
    .where(eq(users.id, userId));

  return { apiKey };
}
