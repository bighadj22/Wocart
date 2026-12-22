/**
 * Writing to a customer on WhatsApp: the link that opens the chat, and a
 * first message in the store's language, never the dashboard's: the customer
 * reads it. The member can change it before sending.
 */
import { normalizeAlgerianPhone } from "../../../cod-shared/lib/phone";
import type { StoreLocale } from "../../../cod-shared/i18n/locales";

/** Opens the chat with this phone, the message typed but not sent; null when it is no phone number. */
export function whatsAppUrl(phone: string, text?: string): string | null {
  const number = normalizeAlgerianPhone(phone)?.slice(1);
  if (!number) return null;
  return `https://wa.me/${number}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}

export interface MessageFacts {
  customer: string;
  store: string;
  /** What they were buying, in the store's words; none when it is not known. */
  products?: readonly string[];
}

const LIST_MARK: Record<StoreLocale, string> = { ar: "، ", fr: ", ", en: ", " };

/** To a shopper who left before ordering. */
const ABANDONED: Record<StoreLocale, (facts: { customer: string; store: string; products: string }) => string> = {
  ar: ({ customer, store, products }) =>
    products
      ? `السلام عليكم ${customer}، معك متجر ${store}. لاحظنا أنك بدأت طلب ${products} ولم تكمله. هل نؤكده لك؟ الدفع عند الاستلام.`
      : `السلام عليكم ${customer}، معك متجر ${store}. لاحظنا أنك بدأت طلباً ولم تكمله. هل يمكننا مساعدتك؟ الدفع عند الاستلام.`,
  fr: ({ customer, store, products }) =>
    products
      ? `Bonjour ${customer}, ici ${store}. Vous avez commencé une commande (${products}) sans la terminer. Voulez-vous que nous la confirmions ? Paiement à la livraison.`
      : `Bonjour ${customer}, ici ${store}. Vous avez commencé une commande sans la terminer. Pouvons-nous vous aider ? Paiement à la livraison.`,
  en: ({ customer, store, products }) =>
    products
      ? `Hello ${customer}, this is ${store}. You started an order (${products}) and did not finish it. Shall we confirm it for you? You pay on delivery.`
      : `Hello ${customer}, this is ${store}. You started an order and did not finish it. Can we help? You pay on delivery.`,
};

export function abandonedMessage(lang: StoreLocale, { customer, store, products = [] }: MessageFacts): string {
  return ABANDONED[lang]({ customer: customer.trim(), store, products: products.join(LIST_MARK[lang]) });
}
