/**
 * What the theme says in a store that takes no cash on delivery (the
 * merchant's choice, `config.cashOnDelivery`): every order is paid online,
 * so nothing here may promise to pay on delivery. `words` stand in for the
 * theme's own words of the same key; `texts` for a text a section or a
 * preset ships. A merchant's own words are never changed.
 */
import { textSwapper, type TextSwap, type ThemeDefinition } from "@wocart/theme";
import { ar } from "./ar";
import { en } from "./en";
import { fr } from "./fr";
import type { StoreFrontContent } from "./types";

type Language = "ar" | "fr" | "en";
type Text = Readonly<Record<Language, string>>;

const ONLINE: Text = { ar: "الدفع عبر الإنترنت", fr: "Paiement en ligne", en: "Online payment" };

const words: Partial<Record<keyof StoreFrontContent, Text>> = {
  announcementText: { ar: "التوصيل متاح لجميع الولايات، والدفع عبر الإنترنت", fr: "Livraison dans toutes les wilayas, paiement en ligne", en: "Delivery Across Algeria, Online Payment" },
  footerAbout: { ar: "متجرك الموثوق عبر الإنترنت في الجزائر", fr: "Votre boutique en ligne de confiance en Algérie", en: "Your trusted online store in Algeria" },
  heroTitle: { ar: "تسوّق براحة، ونوصل إلى بابك", fr: "Achetez sereinement, on vous livre", en: "Shop with ease, we deliver to you" },
  heroSubtitle: { ar: "منتجات مختارة بعناية تصلك إلى أي ولاية. تطلب وتدفع عبر الإنترنت.", fr: "Des produits choisis avec soin, livrés dans toutes les wilayas. Vous commandez et payez en ligne.", en: "Carefully chosen products delivered to every wilaya. You order and pay online." },
  trust1Title: ONLINE,
  howItWorksSub: { ar: "ثلاث خطوات، من الطلب إلى باب بيتك", fr: "Trois étapes, de la commande à votre porte", en: "Three steps, from your order to your door" },
  howStep1Sub: { ar: "اسمك ورقم هاتفك وولايتك فقط، ثم تدفع عبر الإنترنت.", fr: "Votre nom, votre téléphone et votre wilaya, puis vous payez en ligne.", en: "Your name, phone and wilaya, and you pay online." },
  howStep3Title: { ar: "استلم طلبك", fr: "Recevez votre commande", en: "Receive your order" },
  howStep3Sub: { ar: "يصلك الطرد، وقد دفعته عند الطلب.", fr: "Le colis arrive, déjà payé.", en: "Your parcel arrives, already paid for." },
  feature1Title: ONLINE,
  feature1Sub: { ar: "في صفحة دفع آمنة", fr: "Sur une page sécurisée", en: "On a secure page" },
  orderCtaSubtext: ONLINE,
  payLabel: { ar: "الدفع", fr: "Paiement", en: "Payment" },
  payUnavailable: {
    ar: "الطلبات في هذا المتجر تُدفع عبر الإنترنت. أرسل طلبك من جديد، وتواصل معنا إن لم ينجح ذلك.",
    fr: "Ici, les commandes se paient en ligne. Renvoyez votre commande, et contactez-nous si cela ne passe toujours pas.",
    en: "Orders are paid online here. Send your order again, and contact us if it still doesn’t go through.",
  },
  payNoAnswer: { ar: "خدمة الدفع لا تستجيب. أعد المحاولة بعد لحظات.", fr: "Le paiement en ligne ne répond pas. Réessayez dans un instant.", en: "Online payment isn’t answering. Try again in a moment." },
  payWaitingText: { ar: "نحتفظ به لك حتى {time}. ادفع عبر الإنترنت لتأكيده.", fr: "Nous vous la gardons jusqu’à {time}. Payez en ligne pour la confirmer.", en: "We’re keeping it for you until {time}. Pay online to confirm it." },
  payFailedText: { ar: "طلبك لم يضِع: نحتفظ به حتى {time}. أعد المحاولة.", fr: "Votre commande n’est pas perdue : nous la gardons jusqu’à {time}. Réessayez.", en: "Your order isn’t lost: we’re keeping it until {time}. Try again." },
  payRefused: { ar: "لم ينجح ذلك. أعد المحاولة بعد لحظات.", fr: "Cela n’a pas fonctionné. Réessayez dans un instant.", en: "That didn’t work. Try again in a moment." },
};

const texts: TextSwap[] = [
  {
    from: { ar: "نقدًا عند استلام طلبك. لا شيء تدفعه الآن.", fr: "En espèces, à la livraison. Rien à payer maintenant.", en: "In cash, when your order arrives. Nothing to pay now." },
    to: { ar: "عبر الإنترنت، عند الطلب، في صفحة آمنة.", fr: "En ligne, à la commande, sur une page sécurisée.", en: "Online, when you order, on a secure page." },
  },
];

const said = (language: Language) => Object.fromEntries(Object.entries(words).map(([key, text]) => [key, text[language]]));

/** The theme's packs when every order is paid online. */
export const onlineOnlyPacks: Record<Language, StoreFrontContent> = {
  ar: { ...ar, ...said("ar") },
  fr: { ...fr, ...said("fr") },
  en: { ...en, ...said("en") },
};

/** Any page or section, with the texts the theme ships about cash said for online payment. */
export const payOnline = textSwapper(texts);

const catalogs = new WeakMap<ThemeDefinition, ThemeDefinition>();

/** A route's catalog for a store that takes no cash on delivery: the same sections, their default texts and presets said for online payment. */
export function onlineOnly(theme: ThemeDefinition): ThemeDefinition {
  let catalog = catalogs.get(theme);
  if (catalog === undefined) {
    catalog = { ...payOnline(theme), ...(theme.content === undefined ? {} : { content: onlineOnlyPacks as unknown as NonNullable<ThemeDefinition["content"]> }) };
    catalogs.set(theme, catalog);
  }
  return catalog;
}
