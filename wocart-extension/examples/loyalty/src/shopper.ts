/** What the shopper reads, in each language of a storefront; English for any other. */
interface ShopperWords {
  title: string;
  how(dinars: string): string;
  reward(points: string, reward: string): string;
  orderNumber: string;
  phone: string;
  see: string;
  have(points: string): string;
  left(points: string, reward: string): string;
  ready(reward: string): string;
}

const WORDS: Record<string, ShopperWords> = {
  ar: {
    title: "نقاطك",
    how: (dinars) => `تكسب نقطة عن كل ${dinars} دج من المنتجات التي تستلمها.`,
    reward: (points, reward) => `عند ${points} نقطة: ${reward}.`,
    orderNumber: "رقم أحد طلباتك", phone: "الهاتف الذي طلبت به", see: "عرض نقاطي",
    have: (points) => `رصيدك: ${points}`,
    left: (points, reward) => `تبقّى لك ${points} للحصول على: ${reward}.`,
    ready: (reward) => `هديتك جاهزة: ${reward}. اطلبها عند تأكيد طلبك القادم.`,
  },
  fr: {
    title: "Vos points",
    how: (dinars) => `Vous gagnez 1 point tous les ${dinars} DA de produits reçus.`,
    reward: (points, reward) => `À ${points} points : ${reward}.`,
    orderNumber: "Le numéro d'une de vos commandes", phone: "Le téléphone de la commande", see: "Voir mes points",
    have: (points) => `Votre solde : ${points}`,
    left: (points, reward) => `Encore ${points} pour obtenir : ${reward}.`,
    ready: (reward) => `Votre cadeau est prêt : ${reward}. Demandez-le à la confirmation de votre prochaine commande.`,
  },
  en: {
    title: "Your points",
    how: (dinars) => `You earn 1 point for every ${dinars} DA of products you receive.`,
    reward: (points, reward) => `At ${points} points: ${reward}.`,
    orderNumber: "The number of one of your orders", phone: "The phone you ordered with", see: "See my points",
    have: (points) => `Your balance: ${points}`,
    left: (points, reward) => `${points} more to get: ${reward}.`,
    ready: (reward) => `Your reward is ready: ${reward}. Ask for it when we confirm your next order.`,
  },
};

export const wordsFor = (locale: string): ShopperWords => WORDS[locale] ?? WORDS["en"]!;
export const numbers = (locale: string) => new Intl.NumberFormat(locale === "ar" ? "ar-DZ-u-nu-latn" : locale === "fr" ? "fr-DZ" : "en", { maximumFractionDigits: 0 });
