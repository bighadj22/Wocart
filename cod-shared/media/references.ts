/**
 * Every place stored data can show a file, in one place: a missed one means
 * a shown file gets deleted by a release. Columns hold Media
 * Keys; rich text holds `media:<key>`; JSON holds keys too — an `image`
 * field's `{ key }` in a page document or a theme setting, live, in a draft
 * not yet published, or in a publication kept as a restore point (ADR 0010),
 * and the WhatsApp button's avatar; an extension keeps keys in its own
 * documents. A `text` source is searched, so a key is protected wherever in
 * the value it sits; a `key` source holds the key alone. Each says where in
 * the store it is, for a merchant asking what shows an image. A new column or
 * document that can show a file must be added here.
 */
import { getTableName, sql, type Column, type SQL } from "drizzle-orm";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import type { StoreDb } from "../db/client";
import {
  extensionData,
  landingPageImages,
  landingPages,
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
  themeDrafts,
  themePublications,
  translations,
  users,
} from "../db/schema";
import { LANDING_DOCUMENT_PREFIX } from "../queries/page-document-surface";
import { MEDIA_FOLDERS } from "./keys";
import type { MediaPlace, MediaUse } from "./model";

export interface MediaReference {
  table: SQLiteTable;
  column: Column;
  holds: "key" | "text";
  /** Which of the store's things the row is: its kind, and its id and title when it has them. */
  at: { place: MediaPlace | SQL; id?: Column | SQL; title?: Column | SQL };
}

const place = (name: MediaPlace) => sql.raw(`'${name}'`);
const productTitle = (id: Column) => sql`(select ${products.name} from ${products} where ${products.id} = ${id})`;
const categoryTitle = (id: Column) => sql`(select ${productCategories.name} from ${productCategories} where ${productCategories.id} = ${id})`;
const landingTitle = (id: Column | SQL) => sql`(select ${landingPages.name} from ${landingPages} where ${landingPages.id} = ${id})`;

const translated = translations.resourceType;
/** A document is a landing page's own (`lp:<id>`) or the theme's. */
const ofLanding = sql`${pageDocuments.surface} like ${sql.raw(`'${LANDING_DOCUMENT_PREFIX}%'`)}`;
const landingId = sql`substr(${pageDocuments.surface}, ${sql.raw(String(LANDING_DOCUMENT_PREFIX.length + 1))})`;

export const MEDIA_REFERENCES: readonly MediaReference[] = [
  { table: productImages, column: productImages.mediaKey, holds: "key", at: { place: "product", id: productImages.productId, title: productTitle(productImages.productId) } },
  { table: landingPageImages, column: landingPageImages.mediaKey, holds: "key", at: { place: "landingPage", id: landingPageImages.landingPageId, title: landingTitle(landingPageImages.landingPageId) } },
  { table: productCategories, column: productCategories.imageKey, holds: "key", at: { place: "category", id: productCategories.id, title: productCategories.name } },
  { table: stores, column: stores.logoKey, holds: "key", at: { place: "logo" } },
  { table: stores, column: stores.ogImageKey, holds: "key", at: { place: "shareImage" } },
  { table: stores, column: stores.whatsappWidgetJson, holds: "text", at: { place: "whatsapp" } },
  { table: users, column: users.image, holds: "key", at: { place: "member", id: users.id, title: users.name } },
  { table: reviewMedia, column: reviewMedia.mediaKey, holds: "key", at: { place: "review" } },
  { table: reviewMedia, column: reviewMedia.thumbKey, holds: "key", at: { place: "review" } },
  { table: products, column: products.description, holds: "text", at: { place: "product", id: products.id, title: products.name } },
  {
    table: translations,
    column: translations.value,
    holds: "text",
    at: {
      place: sql`case ${translated} when 'product' then ${place("product")} when 'category' then ${place("category")} else ${place("other")} end`,
      id: sql`case when ${translated} in ('product', 'category') then ${translations.resourceId} end`,
      title: sql`case ${translated} when 'product' then ${productTitle(translations.resourceId)} when 'category' then ${categoryTitle(translations.resourceId)} end`,
    },
  },
  { table: storePageTranslations, column: storePageTranslations.bodyHtml, holds: "text", at: { place: "page", id: storePageTranslations.pageId, title: storePageTranslations.title } },
  {
    table: pageDocuments,
    column: pageDocuments.document,
    holds: "text",
    at: {
      place: sql`case when ${ofLanding} then ${place("landingPage")} else ${place("theme")} end`,
      id: sql`case when ${ofLanding} then ${landingId} end`,
      title: sql`case when ${ofLanding} then ${landingTitle(landingId)} end`,
    },
  },
  { table: storeContentOverrides, column: storeContentOverrides.value, holds: "text", at: { place: "theme" } },
  { table: storeThemeSettings, column: storeThemeSettings.values, holds: "text", at: { place: "theme" } },
  { table: themeDraftParts, column: themeDraftParts.value, holds: "text", at: { place: "themeDraft", id: themeDraftParts.draftId, title: sql`(select ${themeDrafts.name} from ${themeDrafts} where ${themeDrafts.id} = ${themeDraftParts.draftId})` } },
  { table: themePublications, column: themePublications.state, holds: "text", at: { place: "themeVersion" } },
  { table: extensionData, column: extensionData.data, holds: "text", at: { place: "extension", id: extensionData.extensionKey } },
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
    if (holds === "key") return { shows: sql`k.value in (select ${value} from ${from})` };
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

/** The most rows one source answers: an image used in more places than a merchant reads through is still one shown image. */
const USES_PER_SOURCE = 20;

/**
 * Where the store shows `key`, each place once, in the order of
 * `MEDIA_REFERENCES`; `more` when a source had more than it answers. One
 * statement, for one image a merchant opened: each source is read once.
 */
export async function usesOf(db: StoreDb, key: string): Promise<{ uses: MediaUse[]; more: boolean }> {
  const sources = MEDIA_REFERENCES.map(({ table, column, holds, at }) => {
    const shows = holds === "key" ? sql`${column} = wanted.key` : sql`instr(${column}, wanted.key) > 0`;
    const where = typeof at.place === "string" ? place(at.place) : at.place;
    const found = sql`select distinct ${where} as place, ${at.id ?? sql`null`} as id, ${at.title ?? sql`null`} as title from ${table}, wanted where ${shows} limit ${sql.raw(String(USES_PER_SOURCE + 1))}`;
    return sql`(select json_group_array(json_array(place, id, title)) from (${found}))`;
  });
  const [row] = await db.values<string[]>(sql`with wanted(key) as (select ${key}) select ${sql.join(sources, sql`, `)}`);
  const found = row!.map((source) => JSON.parse(source) as Array<[MediaPlace, string | null, string | null]>);
  const uses = new Map<string, MediaUse>();
  for (const [at, id, title] of found.flatMap((source) => source.slice(0, USES_PER_SOURCE))) {
    const known = `${at}|${id ?? ""}`;
    if (!uses.has(known)) uses.set(known, { place: at, id, title });
  }
  return { uses: [...uses.values()], more: found.some((source) => source.length > USES_PER_SOURCE) };
}
