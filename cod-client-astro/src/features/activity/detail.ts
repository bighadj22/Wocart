import { storeClock } from "@/features/confirmation/model";
import { formatMoney } from "@/features/orders/model";
import { permissionGroups } from "@/features/team/model";
import type { Locale } from "@/i18n/config";
import type { Translate } from "@/i18n/core";
import { formatIn } from "@/lib/money";
import { communeLabel, wilayaLabel } from "@/lib/places";
import type { ActivityAction } from "../../../../cod-shared/activity/actions";
import { isAppKey } from "../../../../cod-shared/apps/catalog";
import { isStoreLocale, STORE_LOCALE_INFO } from "../../../../cod-shared/i18n/locales";
import type { ActivityLog } from "./types";

export interface Words {
  locale: Locale;
  activity: Translate;
  apps: Translate;
  common: Translate;
  confirmation: Translate;
  delivery: Translate;
  orders: Translate;
  products: Translate;
  team: Translate;
}

/** What an action kept beside its name: written by any version of the server, so nothing in it is taken for granted. */
type Kept = Record<string, unknown>;
type Detail = (kept: Kept, words: Words) => string | null;

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value : null);
const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);
const object = (value: unknown): Kept => (value !== null && typeof value === "object" ? (value as Kept) : {});

export function keptOf(log: Pick<ActivityLog, "metadata">): Kept {
  try {
    return object(JSON.parse(log.metadata ?? "null"));
  } catch {
    return {};
  }
}

/** Keeps a value's own direction inside a sentence of the other one. */
const apart = (value: string) => `\u2068${value}\u2069`;
const joined = (parts: ReadonlyArray<string | null>, between = " · ") => parts.filter(Boolean).join(between) || null;
export const listed = (parts: readonly string[], locale: Locale) => [...new Set(parts)].join(locale === "ar" ? "، " : ", ");

/** A code in the reader's words; the code itself when there are none. */
function said(t: Translate, path: string, code: string): string {
  const key = `${path}.${code}`;
  const words = t(key);
  return words === key ? code : words;
}
const word = (t: Translate, path: string, value: unknown) => {
  const code = text(value);
  return code && said(t, path, code);
};
/** From what to what; only what it became when it was not kept what it was. */
const changed = (from: string | null, to: string | null, { activity }: Words) => {
  if (!from || !to) return to;
  return from === to ? null : activity("detail.change", { from: apart(from), to: apart(to) });
};
const equal = (left: string | null, right: string | null) => left && right && `${apart(left)} = ${apart(right)}`;
const yesNo = (value: unknown, yes: string, no: string) => (typeof value === "boolean" ? (value ? yes : no) : null);
const dinars = (value: unknown, { locale }: Words) => {
  const amount = number(value);
  return amount === null ? null : formatMoney(amount, locale);
};
const priced = (value: unknown, currency: unknown, { locale }: Words) => {
  const [amount, code] = [number(value), text(currency)];
  return amount === null || !code ? null : formatIn(amount, code, locale);
};
const counted = (key: "units" | "products" | "files" | "orders" | "customers", value: unknown, { activity }: Words) => {
  const count = number(value);
  return count === null ? null : activity(`detail.${key}`, { count });
};

const fields: Detail = ({ fields: names }, { activity, locale }) => (Array.isArray(names) ? listed(names.filter((name) => text(name)).map((name) => said(activity, "fields", name)), locale) || null : null);
const rating: Detail = (kept, { activity }) => (number(kept.rating) === null ? null : activity("detail.rating", { count: number(kept.rating)! }));
const customer: Detail = (kept) => text(kept.customer);
const role: Detail = (kept, { common }) => word(common, "roles", kept.role);
const language: Detail = ({ locale }) => (isStoreLocale(locale) ? STORE_LOCALE_INFO[locale].nativeName : null);
const receiving: Detail = (kept, { activity }) => yesNo(kept.receiving, activity("detail.receiving"), activity("detail.not_receiving"));
const pay: Detail = (kept, words) => joined([word(words.confirmation, "pay", kept.kind), dinars(kept.amount, words)]);
const permission: Detail = ({ scope }, { team, apps, locale }) => {
  const group = permissionGroups(team, apps, locale).find(({ permissions }) => permissions.some((one) => one.scope === scope));
  return group ? `${group.title}: ${group.permissions.find((one) => one.scope === scope)!.label}` : text(scope);
};
/** Who an order was given to: a member by name, whoever the rule chose, or no one. */
const follower: Detail = (kept, { activity }) => {
  if (kept.to === undefined) return null;
  return text(kept.member) ?? activity(kept.to === "rule" ? "detail.by_rule" : "detail.nobody");
};
const exchange: Detail = (kept, words) => equal(priced(1, kept.currency, words), dinars(kept.dzdPerUnit, words));
const toolCall: Detail = (kept, { activity }) => (kept.ok === false ? activity("detail.failed") : null);

