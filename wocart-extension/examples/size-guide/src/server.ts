import { defineServerExtension, ExtensionError, type ExtensionContext } from "@wocart/extension";
import { guidesFor, readGuide, say, tagKey, type GuideProblem } from "./guide";
import { passport, type Guide } from "./passport";

const guides = (ctx: ExtensionContext) => ctx.storage!.collection<Guide>("guides");

const PROBLEMS: Record<GuideProblem, string> = {
  tag: "Give the tag of the products it is for, 1 to 64 characters",
  title: "Give it a title in at least one language, at most 80 characters",
  tip: "The tip is at most 300 characters",
  columns: "A table has 2 to 8 columns, each named in at most 40 characters",
  rows: "A table has 1 to 40 rows",
  cells: "Every row has one cell for each column, at most 40 characters",
};

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

export default defineServerExtension({
  passport,
  routes: [
    {
      method: "GET",
      path: "/guides",
      permission: "size-guide:view",
      summary: "The size tables, by tag, a page at a time",
      async handle(request, ctx) {
        return { body: await guides(ctx).query({ orderBy: { field: "id" }, limit: 50, cursor: request.query["cursor"] ?? null }) };
      },
    },
    {
      method: "POST",
      path: "/guides/save",
      permission: "size-guide:edit",
      body: "json",
      maxBytes: 64 * 1024,
      summary: "Writes the table of a tag, only if no one changed it since it was read",
      async handle(request, ctx) {
        const body = isRecord(request.body) ? request.body : {};
        const read = readGuide(body["tag"], body);
        if (typeof read === "string") throw new ExtensionError(422, `SIZE_GUIDE_${read.toUpperCase()}`, PROBLEMS[read]);
        const written = await guides(ctx).compareAndSet(read.tag, typeof body["revision"] === "string" ? body["revision"] : null, read.guide);
        if (!written.ok) throw new ExtensionError(409, "SIZE_GUIDE_CHANGED", "This tag has a table already, or someone changed it since you read it");
        return { body: written.document };
      },
    },
    {
      method: "POST",
      path: "/guides/remove",
      permission: "size-guide:edit",
      body: "json",
      summary: "Removes the table of a tag",
      async handle(request, ctx) {
        const tag = isRecord(request.body) && typeof request.body["tag"] === "string" ? tagKey(request.body["tag"]) : "";
        if (tag === "" || !(await guides(ctx).delete(tag))) throw new ExtensionError(404, "SIZE_GUIDE_NOT_FOUND", "No table has this tag");
        return { status: 204 };
      },
    },
  ],
  storefront: {
    table: {
      label: { ar: "جدول المقاسات", en: "Size table", fr: "Tableau des tailles" },
      about: { ar: "مقاسات هذا المنتج، حسب وسمه.", en: "This product's sizes, by its tag.", fr: "Les tailles de ce produit, selon son étiquette." },
      needs: "product",
      async render({ product, locale }, ctx) {
        const wanted = guidesFor(product!.tags);
        const found = await guides(ctx).getMany(wanted);
        const guide = wanted.map((tag) => found.get(tag)?.data).find(Boolean);
        if (!guide) return null;
        const title = say(guide.title, locale);
        const tip = say(guide.tip, locale);
        return [{ type: "details", title, content: [{ type: "table", caption: title, head: guide.head, rows: guide.rows }, ...(tip ? [{ type: "text" as const, text: tip, muted: true }] : [])] }];
      },
    },
  },
});
