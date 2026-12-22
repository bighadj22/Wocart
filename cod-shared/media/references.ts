/**
 * Every place stored data can show a file, in one place: a missed one means
 * a shown file gets deleted by a release. Columns hold Media
 * Keys; rich text holds `media:<key>`; JSON holds keys too — an `image`
 * field's `{ key }` in a page document or a theme setting, live, in a draft
 * not yet published, or in a publication kept as a restore point (ADR 0010),
 * and the WhatsApp button's avatar; an extension keeps keys in its own
 * documents. A `text` source is searched, so a key is protected wherever in
 * the value it sits; a `key` source holds the key alone. A new column or
 * document that can show a file must be added here.
 */
import { getTableName, sql, type Column } from "drizzle-orm";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import type { StoreDb } from "../db/client";
import {
  extensionData,
  landingPageImages,
  pageDocuments,
  productCategories,
  productImages,
  products,
  reviewMedia,
  storeContentOverrides,
  storePageTranslations,
  storeThemeSettings,
  stores,
  themeDraftParts,
  themePublications,
  translations,
} from "../db/schema";
import { MEDIA_FOLDERS } from "./keys";

export interface MediaReference {
  table: SQLiteTable;
  column: Column;
  holds: "key" | "text";
}

export const MEDIA_REFERENCES: readonly MediaReference[] = [
  { table: productImages, column: productImages.mediaKey, holds: "key" },
  { table: landingPageImages, column: landingPageImages.mediaKey, holds: "key" },
  { table: productCategories, column: productCategories.imageKey, holds: "key" },
  { table: stores, column: stores.logoKey, holds: "key" },
  { table: stores, column: stores.ogImageKey, holds: "key" },
  { table: stores, column: stores.whatsappWidgetJson, holds: "text" },
  { table: reviewMedia, column: reviewMedia.mediaKey, holds: "key" },
  { table: reviewMedia, column: reviewMedia.thumbKey, holds: "key" },
  { table: products, column: products.description, holds: "text" },
  { table: translations, column: translations.value, holds: "text" },
  { table: storePageTranslations, column: storePageTranslations.bodyHtml, holds: "text" },
  { table: pageDocuments, column: pageDocuments.document, holds: "text" },
  { table: storeContentOverrides, column: storeContentOverrides.value, holds: "text" },
  { table: storeThemeSettings, column: storeThemeSettings.values, holds: "text" },
  { table: themeDraftParts, column: themeDraftParts.value, holds: "text" },
  { table: themePublications, column: themePublications.state, holds: "text" },
  { table: extensionData, column: extensionData.data, holds: "text" },
];

/** The references whose table this store has: the Cloud also reaches stores not yet migrated to the newest ones. */
async function referencesOf(db: StoreDb): Promise<MediaReference[]> {
  const tables = await db.values<[string]>(sql`select name from sqlite_master where type = 'table'`);
  const names = new Set(tables.map(([name]) => name));
  return MEDIA_REFERENCES.filter(({ table }) => names.has(getTableName(table)));
}

/**
 * The keys, among `keys`, that stored data still shows. What is not returned
 * is safe to delete. One statement that reads each source once, however many
 * keys there are: a `text` source is first narrowed to the values that name a
 * media folder, and only those are searched for each key.
 */
export async function shownKeys(db: StoreDb, keys: readonly string[]): Promise<Set<string>> {
  if (keys.length === 0) return new Set();
  const sources = (await referencesOf(db)).map(({ table, column, holds }, i) => {
    const from = sql.identifier(getTableName(table));
    const value = sql.identifier(column.name);
    if (holds === "key") return { shows: sql`k.value in (select ${value} from ${from} where ${value} is not null)` };
    const text = sql.identifier(`text_${i}`);
    const namesFolder = sql.join(
      MEDIA_FOLDERS.map((folder) => sql`instr(${value}, ${sql.raw(`'${folder}/'`)}) > 0`),
      sql` or `,
    );
    return {
      text: sql`${text} as materialized (select ${value} as value from ${from} where ${namesFolder})`,
      shows: sql`exists (select 1 from ${text} where instr(${text}.value, k.value) > 0)`,
    };
  });
  const texts = sources.flatMap(({ text }) => (text ? [text] : []));
  const rows = await db.values<[string]>(
    sql`with ${sql.join(texts, sql`, `)} select k.value from json_each(${JSON.stringify([...new Set(keys)])}) k where ${sql.join(sources.map(({ shows }) => shows), sql` or `)}`,
  );
  return new Set(rows.map(([key]) => key));
}
