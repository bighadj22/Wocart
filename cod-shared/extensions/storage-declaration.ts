/**
 * What an extension declares about its own data (experimental): its
 * collections and the fields it searches each by. The passport check reads
 * this module, so the dashboard and the browser never load the storage
 * engine (`./storage`).
 */

export const STORAGE_LIMITS = {
  collections: 16,
  indexesPerCollection: 8,
  fieldsPerIndex: 4,
  pageSize: 100,
  batch: 100,
  documentBytes: 262_144,
} as const;

/** Fields every document has without declaring them, each with the platform's own index. */
export const BUILT_IN_FIELDS = ["id", "createdAt", "updatedAt"] as const;
export type BuiltInField = (typeof BUILT_IN_FIELDS)[number];

export const COLLECTION = /^[a-z][a-z0-9_]{0,63}$/;
export const FIELD = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const RESERVED_FIELDS = new Set<string>([...BUILT_IN_FIELDS, "revision"]);

/** An index: one field, or up to four searched together, in order. */
export type IndexDeclaration = string | readonly string[];

export interface CollectionDeclaration {
  /** Fields searched or sorted by: each entry is one index. */
  readonly indexes?: readonly IndexDeclaration[];
  /** Fields no two documents of the collection may share: each entry is one unique index. */
  readonly unique?: readonly IndexDeclaration[];
}

/** An extension's collections, by name. */
export type StorageDeclaration = Readonly<Record<string, CollectionDeclaration>>;

export const fieldsOf = (index: IndexDeclaration): readonly string[] => (typeof index === "string" ? [index] : index);

/** Every reason a passport's `storage` is refused; empty when it is accepted. */
export function checkStorageDeclaration(storage: unknown): string[] {
  if (storage === undefined) return [];
  if (!storage || typeof storage !== "object" || Array.isArray(storage)) return ["its storage must name its collections"];
  const problems: string[] = [];
  const collections = Object.entries(storage as Record<string, unknown>);
  if (collections.length > STORAGE_LIMITS.collections) problems.push(`its storage declares ${collections.length} collections; at most ${STORAGE_LIMITS.collections}`);
  for (const [name, declared] of collections) {
    const where = `its collection "${name}"`;
    if (!COLLECTION.test(name)) problems.push(`${where} must be lowercase letters, digits and underscores, starting with a letter, at most 64`);
    if (!declared || typeof declared !== "object" || Array.isArray(declared)) {
      problems.push(`${where} must declare { indexes?, unique? }`);
      continue;
    }
    const unknown = Object.keys(declared).filter((field) => field !== "indexes" && field !== "unique");
    for (const field of unknown) problems.push(`${where} declares "${field}", which the platform does not know`);
    const { indexes = [], unique = [] } = declared as CollectionDeclaration;
    if (!Array.isArray(indexes) || !Array.isArray(unique)) {
      problems.push(`${where}: indexes and unique must be lists`);
      continue;
    }
    if (indexes.length + unique.length > STORAGE_LIMITS.indexesPerCollection) problems.push(`${where} declares ${indexes.length + unique.length} indexes; at most ${STORAGE_LIMITS.indexesPerCollection}`);
    const seen = new Set<string>();
    for (const [kind, list] of [["index", indexes], ["unique index", unique]] as const) {
      for (const index of list) {
        const fields = typeof index === "string" ? [index] : index;
        if (!Array.isArray(fields) || fields.length === 0 || fields.length > STORAGE_LIMITS.fieldsPerIndex) {
          problems.push(`${where}: an ${kind} must name 1 to ${STORAGE_LIMITS.fieldsPerIndex} fields`);
          continue;
        }
        for (const field of fields) {
          if (typeof field !== "string" || !FIELD.test(field)) problems.push(`${where}: field ${JSON.stringify(field)} must be letters, digits and underscores, starting with a letter, at most 64`);
          else if (RESERVED_FIELDS.has(field)) problems.push(`${where}: "${field}" is the platform's own field; it is searchable without an index`);
        }
        if (new Set(fields).size !== fields.length) problems.push(`${where}: an ${kind} names a field twice`);
        const signature = `${kind}:${fields.join(",")}`;
        if (seen.has(signature)) problems.push(`${where} declares the ${kind} [${fields.join(", ")}] twice`);
        seen.add(signature);
      }
    }
  }
  return problems;
}
