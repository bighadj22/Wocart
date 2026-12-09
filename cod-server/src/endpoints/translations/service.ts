/**
 * A resource's translations, read and written: one place for the dashboard's
 * routes and the AI agents' tools, so both refuse the same patches.
 */
import type { AppDb } from "@/db";
import { ValidationError } from "@/lib/errors/classes";
import { ERROR_CODES } from "../../../../cod-shared/errors/codes";
import type { StoreLocale } from "../../../../cod-shared/i18n/locales";
import {
  OPTION_KEY_PREFIX,
  indistinctOptions,
  parseVariantOptions,
  sourceDigest,
  translatableSources,
  translationView,
  type TranslatableResource,
} from "../../../../cod-shared/i18n/translations";
import type { MediaDelivery } from "../../../../cod-shared/media/delivery";
import { storedRichText, toServedHtml } from "../../../../cod-shared/media/rich-text";
import { isBlankRichText } from "../../../../cod-shared/lib/rich-text";
import { listStoreLocales } from "../../../../cod-shared/queries/stores";
import { listResourceTranslations, writeTranslations } from "../../../../cod-shared/queries/translations";
import { storeLanguages } from "../../../../cod-shared/stores/settings";

export type TranslatedRecord = { id: string } & Record<string, unknown>;
export type TranslationStore = { id: string; lang: StoreLocale };

/** The source fields, every language's translations (rich text with its images' URLs) and the languages it can be translated into. */
export async function readTranslations(db: AppDb, delivery: MediaDelivery, resource: TranslatableResource, record: TranslatedRecord, store: TranslationStore) {
  const [rows, localeRows] = await Promise.all([listResourceTranslations(db, resource, record.id), listStoreLocales(db, store.id)]);
  const view = await translationView(resource, record, rows);
  for (const { key, field } of translatableSources(resource, record)) {
    if (field.kind !== "html") continue;
    const source = view.source[key];
    if (source) view.source[key] = toServedHtml(source, delivery);
    for (const fields of Object.values(view.translations)) {
      const translated = fields?.[key];
      if (translated) translated.value = toServedHtml(translated.value, delivery);
    }
  }
  const targetLocales = storeLanguages(store.lang, localeRows)
    .filter((language) => !language.primary)
    .map(({ locale, published }) => ({ locale, published }));
  return { resource, id: record.id, sourceLocale: store.lang, targetLocales, ...view };
}

/** A JSON Merge Patch of one language: a string sets a field, `null` removes its translation. Throws a ValidationError naming what to send instead. */
export async function patchTranslations(
  db: AppDb,
  delivery: MediaDelivery,
  target: { resource: TranslatableResource; label: string; record: TranslatedRecord; store: TranslationStore },
  locale: StoreLocale,
  values: Record<string, string | null | undefined>,
) {
  const { resource, label, record, store } = target;
  const languages = storeLanguages(store.lang, await listStoreLocales(db, store.id));
  if (locale === store.lang) {
    throw new ValidationError(`${locale} is the store's primary language — edit the ${label.toLowerCase()} itself`, ERROR_CODES.VALIDATION_FAILED);
  }
  if (!languages.some((language) => language.locale === locale)) {
    throw new ValidationError(`Add ${locale} to the store's languages before translating into it`, ERROR_CODES.VALIDATION_FAILED);
  }
  const sources = new Map(translatableSources(resource, record).map((field) => [field.key, field]));
  const set: { key: string; value: string; sourceDigest: string }[] = [];
  const remove: string[] = [];
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) continue;
    const field = sources.get(key);
    if (!field && !(value === null && key.startsWith(OPTION_KEY_PREFIX))) {
      throw new ValidationError(`${key} is not a translatable field of this ${label.toLowerCase()}`, ERROR_CODES.VALIDATION_FAILED, { field: key });
    }
    if (value === null || (field?.field.kind === "html" && isBlankRichText(value))) {
      remove.push(key);
      continue;
    }
    if (!field!.source) {
      throw new ValidationError(`The ${label.toLowerCase()} has no ${key} to translate — write it in the primary language first`, ERROR_CODES.VALIDATION_FAILED, { field: key });
    }
    const stored = field!.field.kind === "html" ? await storedRichText(value, delivery) : value;
    set.push({ key, value: stored, sourceDigest: await sourceDigest(field!.source) });
  }
  const options = parseVariantOptions(record.variantOptions);
  if (options.length > 0 && set.length + remove.length > 0) {
    const merged: Record<string, string> = {};
    for (const row of await listResourceTranslations(db, resource, record.id)) {
      if (row.locale === locale) merged[row.key] = row.value;
    }
    for (const key of remove) delete merged[key];
    for (const { key, value } of set) merged[key] = value;
    const [indistinct] = indistinctOptions(options, merged);
    if (indistinct !== undefined) {
      throw new ValidationError(
        indistinct === null
          ? "Two options would read the same in this language — give each its own name"
          : `Two values of "${indistinct}" would read the same in this language — give each its own text`,
        ERROR_CODES.VALIDATION_FAILED,
        { option: indistinct },
      );
    }
  }
  await writeTranslations(db, { resource, resourceId: record.id, locale }, { set, remove });
}
