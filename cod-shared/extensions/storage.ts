/**
 * An extension's own data (experimental): JSON documents in collections it
 * declares, kept in the platform's `extension_data` table (migration 0094).
 *
 * The platform binds every collection to the extension's key, so an extension
 * can never name another's data. It searches only by the fields it declared
 * an index for, a page at a time: no query scans the table. Every write gets a
 * new revision, so a writer that read a document can change it only if no one
 * else did since (`compareAndSet`).
 *
 * The extension's key and collection names reach SQL as literals, never as
 * parameters, so a query matches the partial index built for that collection;
 * both are checked against strict patterns first, here and in the passport.
 */

import { BUILT_IN_FIELDS, COLLECTION, FIELD, STORAGE_LIMITS, checkStorageDeclaration, fieldsOf, type BuiltInField, type CollectionDeclaration, type StorageDeclaration } from "./storage-declaration";

export { BUILT_IN_FIELDS, STORAGE_LIMITS, checkStorageDeclaration, type CollectionDeclaration, type IndexDeclaration, type StorageDeclaration } from "./storage-declaration";

const KEY = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

export type StorageErrorCode =
  | "UNDECLARED_COLLECTION"
  | "UNINDEXED_QUERY"
  | "INVALID_QUERY"
  | "INVALID_CURSOR"
  | "INVALID_ID"
  | "INVALID_DATA"
  | "TOO_LARGE"
  | "TOO_MANY"
  | "UNIQUE"
  | "INDEX_FAILED"
  | "INDEX_MISSING";

export class ExtensionStorageError extends Error {
  constructor(
    readonly code: StorageErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ExtensionStorageError";
  }
}

const fail = (code: StorageErrorCode, message: string): never => {
  throw new ExtensionStorageError(code, message);
};


/* ── Indexes ──────────────────────────────────────────────────────────────── */

const fieldExpression = (field: string): string => {
  if (!FIELD.test(field)) fail("INVALID_QUERY", `"${field}" is not a field name`);
  return `json_extract(data, '$.${field}')`;
};

const BUILT_IN_COLUMN: Record<BuiltInField, string> = { id: "id", createdAt: "created_at", updatedAt: "updated_at" };
const expressionOf = (field: string): string => (field in BUILT_IN_COLUMN ? BUILT_IN_COLUMN[field as BuiltInField] : fieldExpression(field));

function scope(key: string, collection: string): string {
  if (!KEY.test(key) || key.length < 2 || key.length > 32) fail("INVALID_QUERY", `"${key}" is not an extension key`);
  if (!COLLECTION.test(collection)) fail("INVALID_QUERY", `"${collection}" is not a collection name`);
  return `extension_key = '${key}' AND collection = '${collection}'`;
}

export interface PlannedIndex {
  name: string;
  extensionKey: string;
  collection: string;
  fields: readonly string[];
  unique: boolean;
}

