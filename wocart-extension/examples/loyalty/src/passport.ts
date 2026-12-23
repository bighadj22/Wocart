import { defineExtension } from "@wocart/extension";

export const passport = defineExtension({
  key: "loyalty",
  name: "Loyalty points",
  version: "0.1.0",
  publisher: "Wocart",
  platform: ">=10.12.0 <11.0.0",
  about: {
    ar: "نقاط عن كل طلب وصل إلى صاحبه، يستعملها الزبون لاحقًا كهدية",
    en: "Points for every delivered order, which the customer turns into a reward",
    fr: "Des points pour chaque commande livrée, que le client échange contre un cadeau",
  },
  permissions: {
    view: { ar: "رؤية نقاط الزبائن", en: "See customers' points", fr: "Voir les points des clients" },
    manage: { ar: "إضافة النقاط واستعمالها", en: "Give points and use them", fr: "Donner et utiliser des points" },
  },
  scopes: ["orders:read", "customers:read"],
  settings: {
    dinarsPerPoint: {
      type: "number", integer: true, min: 1, max: 100_000, default: 100,
      label: { ar: "كم دينارًا لكل نقطة", en: "Dinars for one point", fr: "Dinars pour un point" },
      hint: { ar: "من ثمن المنتجات التي استلمها الزبون، دون التوصيل. يطبَّق على الطلبات القادمة.", en: "Of the goods the customer kept, without delivery. It applies to the next orders.", fr: "Du prix des produits gardés par le client, sans la livraison. S'applique aux prochaines commandes." },
    },
    rewardPoints: { type: "number", integer: true, min: 1, max: 1_000_000, default: 100, label: { ar: "النقاط اللازمة للهدية", en: "Points for a reward", fr: "Points pour un cadeau" } },
    reward: {
      type: "text", maxLength: 120,
      label: { ar: "الهدية", en: "The reward", fr: "Le cadeau" },
      hint: { ar: "كما يقرؤها الزبون، مثل: توصيل مجاني. اكتبها بلغة زبائنك.", en: "As the shopper reads it, such as: free delivery. Write it in your shoppers' language.", fr: "Comme le client le lit, par exemple : livraison gratuite. Dans la langue de vos clients." },
    },
  },
  storage: { customers: { indexes: ["points"] } },
});

/** One change of a customer's points. An order's entry carries the order's id, so an order counts once. */
export interface Entry {
  id: string;
  kind: "order" | "given" | "used";
  /** Added; negative when used. */
  points: number;
  at: string;
  /** The order's number. */
  order?: string;
  /** The dinars a point cost when the order was delivered: a return is counted at the same rate. */
  per?: number;
  /** The member who gave or used them. */
  by?: string;
  note?: string;
}

/** Kept under the customer's id: everything about their points in one document, so every change is one write. */
export interface Account {
  points: number;
  /** The newest last. */
  entries: Entry[];
  /** The points of the entries too old to be listed. */
  earlier: number;
}
