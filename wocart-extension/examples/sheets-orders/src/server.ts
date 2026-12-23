import { defineServerExtension, ExtensionError, settingsOf, type ExtensionContext } from "@wocart/extension";
import { openSheet, SheetProblem, spreadsheetId } from "./google";
import { HEADERS, lineOf } from "./lines";
import { passport, type SheetLanguage } from "./passport";

/** Orders written in one call of the job: few reads of the store, one write to Google. */
export const BATCH = 50;

const waiting = (ctx: ExtensionContext) => ctx.storage!.collection<Record<string, never>>("waiting");

/** An event only says which order changed; the job reads the order as it stands when it writes it. */
const changed = async ({ data }: { data: { order: { id: string } } }, ctx: ExtensionContext): Promise<void> => {
  await waiting(ctx).put(data.order.id, {});
};

/**
 * Writes the orders that changed, the longest waiting first. The sheet says
 * which it holds: each line is found by its order number, so a line is never
 * doubled, even when Google's answer was lost, and the merchant may sort it.
 */
async function send(ctx: ExtensionContext): Promise<{ next: true } | void> {
  const { spreadsheet, tab, from, language: chosen } = settingsOf(passport, ctx);
  if (!spreadsheet) return;
  const { items, cursor } = await waiting(ctx).query({ orderBy: { field: "createdAt" }, limit: BATCH });
  if (items.length === 0) return;
  const language = chosen as SheetLanguage;
  const ids = items.map(({ id }) => id);
  const { orders } = ctx.data!;
  const [found, parcels] = await Promise.all([orders!.getMany(ids), orders!.shipments(ids)]);

  const sheet = await openSheet(ctx, spreadsheetId(spreadsheet), tab);
  const held = new Map((await sheet.firstColumn()).map((number, index) => [number, index + 1]));
  const header = held.size === 0 ? [HEADERS[language]] : [];
  const lines = ids.flatMap((id) => {
    const order = found.get(id);
    if (!order) return [];
    const line = held.get(order.number);
    if (line === undefined && from === "confirmed" && (order.status === "new" || order.status === "unreachable" || order.status === "cancelled")) return [];
    return [{ line, cells: lineOf(order, parcels.get(id) ?? null, language) }];
  });
  await sheet.write(lines.flatMap(({ line, cells }) => (line === undefined ? [] : [{ line, cells }])));
  await sheet.append([...header, ...lines.flatMap(({ line, cells }) => (line === undefined ? [cells] : []))]);
  await Promise.all(items.map(({ id, revision }) => waiting(ctx).compareAndDelete(id, revision)));
  return cursor ? { next: true } : undefined;
}

export default defineServerExtension({
  passport,
  events: {
    "order.created": changed,
    "order.updated": changed,
    "order.confirmed": changed,
    "order.unreachable": changed,
    "order.preparing": changed,
    "order.ready": changed,
    "order.cancelled": changed,
    "order.paid": changed,
    "shipment.handed_off": changed,
    "shipment.out_for_delivery": changed,
    "shipment.delivered": changed,
    "shipment.return_started": changed,
    "shipment.returned": changed,
    "shipment.cancelled": changed,
    "shipment.voided": changed,
  },
  schedules: { send: { every: "5m", run: (_job, ctx) => send(ctx) } },
  routes: [
    {
      method: "GET",
      path: "/status",
      permission: "sheets-orders:view",
      summary: "How many orders wait to be written, and the file they go to",
      async handle(_request, ctx) {
        const { spreadsheet } = settingsOf(passport, ctx);
        let link: string | null = null;
        try {
          link = spreadsheet && `https://docs.google.com/spreadsheets/d/${spreadsheetId(spreadsheet)}/edit`;
        } catch {}
        return { body: { waiting: await waiting(ctx).count(), link: link || null } };
      },
    },
    {
      method: "POST",
      path: "/check",
      permission: "sheets-orders:view",
      summary: "Opens the file as the job will, and says what is missing",
      async handle(_request, ctx) {
        const { spreadsheet, tab } = settingsOf(passport, ctx);
        try {
          const sheet = await openSheet(ctx, spreadsheetId(spreadsheet), tab);
          return { body: { lines: Math.max(0, (await sheet.firstColumn()).length - 1) } };
        } catch (error) {
          if (error instanceof SheetProblem) throw new ExtensionError(422, `SHEET_${error.code}`, error.message);
          throw error;
        }
      },
    },
  ],
});
