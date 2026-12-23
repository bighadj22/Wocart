/**
 * The blocks extensions show shoppers. Each is run behind the same gate as
 * the rest of its extension, for a limited time and with a limited number of
 * trips, handed only what reads the store. What it describes is checked here
 * (`descriptionProblem`): the theme draws nothing this store did not check.
 */
import { eq, sql } from "drizzle-orm";
import { getDb, type AppDb } from "@/db";
import { mediaDeliveryOf } from "@/lib/media";
import type { Env } from "@/types/env";
import { orders, products } from "../../../cod-shared/db/schema";
import { normalizeAlgerianPhone, samePhone, toLocalAlgerianMobile } from "../../../cod-shared/lib/phone";
import {
  BLOCK_LIMITS,
  BLOCK_TIMEOUT_MS,
  descriptionProblem,
  formFields,
  type ActionField,
  type ActionRequest,
  type BlockAction,
  type BlockNode,
  type BlockProduct,
  type FormNode,
  type StorefrontBlock,
} from "../../../wocart-extension/src/storefront";
import { inBackground } from "./background";
import { openExtension, type BuiltExtension, type Opened } from "./gate";

/** A form as the theme draws it: its fields in order, each with its words. */
export interface DrawnForm extends Omit<FormNode, "labels"> {
  readonly fields: readonly { readonly name: string; readonly label: string; readonly type: ActionField["type"]; readonly required: boolean; readonly maxLength: number | null }[];
}
export type DrawnNode = Exclude<BlockNode, FormNode> | DrawnForm;

const BUDGET = { external: 5, services: 30 } as const;

/** A block of an extension of this store, by name. */
export function blockOf(built: BuiltExtension | undefined, name: string): StorefrontBlock | null {
  const blocks = built?.extension.storefront;
  return blocks && Object.hasOwn(blocks, name) ? blocks[name]! : null;
}

export const actionOf = (block: StorefrontBlock, name: string): BlockAction | null => (block.actions && Object.hasOwn(block.actions, name) ? block.actions[name]! : null);

/** The product of the page, when it is one the store sells. */
export async function blockProduct(db: AppDb, id: string | undefined): Promise<BlockProduct | null> {
  if (!id) return null;
  const row = await db
    .select({ id: products.id, name: products.name, handle: products.handle, categoryId: products.categoryId, tags: products.tags, sold: sql<number>`${products.status} = 'ACTIVE' and ${products.visibility}` })
    .from(products)
    .where(eq(products.id, id))
    .get();
  if (!row || !row.sold) return null;
  let tags: unknown = null;
  try {
    tags = JSON.parse((row.tags as string | null) ?? "[]");
  } catch {
    tags = null;
  }
  return { id: row.id, name: row.name, handle: row.handle, categoryId: row.categoryId, tags: Array.isArray(tags) ? tags.filter((tag): tag is string => typeof tag === "string") : [] };
}

/** The order this number and phone were placed with, or null: which of the two is wrong is never said. */
export async function proveOrder(db: AppDb, proof: { orderNumber: string; phone: string }): Promise<ActionRequest["order"]> {
  const found = await db
    .select({ id: orders.id, number: orders.orderNumber, customerId: orders.customerId, phone: orders.phone })
    .from(orders)
    .where(eq(orders.orderNumber, proof.orderNumber.trim().toUpperCase()))
    .get();
  return found && samePhone(found.phone, proof.phone) ? { id: found.id, number: found.number, customerId: found.customerId } : null;
}

export type FieldProblem = "missing" | "too_long" | "invalid" | "unknown";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** What was typed in a form, as the action's fields take it: every declared field, trimmed, phones as orders keep them. */
export function readFields(action: Pick<BlockAction, "fields" | "proof">, typed: Readonly<Record<string, string>>): { ok: true; fields: Record<string, string> } | { ok: false; problems: Record<string, FieldProblem> } {
  const declared = formFields(action);
  const problems: Record<string, FieldProblem> = {};
  const fields: Record<string, string> = {};
  for (const name of Object.keys(typed)) if (!Object.hasOwn(declared, name)) problems[name] = "unknown";
  for (const [name, field] of Object.entries(declared)) {
    const value = (Object.hasOwn(typed, name) ? typed[name]! : "").trim();
    fields[name] = value;
    if (value === "") {
      if (field.required) problems[name] = "missing";
    } else if (value.length > (field.maxLength ?? BLOCK_LIMITS.defaultFieldText)) problems[name] = "too_long";
    else if (field.type === "phone") {
      const phone = toLocalAlgerianMobile(value) ?? normalizeAlgerianPhone(value);
      if (phone === null) problems[name] = "invalid";
      else fields[name] = phone;
    } else if ((field.type === "email" && !EMAIL.test(value)) || (field.type === "number" && !/^-?\d{1,15}(?:\.\d{1,6})?$/.test(value))) problems[name] = "invalid";
  }
  return Object.keys(problems).length > 0 ? { ok: false, problems } : { ok: true, fields };
}

const drawn = (block: StorefrontBlock, nodes: readonly BlockNode[]): DrawnNode[] =>
  nodes.map((node) => {
    if (node.type !== "form") return node;
    const { labels, ...form } = node;
    const fields = Object.entries(formFields(block.actions![node.action]!)).map(([name, { type, required = false, maxLength }]) => ({
      name,
      label: labels[name]!,
      type,
      required,
      maxLength: type === "number" ? null : (maxLength ?? BLOCK_LIMITS.defaultFieldText),
    }));
    return { ...form, fields };
  });

export type Described = { readonly ok: true; readonly nodes: readonly DrawnNode[] } | { readonly ok: false; readonly error: string } | { readonly ok: false; readonly closed: Exclude<Opened, { ok: true }> };

/** Runs a block, or one of its actions, and hands back what the theme may draw. */
export async function describeBlock(env: Env, built: BuiltExtension, block: StorefrontBlock, what: string, run: (ctx: Parameters<StorefrontBlock["render"]>[1]) => ReturnType<StorefrontBlock["render"]>): Promise<Described> {
  const opened = await openExtension(built, env);
  if (!opened.ok) return { ok: false, closed: opened };
  const result = await inBackground({ built, env, values: opened.values, budget: BUDGET, seconds: BLOCK_TIMEOUT_MS / 1000, what, shopper: true }, run);
  if (!result.ok) return result;
  const nodes = result.value ?? [];
  const problem = descriptionProblem(nodes, { actions: block.actions, mediaOrigin: mediaDeliveryOf(env).origin });
  if (problem) {
    console.error(`[extension ${built.passport.key}] ${what} was not shown: ${problem}`);
    return { ok: false, error: problem };
  }
  return { ok: true, nodes: drawn(block, nodes) };
}
