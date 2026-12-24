import { defineExtension } from "@wocart/extension";

export const passport = defineExtension({
  key: "sheets-orders",
  name: "Orders in Google Sheets",
  version: "0.1.0",
  publisher: "Wocart",
  platform: ">=10.12.0 <11.0.0",
  about: {
    ar: "كل طلب سطر في ملف Google Sheets، يتغيّر مع حالته",
    en: "Every order as a line of a Google Sheets file, kept up to date",
    fr: "Chaque commande sur une ligne d'un fichier Google Sheets, tenue à jour",
  },
  permissions: { view: { ar: "رؤية حالة الربط مع Google Sheets", en: "See how the Google Sheets link is doing", fr: "Voir l'état du lien avec Google Sheets" } },
  scopes: ["orders:read"],
  hosts: ["oauth2.googleapis.com", "sheets.googleapis.com"],
  secrets: {
    SERVICE_ACCOUNT: {
      ar: "ملف مفتاح حساب خدمة Google (JSON) كاملًا. شارك ملف الجدول مع بريد هذا الحساب كمحرّر.",
      en: "The whole key file (JSON) of a Google service account. Share the sheet with that account's email, as an editor.",
      fr: "Le fichier de clé (JSON) complet d'un compte de service Google. Partagez la feuille avec l'e-mail de ce compte, en éditeur.",
    },
  },
  settings: {
    spreadsheet: {
      type: "text", maxLength: 300,
      label: { ar: "رابط ملف Google Sheets", en: "Link to the Google Sheets file", fr: "Lien du fichier Google Sheets" },
    },
    tab: {
      type: "text", maxLength: 100, default: "Orders",
      label: { ar: "اسم الورقة", en: "Name of the tab", fr: "Nom de l'onglet" },
      hint: { ar: "كما يظهر أسفل الملف. استعمل ورقة خاصة بالطلبات.", en: "As written at the bottom of the file. Keep a tab only for orders.", fr: "Comme écrit en bas du fichier. Gardez un onglet réservé aux commandes." },
    },
    from: {
      type: "choice", default: "new",
      label: { ar: "متى يُضاف الطلب", en: "When an order is added", fr: "Quand une commande est ajoutée" },
      options: [
        { value: "new", label: { ar: "فور وصوله", en: "As soon as it arrives", fr: "Dès qu'elle arrive" } },
        { value: "confirmed", label: { ar: "عند تأكيده", en: "Once it is confirmed", fr: "Une fois confirmée" } },
      ],
    },
    language: {
      type: "choice", default: "fr",
      label: { ar: "لغة الجدول", en: "The sheet's language", fr: "La langue de la feuille" },
      options: [
        { value: "ar", label: { ar: "العربية", en: "Arabic", fr: "Arabe" } },
        { value: "fr", label: { ar: "الفرنسية", en: "French", fr: "Français" } },
        { value: "en", label: { ar: "الإنجليزية", en: "English", fr: "Anglais" } },
      ],
    },
  },
  storage: { waiting: {} },
});

export type SheetLanguage = "ar" | "fr" | "en";