async function indexName(key: string, collection: string, fields: readonly string[], unique: boolean): Promise<string> {
  const text = `${key}\n${collection}\n${unique ? "unique" : "index"}\n${fields.join(",")}`;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return `extidx_${[...digest.slice(0, 8)].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

/** The indexes an extension's declaration needs, each with its stable name. */
export async function plannedIndexes(key: string, storage: StorageDeclaration): Promise<PlannedIndex[]> {
  const planned: PlannedIndex[] = [];
  for (const [collection, declared] of Object.entries(storage)) {
    for (const [unique, list] of [[false, declared.indexes ?? []], [true, declared.unique ?? []]] as const) {
      for (const index of list) {
        const fields = fieldsOf(index);
        planned.push({ name: await indexName(key, collection, fields, unique), extensionKey: key, collection, fields, unique });
      }
    }
  }
  return planned;
}

/** The SQL that builds one planned index: a partial index on the collection's rows only. */
export function createIndexSql(index: PlannedIndex): string {
  const columns = [...index.fields.map(fieldExpression), ...(index.unique ? [] : ["id"])];
  return `CREATE ${index.unique ? "UNIQUE " : ""}INDEX IF NOT EXISTS ${index.name} ON extension_data (${columns.join(", ")}) WHERE ${scope(index.extensionKey, index.collection)}`;
}

/** An index no longer declared is dropped only once it has existed this long, so a store mid-deploy never drops what the new version just built. */
export const STALE_INDEX_MS = 60 * 60 * 1000;

export interface IndexSync {
  created: string[];
  dropped: string[];
  kept: string[];
}

/**
 * Builds the indexes an extension declares and drops the ones it no longer
 * declares. Idempotent: run again, it changes nothing. Dropping an index never
 * loses data. A unique index the stored documents break is refused, naming it.
 */
export async function syncExtensionIndexes(d1: D1Database, key: string, storage: StorageDeclaration, now: () => Date = () => new Date()): Promise<IndexSync> {
  const problems = checkStorageDeclaration(storage);
  if (problems.length > 0) fail("INVALID_QUERY", `Extension "${key}": ${problems.join("; ")}`);
  scope(key, "x");
  const planned = await plannedIndexes(key, storage);
  const wanted = new Set(planned.map((index) => index.name));
  const { results: existing } = await d1
    .prepare("SELECT name, created_at AS createdAt FROM extension_indexes WHERE extension_key = ?1")
    .bind(key)
    .all<{ name: string; createdAt: string }>();
  const known = new Set(existing.map((row) => row.name));
  const created: string[] = [];
  for (const index of planned.filter((index) => !known.has(index.name))) {
    try {
      await d1.batch([
        d1.prepare(createIndexSql(index)),
        d1
          .prepare("INSERT OR IGNORE INTO extension_indexes (name, extension_key, collection, fields, is_unique, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)")
          .bind(index.name, key, index.collection, JSON.stringify(index.fields), index.unique ? 1 : 0, now().toISOString()),
      ]);
    } catch (error) {
      const what = `${index.unique ? "unique index" : "index"} [${index.fields.join(", ")}] on "${index.collection}"`;
      const detail = /UNIQUE/i.test(String(error)) ? "documents already stored share a value it must keep unique" : String(error instanceof Error ? error.message : error);
      fail("INDEX_FAILED", `Extension "${key}": its ${what} could not be built: ${detail}`);
    }
    created.push(index.name);
  }
  const cutoff = now().getTime() - STALE_INDEX_MS;
  const stale = existing.filter((row) => !wanted.has(row.name) && Date.parse(row.createdAt) <= cutoff);
  for (const { name } of stale) {
    await d1.batch([d1.prepare(`DROP INDEX IF EXISTS ${checkedIndexName(name)}`), d1.prepare("DELETE FROM extension_indexes WHERE name = ?1").bind(name)]);
  }
  const dropped = stale.map((row) => row.name);
  return { created, dropped, kept: [...wanted].filter((name) => !created.includes(name)) };
}

const INDEX_NAME = /^extidx_[0-9a-f]{16}$/;
function checkedIndexName(name: string): string {
  if (!INDEX_NAME.test(name)) fail("INVALID_QUERY", `"${name}" is not an index the platform made`);
  return name;
}

/* ── Documents ────────────────────────────────────────────────────────────── */

export interface StoredDocument<T> {
  id: string;
  data: T;
  revision: string;
  createdAt: string;
  updatedAt: string;
}

export type Scalar = string | number | boolean | null;
export interface Range {
  gt?: string | number;
  gte?: string | number;
  lt?: string | number;
  lte?: string | number;
}
export type Where = Readonly<Record<string, Scalar | Range>>;

export interface Query {
  where?: Where;
  orderBy?: { field: string; direction?: "asc" | "desc" };
  /** 1 to 100; 50 when not given. */
  limit?: number;
  cursor?: string | null;
}

export interface Page<T> {
  items: StoredDocument<T>[];
  /** Pass it back for the next page; null on the last one. */
  cursor: string | null;
}

export type Swap<T> = { ok: true; document: StoredDocument<T> } | { ok: false; current: StoredDocument<T> | null };

export interface ExtensionCollection<T> {
  get(id: string): Promise<StoredDocument<T> | null>;
  getMany(ids: readonly string[]): Promise<Map<string, StoredDocument<T>>>;
  /** Creates or replaces the document, whatever its revision. */
  put(id: string, data: T): Promise<StoredDocument<T>>;
  putMany(items: readonly { id: string; data: T }[]): Promise<StoredDocument<T>[]>;
  /** Writes only if the document is still at `expectedRevision`; `null`: only if there is none yet. */
  compareAndSet(id: string, expectedRevision: string | null, data: T): Promise<Swap<T>>;
  delete(id: string): Promise<boolean>;
  compareAndDelete(id: string, expectedRevision: string): Promise<boolean>;
  deleteMany(ids: readonly string[]): Promise<number>;
  query(query?: Query): Promise<Page<T>>;
  count(where?: Where): Promise<number>;
}

export interface ExtensionStorage {
  collection<T = Record<string, unknown>>(name: string): ExtensionCollection<T>;
}

interface Row {
  id: string;
  data: string;
  revision: string;
  createdAt: string;
  updatedAt: string;
}

const COLUMNS = "id, data, revision, created_at AS createdAt, updated_at AS updatedAt";
const ID = /^[^\u0000-\u001f\u007f]{1,128}$/;

function checkId(id: unknown): string {
  if (typeof id !== "string" || !ID.test(id)) fail("INVALID_ID", "An id is 1 to 128 characters, none of them control characters");
  return id as string;
}

function serialize(data: unknown): string {
  if (!data || typeof data !== "object" || Array.isArray(data) || Object.getPrototypeOf(data) !== Object.prototype) {
    fail("INVALID_DATA", "A document is a plain JSON object");
  }
  let text: string;
  try {
    text = JSON.stringify(data);
  } catch {
    return fail("INVALID_DATA", "A document must be JSON: no cycles, no BigInt");
  }
  if (text.length > STORAGE_LIMITS.documentBytes) fail("TOO_LARGE", `A document is at most ${STORAGE_LIMITS.documentBytes} characters as JSON; this one is ${text.length}`);
  return text;
}

const document = <T>(row: Row): StoredDocument<T> => ({ id: row.id, data: JSON.parse(row.data) as T, revision: row.revision, createdAt: row.createdAt, updatedAt: row.updatedAt });

function checkBatch(count: number, what: string): void {
  if (count > STORAGE_LIMITS.batch) fail("TOO_MANY", `At most ${STORAGE_LIMITS.batch} ${what} at once; split the list`);
}

const isRange = (value: unknown): value is Range => !!value && typeof value === "object" && !Array.isArray(value);
const RANGE_OPERATORS: Record<keyof Range, string> = { gt: ">", gte: ">=", lt: "<", lte: "<=" };

const bindable = (value: Scalar): string | number | null => (typeof value === "boolean" ? (value ? 1 : 0) : value);

/** An index a query may run on: one the extension declared, or one of the platform's own. */
interface Candidate {
  fields: readonly string[];
  unique: boolean;
  builtIn?: string;
}

const BUILT_IN_INDEXES: Candidate[] = [
  { fields: ["id"], unique: true, builtIn: "sqlite_autoindex_extension_data_1" },
  { fields: ["createdAt"], unique: false, builtIn: "extension_data_created_idx" },
  { fields: ["updatedAt"], unique: false, builtIn: "extension_data_updated_idx" },
];

const declaredCandidates = (declared: CollectionDeclaration): Candidate[] => [
  ...(declared.indexes ?? []).map((index) => ({ fields: fieldsOf(index), unique: false })),
  ...(declared.unique ?? []).map((index) => ({ fields: fieldsOf(index), unique: true })),
];

interface Plan {
  conditions: string[];
  binds: (string | number | null)[];
  order: string;
  direction: "asc" | "desc";
  index: Candidate;
}

/** Where a query may go: equality on an index's leading fields, then at most one range or sort on the next. */
function plan(indexes: readonly Candidate[], where: Where, orderBy: Query["orderBy"]): Plan {
  const equal: [string, Scalar][] = [];
  const ranged: [string, Range][] = [];
  for (const [field, value] of Object.entries(where)) {
    if (!FIELD.test(field)) fail("INVALID_QUERY", `"${field}" is not a field name`);
    if (isRange(value)) {
      const operators = Object.keys(value);
      if (operators.length === 0 || operators.some((operator) => !(operator in RANGE_OPERATORS))) fail("INVALID_QUERY", `"${field}": a range uses gt, gte, lt and lte`);
      for (const bound of Object.values(value)) if (typeof bound !== "string" && typeof bound !== "number") fail("INVALID_QUERY", `"${field}": a range bound is a string or a number`);
      ranged.push([field, value]);
    } else if (value === null || ["string", "number", "boolean"].includes(typeof value)) {
      equal.push([field, value as Scalar]);
    } else {
      fail("INVALID_QUERY", `"${field}": search for a string, a number, a boolean, null or a range`);
    }
  }
  if (ranged.length > 1) fail("INVALID_QUERY", "A query has at most one range");
  const direction = orderBy?.direction ?? "asc";
  if (direction !== "asc" && direction !== "desc") fail("INVALID_QUERY", "A direction is asc or desc");
  if (orderBy && (typeof orderBy.field !== "string" || !FIELD.test(orderBy.field))) fail("INVALID_QUERY", `"${String(orderBy.field)}" is not a field name`);
  const next = ranged[0]?.[0] ?? orderBy?.field;
  if (ranged[0] && orderBy && orderBy.field !== ranged[0][0]) fail("UNINDEXED_QUERY", `A query with a range on "${ranged[0][0]}" is sorted by it`);
  const equalFields = new Set(equal.map(([field]) => field));
  const fits = ({ fields }: Candidate) =>
    fields.length >= equalFields.size &&
    fields.slice(0, equalFields.size).every((field) => equalFields.has(field)) &&
    (next === undefined || fields[equalFields.size] === next || (next === "id" && fields.length === equalFields.size));
  const candidates: readonly Candidate[] = [...(equalFields.size === 0 ? BUILT_IN_INDEXES : []), ...indexes];
  const chosen = candidates.find(fits);
  if (!chosen) {
    const asked = [...equalFields, ...(next ? [next] : [])];
    fail("UNINDEXED_QUERY", `No declared index searches by [${asked.join(", ")}]: declare one whose fields start with ${[...equalFields].map((field) => `"${field}"`).join(", ") || "nothing"}${next ? ` followed by "${next}"` : ""}`);
  }
  const order = next ?? (chosen!.fields.length > equalFields.size ? chosen!.fields[equalFields.size]! : "id");
  const conditions: string[] = [];
  const binds: (string | number | null)[] = [];
  for (const [field, value] of equal) {
    if (value === null) conditions.push(`${expressionOf(field)} IS NULL`);
    else {
      binds.push(bindable(value));
      conditions.push(`${expressionOf(field)} = ?${binds.length}`);
    }
  }
  for (const [field, range] of ranged) {
    for (const [operator, bound] of Object.entries(range) as [keyof Range, string | number][]) {
      binds.push(bound);
      conditions.push(`${expressionOf(field)} ${RANGE_OPERATORS[operator]} ?${binds.length}`);
    }
  }
  return { conditions, binds, order, direction, index: chosen! };
}

interface Cursor {
  o: string;
  d: "asc" | "desc";
  v: string | number | null;
  i: string;
}

const encodeCursor = (cursor: Cursor): string => btoa(JSON.stringify(cursor)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

function decodeCursor(text: string, order: string, direction: "asc" | "desc"): Cursor {
  let cursor: Cursor;
  try {
    cursor = JSON.parse(atob(text.replace(/-/g, "+").replace(/_/g, "/"))) as Cursor;
  } catch {
    return fail("INVALID_CURSOR", "This cursor is not one a query returned");
  }
  if (!cursor || typeof cursor !== "object" || typeof cursor.i !== "string" || !("v" in cursor) || (cursor.v !== null && !["string", "number"].includes(typeof cursor.v))) {
    fail("INVALID_CURSOR", "This cursor is not one a query returned");
  }
  if (cursor.o !== order || cursor.d !== direction) fail("INVALID_CURSOR", "This cursor belongs to a query sorted another way");
  return cursor;
}

/** Rows after the cursor in (order, id) order; SQLite sorts NULL first, so a NULL position is handled apart. */
function after(expression: string, direction: "asc" | "desc", cursor: Cursor, binds: (string | number | null)[]): string {
  binds.push(cursor.i);
  const id = `?${binds.length}`;
  const beyond = direction === "asc" ? ">" : "<";
  if (expression === "id") return `id ${beyond} ${id}`;
  if (cursor.v === null) return direction === "asc" ? `((${expression} IS NULL AND id > ${id}) OR ${expression} IS NOT NULL)` : `(${expression} IS NULL AND id < ${id})`;
  binds.push(cursor.v);
  const value = `?${binds.length}`;
  const tie = `(${expression} = ${value} AND id ${beyond} ${id})`;
  return direction === "asc" ? `(${expression} > ${value} OR ${tie})` : `(${expression} < ${value} OR ${tie} OR ${expression} IS NULL)`;
}

/** The index a query names (`INDEXED BY`): SQLite then uses it or refuses the query, never scans the table. */
async function indexedBy(key: string, collection: string, index: Candidate): Promise<string> {
  return index.builtIn ?? (await indexName(key, collection, index.fields, index.unique));
}

interface Statement {
  sql: string;
  binds: (string | number | null)[];
  order: string;
  direction: "asc" | "desc";
  positioned: boolean;
}

async function selectStatement(key: string, collection: string, indexes: readonly Candidate[], query: Query, limit: number): Promise<Statement> {
  const { conditions, binds, order, direction, index } = plan(indexes, query.where ?? {}, query.orderBy);
  const expression = expressionOf(order);
  if (query.cursor) conditions.push(after(expression, direction, decodeCursor(query.cursor, order, direction), binds));
  const sort = direction === "asc" ? "ASC" : "DESC";
  const orderBy = expression === "id" ? `id ${sort}` : `${expression} ${sort}, id ${sort}`;
  const positioned = expression !== "id";
  const sql = `SELECT ${COLUMNS}${positioned ? `, ${expression} AS position` : ""} FROM extension_data INDEXED BY ${await indexedBy(key, collection, index)} WHERE ${[scope(key, collection), ...conditions].join(" AND ")} ORDER BY ${orderBy} LIMIT ${limit + 1}`;
  return { sql, binds, order, direction, positioned };
}

async function countStatement(key: string, collection: string, indexes: readonly Candidate[], where: Where): Promise<{ sql: string; binds: (string | number | null)[] }> {
  const { conditions, binds, index } = plan(indexes, where, undefined);
  return { sql: `SELECT COUNT(*) AS total FROM extension_data INDEXED BY ${await indexedBy(key, collection, index)} WHERE ${[scope(key, collection), ...conditions].join(" AND ")}`, binds };
}

const missingIndex = (key: string) => (error: unknown): never => {
  if (/no such index/i.test(String(error))) fail("INDEX_MISSING", `Extension "${key}": its indexes are not built yet; the platform builds them before the extension runs`);
  throw error;
};

/** The storage an extension's code is handed: its own collections, bound to its key. */
export function extensionStorage(d1: D1Database, key: string, storage: StorageDeclaration, now: () => Date = () => new Date()): ExtensionStorage {
  const problems = checkStorageDeclaration(storage);
  if (problems.length > 0) fail("INVALID_QUERY", `Extension "${key}": ${problems.join("; ")}`);
  scope(key, "x");
  return {
    collection<T>(name: string): ExtensionCollection<T> {
      const declared = Object.hasOwn(storage, name) ? storage[name] : undefined;
      if (!declared) return fail("UNDECLARED_COLLECTION", `Extension "${key}" declares no collection "${name}"`);
      const inScope = scope(key, name);
      const indexes = declaredCandidates(declared);
      const select = (condition: string) => `SELECT ${COLUMNS} FROM extension_data WHERE ${inScope} AND ${condition}`;
      const uniqueFailure = (error: unknown): never => {
        if (/UNIQUE constraint failed: index/i.test(String(error))) fail("UNIQUE", `A document of "${name}" already has this value where the collection keeps it unique`);
        throw error;
      };
      const write = (id: string, text: string, revision: string, at: string) =>
        d1
          .prepare(
            `INSERT INTO extension_data (extension_key, collection, id, data, revision, created_at, updated_at) VALUES ('${key}', '${name}', ?1, ?2, ?3, ?4, ?4)
             ON CONFLICT (extension_key, collection, id) DO UPDATE SET data = excluded.data, revision = excluded.revision, updated_at = excluded.updated_at
             RETURNING ${COLUMNS}`,
          )
          .bind(id, text, revision, at);
      const one = async (id: string) => (await d1.prepare(select("id = ?1")).bind(checkId(id)).first<Row>()) ?? null;

      const collection: ExtensionCollection<T> = {
        async get(id) {
          const row = await one(id);
          return row ? document<T>(row) : null;
        },
        async getMany(ids) {
          checkBatch(ids.length, "ids");
          const found = new Map<string, StoredDocument<T>>();
          if (ids.length === 0) return found;
          const list = [...new Set(ids.map(checkId))];
          const { results } = await d1
            .prepare(select(`id IN (${list.map((_, i) => `?${i + 1}`).join(", ")})`))
            .bind(...list)
            .all<Row>();
          for (const row of results) found.set(row.id, document<T>(row));
          return found;
        },
        async put(id, data) {
          const text = serialize(data);
          const row = await write(checkId(id), text, crypto.randomUUID(), now().toISOString()).first<Row>().catch(uniqueFailure);
          return document<T>(row!);
        },
        async putMany(items) {
          checkBatch(items.length, "documents");
          if (items.length === 0) return [];
          const at = now().toISOString();
          const statements = items.map(({ id, data }) => write(checkId(id), serialize(data), crypto.randomUUID(), at));
          const results = await d1.batch<Row>(statements).catch(uniqueFailure);
          return results.map((result) => document<T>(result.results[0]!));
        },
        async compareAndSet(id, expectedRevision, data) {
          const text = serialize(data);
          checkId(id);
          const at = now().toISOString();
          const revision = crypto.randomUUID();
          const row =
            expectedRevision === null
              ? await d1
                  .prepare(`INSERT INTO extension_data (extension_key, collection, id, data, revision, created_at, updated_at) VALUES ('${key}', '${name}', ?1, ?2, ?3, ?4, ?4) ON CONFLICT (extension_key, collection, id) DO NOTHING RETURNING ${COLUMNS}`)
                  .bind(id, text, revision, at)
                  .first<Row>()
                  .catch(uniqueFailure)
              : await d1
                  .prepare(`UPDATE extension_data SET data = ?1, revision = ?2, updated_at = ?3 WHERE ${inScope} AND id = ?4 AND revision = ?5 RETURNING ${COLUMNS}`)
                  .bind(text, revision, at, id, expectedRevision)
                  .first<Row>()
                  .catch(uniqueFailure);
          if (row) return { ok: true, document: document<T>(row) };
          const current = await one(id);
          return { ok: false, current: current ? document<T>(current) : null };
        },
        async delete(id) {
          const { meta } = await d1.prepare(`DELETE FROM extension_data WHERE ${inScope} AND id = ?1`).bind(checkId(id)).run();
          return meta.changes > 0;
        },
        async compareAndDelete(id, expectedRevision) {
          const { meta } = await d1.prepare(`DELETE FROM extension_data WHERE ${inScope} AND id = ?1 AND revision = ?2`).bind(checkId(id), expectedRevision).run();
          return meta.changes > 0;
        },
        async deleteMany(ids) {
          checkBatch(ids.length, "ids");
          if (ids.length === 0) return 0;
          const list = [...new Set(ids.map(checkId))];
          const { meta } = await d1
            .prepare(`DELETE FROM extension_data WHERE ${inScope} AND id IN (${list.map((_, i) => `?${i + 1}`).join(", ")})`)
            .bind(...list)
            .run();
          return meta.changes;
        },
        async query(query = {}) {
          const limit = query.limit ?? 50;
          if (!Number.isInteger(limit) || limit < 1 || limit > STORAGE_LIMITS.pageSize) fail("INVALID_QUERY", `A page holds 1 to ${STORAGE_LIMITS.pageSize} documents`);
          const { sql, binds, order, direction, positioned } = await selectStatement(key, name, indexes, query, limit);
          const { results } = await d1.prepare(sql).bind(...binds).all<Row & { position?: string | number | null }>().catch(missingIndex(key));
          const items = results.slice(0, limit);
          const last = items.at(-1);
          const more = results.length > limit && last;
          return {
            items: items.map((row) => document<T>(row)),
            cursor: more ? encodeCursor({ o: order, d: direction, v: positioned ? (last.position ?? null) : last.id, i: last.id }) : null,
          };
        },
        async count(where = {}) {
          const { sql, binds } = await countStatement(key, name, indexes, where);
          const row = await d1.prepare(sql).bind(...binds).first<{ total: number }>().catch(missingIndex(key));
          return row?.total ?? 0;
        },
      };
      return collection;
    },
  };
}

/** The SQL a query runs, for tests that read its plan. */
export async function querySqlForPlan(key: string, collection: string, declared: CollectionDeclaration, query: Pick<Query, "where" | "orderBy"> = {}): Promise<{ sql: string; binds: (string | number | null)[] }> {
  const { sql, binds } = await selectStatement(key, collection, declaredCandidates(declared), query, 50);
  return { sql, binds };
}
