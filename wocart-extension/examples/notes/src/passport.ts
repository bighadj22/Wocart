import { defineExtension } from "@wocart/extension";

export const passport = defineExtension({
  key: "notes",
  name: "Notes",
  version: "0.1.0",
  publisher: "Wocart",
  platform: ">=10.3.0 <11.0.0",
  about: { ar: "ملاحظات الفريق داخل المتجر", en: "The team's notes, kept in the store", fr: "Les notes de l'équipe, gardées dans la boutique" },
  permissions: {
    view: { ar: "رؤية الملاحظات", en: "See notes", fr: "Voir les notes" },
    write: { ar: "كتابة الملاحظات", en: "Write notes", fr: "Écrire des notes" },
  },
  storage: { notes: { indexes: ["pinned"] } },
});

export interface Note {
  text: string;
  pinned: boolean;
}
