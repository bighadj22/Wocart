/**
 * An extension's own data (experimental): the collections its passport
 * declares, the fields it searches each by, and what `ctx.storage` offers.
 * Documents are kept in the store's database, bound to the extension's key;
 * no other extension reaches them.
 */
export declare const STORAGE_LIMITS: {
    readonly collections: 16;
    readonly indexesPerCollection: 8;
    readonly fieldsPerIndex: 4;
    readonly pageSize: 100;
    readonly batch: 100;
    readonly documentBytes: 262144;
};
/** Fields every document has without declaring them, each with the platform's own index. */
export declare const BUILT_IN_FIELDS: readonly ["id", "createdAt", "updatedAt"];
export type BuiltInField = (typeof BUILT_IN_FIELDS)[number];
export declare const COLLECTION: RegExp;
export declare const FIELD: RegExp;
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
export declare const fieldsOf: (index: IndexDeclaration) => readonly string[];
/** Every reason a passport's `storage` is refused; empty when it is accepted. */
export declare function checkStorageDeclaration(storage: unknown): string[];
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
    orderBy?: {
        field: string;
        direction?: "asc" | "desc";
    };
    /** 1 to 100; 50 when not given. */
    limit?: number;
    cursor?: string | null;
}
export interface Page<T> {
    items: StoredDocument<T>[];
    /** Pass it back for the next page; null on the last one. */
    cursor: string | null;
}
export interface Change {
    where?: Where;
    set?: Readonly<Record<string, unknown>>;
    add?: Readonly<Record<string, number>>;
}
export type Swap<T> = {
    ok: true;
    document: StoredDocument<T>;
} | {
    ok: false;
    current: StoredDocument<T> | null;
};
export interface ExtensionCollection<T> {
    get(id: string): Promise<StoredDocument<T> | null>;
    getMany(ids: readonly string[]): Promise<Map<string, StoredDocument<T>>>;
    /** Creates or replaces the document, whatever its revision. */
    put(id: string, data: T): Promise<StoredDocument<T>>;
    putMany(items: readonly {
        id: string;
        data: T;
    }[]): Promise<StoredDocument<T>[]>;
    /** Writes only if the document is still at `expectedRevision`; `null`: only if there is none yet. */
    compareAndSet(id: string, expectedRevision: string | null, data: T): Promise<Swap<T>>;
    delete(id: string): Promise<boolean>;
    compareAndDelete(id: string, expectedRevision: string): Promise<boolean>;
    /**
     * Changes fields in place, in one write, only if the document still matches
     * `where`: `set` writes values, `add` adds whole numbers (negative to take
     * away) to whole-number fields, a missing one counting as 0. No index is
     * needed: the document is found by its id.
     */
    updateIf(id: string, change: Change): Promise<Swap<T>>;
    deleteMany(ids: readonly string[]): Promise<number>;
    /** Searches by a declared index (or `id`, `createdAt`, `updatedAt`), a page at a time. */
    query(query?: Query): Promise<Page<T>>;
    count(where?: Where): Promise<number>;
}
export interface ExtensionStorage {
    /** One of the collections the passport declares; any other is refused. */
    collection<T = Record<string, unknown>>(name: string): ExtensionCollection<T>;
}
