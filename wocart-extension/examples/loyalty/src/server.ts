import { defineServerExtension, ExtensionError, settingsOf, type ExtensionContext } from "@wocart/extension";
import { EMPTY, settled, withEntries } from "./account";
import { passport, type Account, type Entry } from "./passport";
import { numbers, wordsFor } from "./shopper";

const accounts = (ctx: ExtensionContext) => ctx.storage!.collection<Account>("customers");
const TRIES = 5;

/** Changes one customer's points in one write, from what they are at that moment: null leaves them. */
async function change(ctx: ExtensionContext, customerId: string, next: (account: Account) => Promise<Account | null> | Account | null): Promise<Account> {
  for (let attempt = 0; attempt < TRIES; attempt += 1) {
    const stored = await accounts(ctx).get(customerId);
    const account = stored?.data ?? EMPTY;
    const changed = await next(account);
    if (changed === null) return account;
    const written = await accounts(ctx).compareAndSet(customerId, stored?.revision ?? null, changed);
    if (written.ok) return changed;
  }
  throw new Error("These points kept changing while they were written");
}

async function settle({ data }: { data: { order: { id: string } } }, ctx: ExtensionContext): Promise<void> {
  const { orders } = ctx.data!;
  const { id } = data.order;
  const known = await orders!.get(id);
  if (!known) return;
  const { dinarsPerPoint } = settingsOf(passport, ctx);
  await change(ctx, known.customer.id, async (account) => {
    const [order, shipment] = await Promise.all([orders!.get(id), orders!.shipment(id)]);
    return order && settled(account, order, shipment, dinarsPerPoint, new Date().toISOString());
  });
}

const ENTRY_ID = /^[a-z0-9-]{8,64}$/;

function entryOf(body: unknown, by: string): Entry {
  const given = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const { id, kind, points, note = "" } = given;
  if (typeof id !== "string" || !ENTRY_ID.test(id)) throw new ExtensionError(422, "INVALID_ENTRY", "An entry has an id of its own, 8 to 64 lowercase letters, digits and hyphens");
  if (kind !== "given" && kind !== "used") throw new ExtensionError(422, "INVALID_ENTRY", "Points are given or used");
  if (!Number.isSafeInteger(points) || (points as number) < 1 || (points as number) > 1_000_000) throw new ExtensionError(422, "INVALID_POINTS", "Points are a whole number from 1 to 1,000,000");
  if (typeof note !== "string" || note.trim().length > 200) throw new ExtensionError(422, "INVALID_NOTE", "A note is at most 200 characters");
  return { id, kind, points: kind === "used" ? -(points as number) : (points as number), at: new Date().toISOString(), by, ...(note.trim() ? { note: note.trim() } : {}) };
}

const shown = ({ points, entries, earlier }: Account) => ({ points, earlier, entries: [...entries].reverse().slice(0, 50) });

export default defineServerExtension({
  passport,
  events: {
    "shipment.delivered": settle,
    "order.line_returned": settle,
  },
  routes: [
    {
      method: "GET",
      path: "/customers",
      permission: "loyalty:view",
      summary: "The customers with the most points, a page at a time",
      async handle(request, ctx) {
        const page = await accounts(ctx).query({ orderBy: { field: "points", direction: "desc" }, limit: 25, cursor: request.query["cursor"] ?? null });
        const people = (await ctx.data?.customers?.getMany(page.items.map(({ id }) => id))) ?? new Map();
        return {
          body: {
            customers: page.items.map(({ id, data }) => ({ id, points: data.points, name: people.get(id)?.name ?? null, phone: people.get(id)?.phone ?? null })),
            cursor: page.cursor,
          },
        };
      },
    },
    {
      method: "GET",
      path: "/customers/:id",
      permission: "loyalty:view",
      summary: "A customer's points and what changed them",
      async handle(request, ctx) {
        const { reward, rewardPoints } = settingsOf(passport, ctx);
        return { body: { ...shown((await accounts(ctx).get(request.params["id"]!))?.data ?? EMPTY), reward, rewardPoints } };
      },
    },
    {
      method: "POST",
      path: "/customers/:id/entries",
      permission: "loyalty:manage",
      body: "json",
      maxBytes: 4096,
      summary: "Gives a customer points, or uses theirs; the same entry sent again changes nothing",
      async handle(request, ctx) {
        const entry = entryOf(request.body, ctx.member!.name);
        const id = request.params["id"]!;
        if (!(await ctx.data?.customers?.get(id))) throw new ExtensionError(404, "CUSTOMER_NOT_FOUND", "There is no such customer");
        const account = await change(ctx, id, (current) => {
          if (current.entries.some((other) => other.id === entry.id)) return null;
          if (entry.points < 0 && current.points + entry.points < 0) throw new ExtensionError(409, "NOT_ENOUGH_POINTS", "The customer has fewer points than that");
          return withEntries(current, [...current.entries, entry]);
        });
        return { body: shown(account) };
      },
    },
  ],
  storefront: {
    points: {
      label: { ar: "نقاط الزبون", en: "Customer's points", fr: "Points du client" },
      about: { ar: "يشرح كيف تُكسب النقاط، ويعرض لكل زبون رصيده برقم طلبه وهاتفه.", en: "Says how points are earned, and shows a shopper theirs with an order number and phone.", fr: "Explique comment gagner des points, et montre au client les siens avec un numéro de commande et son téléphone." },
      render({ locale }, ctx) {
        const words = wordsFor(locale);
        const number = numbers(locale);
        const { dinarsPerPoint, rewardPoints, reward } = settingsOf(passport, ctx);
        return [
          { type: "heading", text: words.title },
          { type: "text", text: [words.how(number.format(dinarsPerPoint)), reward && words.reward(number.format(rewardPoints), reward)].filter(Boolean).join(" ") },
          { type: "form", action: "check", labels: { orderNumber: words.orderNumber, phone: words.phone }, submit: words.see },
        ];
      },
      actions: {
        check: {
          proof: "order",
          async run({ locale, order }, ctx) {
            const words = wordsFor(locale);
            const number = numbers(locale);
            const { rewardPoints, reward } = settingsOf(passport, ctx);
            const points = Math.max(0, (await accounts(ctx).get(order!.customerId))?.data.points ?? 0);
            const have = { type: "text", text: words.have(number.format(points)) } as const;
            if (!reward) return [have];
            return points >= rewardPoints ? [have, { type: "notice", tone: "success", text: words.ready(reward) }] : [have, { type: "text", muted: true, text: words.left(number.format(rewardPoints - points), reward) }];
          },
        },
      },
    },
  },
});
