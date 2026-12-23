// @vitest-environment node
/// <reference types="vitest/globals" />
/**
 * A store that takes no cash on delivery (the merchant's choice): the order
 * form offers only paying online, no button pays on delivery, and nothing the
 * theme itself wrote, on any page, in any language, in any preset, still
 * promises it. A merchant's own words stay theirs.
 */
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { describe, expect, it } from "vitest";
import { localeRouting, type LandingPage, type StoreConfig } from "@wocart/storefront";
import { createReadCache } from "@wocart/theme/astro";
import { areaSurface, themeManifest, validateThemeDefinition, type ThemeDefinition } from "@wocart/theme";
import PaymentMain from "@/theme/components/payment/PaymentMain.astro";
import Sections from "@/theme/components/surface/Sections.astro";
import { landingRead } from "@/theme/catalog/product/shared";
import { ar } from "@/theme/content/ar";
import { en } from "@/theme/content/en";
import { fr } from "@/theme/content/fr";
import { onlineOnly, onlineOnlyPacks, payOnline } from "@/theme/content/online-only";
import { storeContext } from "@/theme/runtime/store";
import { theme00 } from "@/theme/theme";
import { TEST_CONFIG } from "../support/locals";
import { productFixture } from "../support/product";

const packs = { ar, fr, en };
const LOCALES = ["ar", "fr", "en"] as const;
type Payment = NonNullable<StoreConfig["payments"]>[number];
const CARDS: Payment = { method: "chargily", name: "Chargily", accepts: ["Edahabia", "CIB"], feePayer: "store", minimum: 50, test: false };
const OTHER: Payment = { ...CARDS, method: "other", name: "Other" };
const ONLINE_ONLY: Partial<StoreConfig> = { payments: [CARDS], cashOnDelivery: false };

/** How each language says it is paid in cash, or on delivery. */
const CASH = /نقد|(?:عند|قبل) (?:ال)?استلام|دفع مسبق|[تا]دفعي? (?:عند|حين)|بطاقة|esp[èe]ces|pa(?:y|i)\S*(?: \S+){0,2} (?:à|a) la (?:livraison|réception)|(?:à|a|avant) la réception|(?:payez|payer) (?:quand|en le recevant)|d.avance|à l.avance|ni carte|carte bancaire|\bcash\b|on (?:delivery|arrival)|(?:payez|payer|payée?s?) à la porte|pay (?:at|to) (?:your|the) (?:door|courier|driver)|prepay|in advance|\bpay when|\bpaid? (?:at the door|once it)|before (?:it|your order) arrives|no card|bank card/i;
/** Words about one order already placed (an order in cash is still paid on delivery after the switch), and words the page leaves out without cash. */
const LEFT_OUT = new Set(["trackTotalLabel", "trackStageOutForDeliveryHint", "codNote", "paidNote", "payCash", "payCashHint", "payCashInstead", "productAssureNoPrepay"]);
/** What only the editor shows. */
const EDITOR_ONLY = new Set(["label", "description", "ai", "options", "optionLabels", "labels", "group", "key", "type", "content", "contentGroups"]);

const visible = (html: string) => html.replace(/<(script|style)\b[^]*?<\/\1>/g, " ").replace(/<[^>]+>/g, " ").replaceAll("&#39;", "'");

function texts(value: unknown, path = "", inText = false): [string, string][] {
  if (typeof value === "string") return [[path, value]];
  if (Array.isArray(value)) return value.flatMap((item, index) => texts(item, `${path}[${index}]`, inText));
  if (value === null || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, item]) => (key === "id" || (!inText && EDITOR_ONLY.has(key)) ? [] : texts(item, `${path}.${key}`, inText || key === "props" || key === "default")));
}

const product = productFixture();
const landing: LandingPage = { id: "7f3a", slug: "lp", name: "Ad", status: "published", imageGap: 0, metaTitle: null, metaDescription: null, publishedAt: "2026-10-01T00:00:00.000Z", images: [], product, document: null, tracking: { pixelId: null } };
const listed = { items: [product], hasNext: false, total: 1 };
const client = {
  products: { get: async () => product, list: async () => [product], page: async () => listed, search: async () => listed, reviews: { list: async () => ({ rows: [], total: 0 }) } },
  collections: { get: async (handle: string) => ({ handle, title: "Collection", description: null }) },
  categories: { list: async () => [] },
  menus: { get: async () => null },
  pageData: { get: async () => null },
  pages: { get: async () => null, landing: async () => landing },
  shipping: { rates: async () => ({}) },
};

function store(locale: string, config: Partial<StoreConfig>) {
  const languages = LOCALES.map((code) => ({ code, nativeName: code, direction: code === "ar" ? ("rtl" as const) : ("ltr" as const) }));
  const full: StoreConfig = { ...TEST_CONFIG, cartEnabled: true, locale, locales: languages, ...config };
  return storeContext({ config: full, client: client as never, routing: localeRouting(full), locale, pathname: "/" });
}

async function page(surface: string, document: unknown, locale: string, config: Partial<StoreConfig> = ONLINE_ONLY) {
  const container = await AstroContainer.create();
  const reads = createReadCache();
  await reads.get(landingRead(landing.slug), async () => landing);
  return container.renderToString(Sections, {
    props: { theme: theme00, surface, document, params: { handle: product.handle, slug: landing.slug, surface, preview: "true" }, reads },
    locals: { store: store(locale, config) } as unknown as App.Locals,
    request: new Request("https://boutique.test/"),
  });
}