const DETAILS: Partial<Record<ActivityAction, Detail>> = {
  "order.status_changed": (kept, words) => changed(word(words.orders, "status", kept.from), word(words.orders, "status", kept.to), words),
  "order.updated": fields,
  "order.assigned": follower,
  "order.driver_assigned": (kept) => text(kept.driver),
  "order.dispatched": (kept) => joined([text(kept.companyName), text(kept.trackingNumber)]),
  "order.product_returned": (kept, words) => counted("units", kept.returnedQuantity, words),
  "order.callback_set": (kept, { activity, locale }) => {
    if (kept.at === null) return activity("detail.no_callback");
    const at = text(kept.at);
    return at && !Number.isNaN(Date.parse(at)) ? storeClock(at, locale, true) : null;
  },
  "order.exported": (kept, words) => counted("orders", kept.count, words),
  "customer.exported": (kept, words) => counted("customers", kept.count, words),
  "abandoned_order.contacted": (kept, { orders }) => word(orders, "abandoned.contact", kept.channel),
  "abandoned_order.assigned": follower,
  "abandoned_order.status_changed": (kept, { orders }) => word(orders, "abandoned.status", kept.status),
  "shipment.updated": fields,
  "shipment.reported": (kept, { orders }) => word(orders, "event", kept.status),
  "customer_group.member_added": customer,
  "customer_group.member_removed": customer,
  "customer_tag.assigned": customer,
  "customer_tag.unassigned": customer,
  "review.approved": rating,
  "review.rejected": rating,
  "review.deleted": rating,
  "review.created": rating,
  "product.updated": ({ price }, words) => changed(dinars(object(price).from, words), dinars(object(price).to, words), words),
  "product.status_changed": (kept, { products }) => word(products, "status_options", text(kept.status)?.toLowerCase()),
  "collection.products_saved": (kept, words) => counted("products", kept.count, words),
  "stock.adjusted": (kept, { products, locale }) => {
    const delta = number(kept.delta);
    const amount = delta === null ? null : apart(new Intl.NumberFormat(locale, { signDisplay: "exceptZero", numberingSystem: "latn" }).format(delta));
    return joined([amount, word(products, "stock_history.movement_types", kept.stockType), text(kept.reason)]);
  },
  "media.deleted": (kept, words) => counted("files", kept.count, words),
  "media.folder_deleted": (kept) => text(kept.name),
  "driver.status_changed": (kept, { delivery }) => word(delivery, "status", kept.status),
  "driver.updated": (kept, words) => joined([wilayaLabel(number(kept.wilayaId), null, words.locale), dinars(kept.feePerDelivery, words)]),
  "driver.paid": (kept, words) => {
    const amount = dinars(kept.amount, words);
    return amount && words.activity(kept.kind === "cod_remittance" ? "detail.cash" : "detail.fees", { amount: apart(amount) });
  },
  "delivery_company.updated": (kept, { activity }) =>
    joined([text(kept.stopDesk), yesNo(kept.active, activity("detail.on"), activity("detail.off")), yesNo(kept.webhook, activity("detail.webhook_on"), activity("detail.webhook_off"))]),
  "shipping_profile.prices_saved": (kept, { locale }) => joined([wilayaLabel(number(kept.wilayaId), null, locale), communeLabel(text(kept.communeId), null, locale)]),
  "finance.cost_added": (kept, words) => priced(kept.amount, kept.currency, words),
  "finance.cost_changed": (kept, words) => {
    const [before, after] = [object(kept.before), object(kept.after)];
    return changed(priced(before.amount, before.currency, words), priced(after.amount, after.currency, words), words);
  },
  "finance.rate_set": exchange,
  "finance.rate_removed": exchange,
  "ads.real_cost_set": (kept, words) => equal(priced(kept.charged, kept.currency, words), dinars(kept.paidDzd, words)),
  "store_page.translation_saved": language,
  "store_page.translation_reset": language,
  "translation.saved": language,
  "settings.updated": fields,
  "team.member_added": receiving,
  "team.receiving_changed": receiving,
  "team.pay_set": pay,
  "team.pay_removed": pay,
  "user.created": role,
  "user.role_changed": role,
  "user.scope_granted": permission,
  "user.scope_revoked": permission,
  "app.changed": (kept, { activity }) => yesNo(kept.enabled, activity("detail.on"), activity("detail.off")),
  "mcp.tool_called": toolCall,
};

/** What an action changed, in a few words; null when its name says it all. */
export const activityDetail = (log: Pick<ActivityLog, "action" | "metadata">, words: Words): string | null => DETAILS[log.action as ActivityAction]?.(keptOf(log), words) ?? null;

/** What was done, in the reader's words; an action this dashboard does not know yet, by its code. */
export const actionLabel = ({ action }: Pick<ActivityLog, "action">, { activity }: Words) => said(activity, "actions", action);

/** What was touched, by its name; null when the action says it all. */
export function nameOf({ entityType, entityId, entityLabel }: Pick<ActivityLog, "entityType" | "entityId" | "entityLabel">, { apps }: Words): string | null {
  return entityType === "app" && isAppKey(entityId) ? apps(`names.${entityId}`) : entityLabel;
}

/** Whether an AI agent did it for the member. */
export const byAgent = (log: Pick<ActivityLog, "metadata">) => keptOf(log).via === "mcp";
