/**
 * The text-page tools inside workerd (their writer sanitises HTML with the
 * Workers runtime's HTMLRewriter) over real D1: the four legal pages listed
 * as standard text, one language written by slug, the merchant's own page,
 * and the legal facts a legal page is rebuilt from.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { bundleWorker, createTestD1, type TestD1 } from "@/test-utils/d1";

const WORKER = `
import { getDb } from "@/db";
import { getStorePageTools } from "@/endpoints/store-pages/ai-tools";
import { seedStorePages } from "../../../cod-shared/queries/store-pages";
const PROPS = { userId: "u1", role: "admin", scopes: ["*"], name: "Yacine", email: "yacine@example.com" };
const DELIVERY = { kind: "direct", origin: "http://localhost:8787/media" };
export default {
  async fetch(request, env) {
    const name = new URL(request.url).pathname.slice(1);
    const db = getDb(env.DB);
    if (name === "seed") return Response.json(await seedStorePages(db, "store-1", DELIVERY));
    const tool = getStorePageTools(db, { ...env, MEDIA_HOST: "r2", MEDIA_DELIVERY: "direct", MEDIA_ORIGIN: "http://localhost:8787/media", STOREFRONT_URL: "https://shop.example" }, PROPS)[name];
    try {
      return Response.json(await tool.execute(await request.json(), { toolCallId: "t", messages: [] }));
    } catch (error) {
      return Response.json({ threw: String(error && error.stack || error) });
    }
  },
};
`;

const T = "2026-12-09T08:00:00.000Z";
let d1: TestD1;
type Answer = { success: boolean; error?: string; threw?: string } & Record<string, any>;

const pages = async (name: string, args: Record<string, unknown> = {}): Promise<Answer> => {
  const answer = (await (await d1.fetch(`http://pages.test/${name}`, { method: "POST", body: JSON.stringify(args) })).json()) as Answer;
  expect(answer.threw).toBeUndefined();
  return answer;
};

beforeAll(async () => {
  d1 = await createTestD1({ worker: await bundleWorker(WORKER, __dirname, { external: ["fs", "path", "os"] }) });
}, 180_000);

afterAll(async () => d1?.dispose());

beforeEach(async () => {
  for (const table of ["store_page_translations", "store_pages", "store_legal_profile", "activity_logs", "store_locales", "stores"]) await d1.raw.prepare(`DELETE FROM ${table}`).run();
  await d1.raw.prepare("INSERT INTO stores (id, name, lang, created_at, updated_at) VALUES ('store-1', 'Yacine', 'ar', ?1, ?1)").bind(T).run();
  await d1.fetch("http://pages.test/seed", { method: "POST", body: "{}" });
});

describe("text pages and the legal profile", () => {
  it("lists the four legal pages as standard text, and writes one language of one by slug", async () => {
    const list = await pages("listStorePages");
    expect(list.pages.map((page: { kind: string }) => page.kind).sort()).toEqual(["privacy", "refund", "shipping", "terms"]);
    const terms = list.pages.find((page: { kind: string }) => page.kind === "terms");
    expect(terms.translations.every((text: { source: string }) => text.source === "template")).toBe(true);

    const written = await pages("writeStorePage", { page: terms.slug, language: "fr", title: "Conditions", bodyHtml: "<p>Paiement à la livraison.</p>" });
    expect(written.success, written.error).toBe(true);
    expect(written.page.texts.fr).toMatchObject({ title: "Conditions", source: "merchant" });
    expect(written.page.texts.fr.bodyHtml).toContain("Paiement à la livraison.");
    expect(written.page.texts.ar.source).toBe("template");
  });

  it("creates the merchant's own page once per slug, publishes or hides it, and never resets it", async () => {
    const created = await pages("createStorePage", { slug: "about-us", language: "ar", title: "من نحن", bodyHtml: "<p>ساعات أصلية.</p>", showInFooter: true });
    const again = await pages("createStorePage", { slug: "about-us", language: "fr", title: "À propos", bodyHtml: "<p>x</p>" });
    const hidden = await pages("updateStorePageSettings", { page: "about-us", status: "draft" });
    const reset = await pages("resetStorePageText", { page: "about-us", language: "ar" });

    expect(created.page).toMatchObject({ kind: "custom", slug: "about-us", showInFooter: true });
    expect(again.error).toMatch(/^Another page already has the slug "about-us"/);
    expect(hidden.page.status).toBe("draft");
    expect(reset.error).toMatch(/has no standard text to rebuild/);
  });

  it("saves the store's facts, refuses a delivery window that ends before it starts, and rebuilds a legal page with them", async () => {
    const backwards = await pages("saveLegalProfile", { deliveryMinDays: 9, deliveryMaxDays: 3 });
    expect(backwards.error).toBe("deliveryMinDays (9) cannot be more than deliveryMaxDays (3). Nothing was saved.");
    expect((await pages("getLegalProfile")).profile).toBeNull();

    const saved = await pages("saveLegalProfile", { contactEmail: "contact@yacine.dz", deliveryMinDays: 1, deliveryMaxDays: 4 });
    expect(saved.profile).toMatchObject({ contactEmail: "contact@yacine.dz", deliveryMinDays: 1, deliveryMaxDays: 4 });

    const shipping = (await pages("listStorePages")).pages.find((page: { kind: string }) => page.kind === "shipping");
    await pages("writeStorePage", { page: shipping.id, language: "fr", title: "Livraison", bodyHtml: "<p>Ancien texte.</p>" });
    const rebuilt = await pages("resetStorePageText", { page: shipping.id, language: "fr" });
    expect(rebuilt.success, rebuilt.error).toBe(true);
    expect(rebuilt.page.texts.fr.source).toBe("template");
    expect(rebuilt.page.texts.fr.bodyHtml).not.toContain("Ancien texte.");
  });

  it("names an unknown page's way out", async () => {
    expect((await pages("getStorePage", { page: "faq" })).error).toBe('No page "faq". listStorePages gives every page\'s id and slug.');
  });
});