const pages = [
  ...theme00.surfaces.map((surface) => ({ surface: surface.key as string, document: surface.document as unknown })),
  ...theme00.areas.map((area) => ({ surface: areaSurface(area.key), document: area.document as unknown })),
];

describe("a store that takes no cash on delivery", () => {
  it("is one this theme says it can show, with a catalog as valid as the other", () => {
    expect(themeManifest(theme00).abilities).toEqual(["online-only"]);
    expect(validateThemeDefinition(onlineOnly(theme00))).toEqual([]);
    expect(onlineOnly(theme00)).toBe(onlineOnly(theme00));
  });

  for (const locale of LOCALES) {
    it(`never reads as paid on delivery, on any page, in ${locale}`, async () => {
      for (const { surface, document } of pages) {
        if (surface === "thank-you") continue;
        for (const saved of [null, document]) {
          const html = await page(surface, saved, locale);
          expect(html, surface).not.toContain("banknotes");
          const said = visible(html).match(CASH);
          expect(said && `${surface}: ${said.input!.slice(Math.max(0, said.index! - 60), said.index! + 60)}`).toBeNull();
        }
      }
    });
  }

  it("has no such word left in the theme's copy, defaults, presets and settings", () => {
    const copy = LOCALES.flatMap((locale) => Object.entries(onlineOnlyPacks[locale]).filter(([key]) => !LEFT_OUT.has(key)).map(([key, text]) => [`${locale}: ${key}`, text] as const));
    // The banknote is an icon's name, drawn as a card in such a store.
    const shipped = texts(onlineOnly(theme00)).filter(([, text]) => text !== "cash");
    expect(shipped.length).toBeGreaterThan(60);
    expect([...copy, ...shipped].filter(([, text]) => CASH.test(text)).map(([where, text]) => `${where}: ${text}`)).toEqual([]);
  });

  it("keeps every word of an ordinary store as it is", async () => {
    for (const locale of LOCALES) expect(store(locale, { payments: [CARDS] }).content).toEqual(packs[locale]);
    expect(visible(await page("area:footer", null, "fr", { payments: [CARDS] }))).toContain(fr.trust1Title);
    expect(await page("landing", null, "fr", { payments: [CARDS] })).toContain("data-cash-only");
  });

  it("changes the theme's own words in a page the merchant saved, only without cash", async () => {
    const faq = theme00.components.faq!;
    const saved = { version: 1, surface: "home", sections: [{ id: "questions", type: "faq", props: faq.presets![0]!.props }] };
    expect(visible(await page("home", saved, "fr", { payments: [CARDS] }))).toContain("En espèces, à la livraison.");
    const online = visible(await page("home", saved, "fr"));
    expect(online).toContain("En ligne, à la commande");
    expect(online).not.toMatch(CASH);
  });

  it("keeps a merchant's own words, in a page and in the theme's texts", () => {
    const mine = { sections: [{ id: "a", type: "rich-text", props: { title: { fr: "Paiement à la livraison possible à Oran" } } }] };
    expect(payOnline(mine)).toBe(mine);
    expect(store("fr", { ...ONLINE_ONLY, contentOverrides: { fr: { trust1Title: "Comme vous voulez" } } }).content.trust1Title).toBe("Comme vous voulez");
  });

  it("leaves a route's catalog alone, words of its own or not", () => {
    const { content: _content, ...bare } = theme00;
    expect(onlineOnly(bare as ThemeDefinition)).not.toHaveProperty("content");
  });
});

describe("paying in a store that takes no cash on delivery", () => {
  const choices = (html: string) => [...html.matchAll(/<input type="radio" name="paymentMethod" value="([a-z]+)"( checked)?/g)].map((match) => [match[1], Boolean(match[2])]);

  for (const surface of ["product", "landing", "checkout"]) {
    it(`shows how the order is paid, already chosen, on the ${surface} page`, async () => {
      const html = await page(surface, null, "fr");
      expect(choices(html)).toEqual([["chargily", true]]);
      expect(html).not.toMatch(/<[a-z]+[^>]* data-cash-only/);
      expect(choices(await page(surface, null, "fr", { ...ONLINE_ONLY, payments: [CARDS, OTHER] }))).toEqual([["chargily", true], ["other", false]]);
    });
  }

  it("offers no way out in cash on the payment page", async () => {
    const order = { orderId: "o1", orderNumber: "ORD-1", price: 1, deliveryFee: 0, total: 1, couponDiscount: 0, method: "chargily", payUrl: "https://pay.example/1", endsAt: "2026-12-23T10:30:00.000Z", test: false };
    for (const [status, state] of [["waiting", "waiting"], ["not-paid", "failed"]] as const) {
      const container = await AstroContainer.create();
      const context = store("fr", ONLINE_ONLY);
      const html = await container.renderToString(PaymentMain, {
        props: { content: context.content, payment: { status, payment: { ...order, state }, ...(status === "waiting" ? { payUrl: order.payUrl } : {}) }, refused: true } as never,
        locals: { store: context } as unknown as App.Locals,
        request: new Request("https://boutique.test/payment?order=o1"),
      });
      expect(html).not.toContain('value="cash"');
      expect(visible(html)).not.toMatch(CASH);
    }
  });
});
