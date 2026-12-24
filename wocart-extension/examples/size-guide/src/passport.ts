import { defineExtension } from "@wocart/extension";

export const passport = defineExtension({
  key: "size-guide",
  name: "Size guide",
  version: "0.1.0",
  publisher: "Wocart",
  platform: ">=10.12.0 <11.0.0",
  about: {
    ar: "جداول المقاسات في صفحات المنتجات، حتى يختار الزبون مقاسه بنفسه",
    en: "Size tables on your product pages, so shoppers pick the right size",
    fr: "Des tableaux de tailles sur vos pages produit, pour choisir la bonne taille",
  },
  permissions: {
    view: { ar: "رؤية جداول المقاسات", en: "See the size tables", fr: "Voir les tableaux de tailles" },
    edit: { ar: "كتابة جداول المقاسات", en: "Write the size tables", fr: "Écrire les tableaux de tailles" },
  },
  storage: { guides: {} },
});

/** Text in the store's languages; a shopper reads theirs, or one the merchant wrote. */
export type Words = Partial<Record<"ar" | "fr" | "en", string>>;

/** Kept under the tag of the products it is for, or `EVERY_PRODUCT`. */
export interface Guide {
  title: Words;
  tip: Words;
  head: string[];
  rows: string[][];
}
/** No tag reads like this one: tags hold no line of their own. */
export const EVERY_PRODUCT = "*";
