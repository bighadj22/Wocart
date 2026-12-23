/**
 * What an extension shows shoppers (experimental). It never runs code on
 * their page and never writes its HTML: it describes a block (a size guide,
 * the points a customer has), the store's server checks the description, and
 * the theme draws it in its own style. The merchant places each block in
 * Studio, on the pages they choose. A form in a block posts to one of its
 * actions, which answers with another description.
 *
 * On a shopper's call `ctx.member` is null and `ctx` only reads: no scope that
 * changes the store, no store database, no Media Library. A block that fails,
 * is slow or describes something it may not shows nothing; the page is served.
 */
import type { ExtensionContext } from "./context.js";
import type { MediaImage } from "./media.js";
import type { Localized } from "./passport.js";

export interface HeadingNode {
  readonly type: "heading";
  readonly text: string;
}
export interface TextNode {
  readonly type: "text";
  readonly text: string;
  /** Smaller and quieter than the page's text. */
  readonly muted?: boolean;
}
export interface ListNode {
  readonly type: "list";
  readonly items: readonly string[];
  readonly numbered?: boolean;
}
export interface TableNode {
  readonly type: "table";
  readonly caption?: string;
  readonly head: readonly string[];
  /** Each as long as `head`; its first cell names the row. */
  readonly rows: readonly (readonly string[])[];
}
/** One of the store's own pictures, as `ctx` gives them. */
export interface ImageNode {
  readonly type: "image";
  readonly image: MediaImage;
  readonly alt: string;
}
export interface LinkNode {
  readonly type: "link";
  readonly label: string;
  /** A page of the store (`/products/robe`), or an `https://` address. */
  readonly href: string;
  readonly look?: "button" | "text";
}
export interface NoticeNode {
  readonly type: "notice";
  readonly text: string;
  readonly tone: "info" | "success" | "warning";
}
/** A title the shopper opens. */
export interface DetailsNode {
  readonly type: "details";
  readonly title: string;
  readonly content: readonly SimpleNode[];
}
/** A form that posts to one of the block's actions. Its fields are the action's; the words are given here, in the shopper's language. */
export interface FormNode {
  readonly type: "form";
  readonly action: string;
  /** Each field's label, by name; with `proof: "order"`, `orderNumber` and `phone` too. */
  readonly labels: Readonly<Record<string, string>>;
  readonly submit: string;
}
export type SimpleNode = HeadingNode | TextNode | ListNode | TableNode | ImageNode | LinkNode | NoticeNode;
export type BlockNode = SimpleNode | DetailsNode | FormNode;

/** The product of the page a block is on. */
export interface BlockProduct {
  readonly id: string;
  readonly name: string;
  readonly handle: string;
  readonly categoryId: string | null;
  readonly tags: readonly string[];
}

export interface BlockRequest {
  /** The page's language, one the store publishes, e.g. `ar`. */
  readonly locale: string;
  readonly product: BlockProduct | null;
}

export interface ActionField {
  readonly type: "text" | "phone" | "email" | "number";
  readonly required?: boolean;
  /** 200 when left out; at most 1000. Not for a number. */
  readonly maxLength?: number;
}

export interface ActionRequest extends BlockRequest {
  /** Every declared field, trimmed; empty when it was left empty. Phones as the store writes them, numbers as text. */
  readonly fields: Readonly<Record<string, string>>;
  /** With `proof: "order"`: the shopper's own order. Null without. */
  readonly order: { readonly id: string; readonly number: string; readonly customerId: string } | null;
}

export interface BlockAction {
  readonly fields?: Readonly<Record<string, ActionField>>;
  /**
   * `order`: the shopper gives an order number and the phone it was placed
   * with, and the action runs only when they match. Anything about one
   * customer is shown only behind it: a phone alone is not a secret.
   */
  readonly proof?: "order";
  run(request: ActionRequest, ctx: ExtensionContext): readonly BlockNode[] | Promise<readonly BlockNode[]>;
}

export interface StorefrontBlock {
  /** What the merchant sees when choosing it. */
  readonly label: Localized;
  readonly about?: Localized;
  /** `product`: it shows only on a page with a product. */
  readonly needs?: "product";
  /** An empty list or null shows nothing. Part of the page, so the page's cache keeps it: nothing about one shopper belongs here. */
  render(request: BlockRequest, ctx: ExtensionContext): readonly BlockNode[] | null | Promise<readonly BlockNode[] | null>;
  readonly actions?: Readonly<Record<string, BlockAction>>;
}

export type StorefrontBlocks = Readonly<Record<string, StorefrontBlock>>;

export const BLOCK_LIMITS = { blocks: 10, actions: 5, fields: 10, nodes: 60, text: 2000, label: 200, items: 60, columns: 12, rows: 60, bytes: 64 * 1024, fieldText: 1000, defaultFieldText: 200 } as const;
/** Milliseconds a block or an action has to answer a shopper. */
export const BLOCK_TIMEOUT_MS = 3000;
/** The fields an action with `proof: "order"` adds, in this order. */
export const PROOF_FIELDS: Readonly<Record<"orderNumber" | "phone", ActionField>> = { orderNumber: { type: "text", required: true, maxLength: 64 }, phone: { type: "phone", required: true, maxLength: 40 } };

const NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const FIELD = /^[a-z][a-zA-Z0-9]{0,47}$/;
const FIELD_TYPES = ["text", "phone", "email", "number"];
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const missing = (where: string, label: unknown): string[] =>
  ["ar", "en", "fr"].filter((language) => !isRecord(label) || typeof label[language] !== "string" || (label[language] as string).trim() === "").map((language) => `${where} has no ${language} text`);

/** Every problem with the blocks an extension declares; empty when they are accepted. */
export function checkStorefrontBlocks(blocks: unknown): string[] {
  if (blocks === undefined) return [];
  if (!isRecord(blocks)) return ["its storefront blocks are { name: block }"];
  const problems: string[] = [];
  const names = Object.keys(blocks);
  if (names.length > BLOCK_LIMITS.blocks) problems.push(`it declares ${names.length} storefront blocks; at most ${BLOCK_LIMITS.blocks}`);
  for (const name of names) {
    const where = `its storefront block "${name}"`;
    const block = blocks[name];
    if (!NAME.test(name) || name.length > 48) problems.push(`${where} must be named with 1–48 lowercase letters, digits and single hyphens, starting with a letter`);
    if (!isRecord(block)) {
      problems.push(`${where} is { label, render }`);
      continue;
    }
    problems.push(...missing(where, block.label));
    if (block.about !== undefined) problems.push(...missing(`${where}'s about`, block.about));
    if (block.needs !== undefined && block.needs !== "product") problems.push(`${where} needs "product" or nothing`);
    if (typeof block.render !== "function") problems.push(`${where} has no render function`);
    for (const extra of Object.keys(block).filter((key) => !["label", "about", "needs", "render", "actions"].includes(key))) problems.push(`${where} has "${extra}", which a block does not take`);
    if (block.actions === undefined) continue;
    if (!isRecord(block.actions)) {
      problems.push(`${where}'s actions are { name: action }`);
      continue;
    }
    const actions = Object.entries(block.actions);
    if (actions.length > BLOCK_LIMITS.actions) problems.push(`${where} has ${actions.length} actions; at most ${BLOCK_LIMITS.actions}`);
    for (const [action, declared] of actions) problems.push(...actionProblems(`${where}, action "${action}"`, action, declared));
  }
  return problems;
}

function actionProblems(where: string, name: string, action: unknown): string[] {
  const problems: string[] = [];
  if (!NAME.test(name) || name.length > 48) problems.push(`${where} must be named with 1–48 lowercase letters, digits and single hyphens, starting with a letter`);
  if (!isRecord(action) || typeof action.run !== "function") return [...problems, `${where} has no run function`];
  if (action.proof !== undefined && action.proof !== "order") problems.push(`${where}: its proof is "order" or left out`);
  if (action.fields === undefined) return problems;
  if (!isRecord(action.fields)) return [...problems, `${where}: its fields are { name: { type } }`];
  const fields = Object.entries(action.fields);
  if (fields.length > BLOCK_LIMITS.fields) problems.push(`${where} has ${fields.length} fields; at most ${BLOCK_LIMITS.fields}`);
  for (const [field, declared] of fields) {
    if (!FIELD.test(field)) problems.push(`${where}: its field "${field}" must be 1–48 letters and digits, starting with a lowercase letter`);
    if (action.proof === "order" && Object.hasOwn(PROOF_FIELDS, field)) problems.push(`${where}: "${field}" is the proof's own field`);
    if (!isRecord(declared) || !FIELD_TYPES.includes(declared.type as string)) problems.push(`${where}: its field "${field}" must have a type: ${FIELD_TYPES.join(", ")}`);
    else if (declared.maxLength !== undefined && (declared.type === "number" || !Number.isSafeInteger(declared.maxLength) || (declared.maxLength as number) < 1 || (declared.maxLength as number) > BLOCK_LIMITS.fieldText)) {
      problems.push(`${where}: its field "${field}" may be 1 to ${BLOCK_LIMITS.fieldText} characters long`);
    }
  }
  return problems;
}

/** The fields an action's form has, the proof's first. */
export const formFields = (action: Pick<BlockAction, "fields" | "proof">): Readonly<Record<string, ActionField>> => ({ ...(action.proof === "order" ? PROOF_FIELDS : {}), ...action.fields });

/** Whether a link is one a shopper may be sent to: a page of the store, or an https address without credentials. */
export function isBlockLink(href: unknown): href is string {
  if (typeof href !== "string" || href.length > 2000 || /[\u0000-\u0020\u007f\\]/.test(href)) return false;
  if (href.startsWith("/")) return !href.startsWith("//");
  if (!URL.canParse(href)) return false;
  const url = new URL(href);
  return url.protocol === "https:" && href.startsWith("https://") && url.username === "" && url.password === "";
}

export interface DescriptionRules {
  readonly actions?: StorefrontBlock["actions"];
  /** Where the store's media is served from; an image of anywhere else is refused. */
  readonly mediaOrigin: string;
}

/** The first problem with what a block or an action described, or null when the theme may draw it. */
export function descriptionProblem(described: unknown, rules: DescriptionRules): string | null {
  if (!Array.isArray(described)) return "a block describes a list of nodes";
  let count = 0;
  const text = (value: unknown, max: number = BLOCK_LIMITS.text) => typeof value === "string" && value.trim() !== "" && value.length <= max;
  const check = (node: unknown, where: string, nested: boolean): string | null => {
    count += 1;
    if (count > BLOCK_LIMITS.nodes) return `it describes more than ${BLOCK_LIMITS.nodes} nodes`;
    if (!isRecord(node)) return `${where} is not a node`;
    const only = (...keys: string[]) => {
      const extra = Object.keys(node).find((key) => key !== "type" && !keys.includes(key));
      return extra === undefined ? null : `${where} has "${extra}", which a ${String(node.type)} does not take`;
    };
    const flag = (name: string) => node[name] === undefined || typeof node[name] === "boolean";
    switch (node.type) {
      case "heading":
        return only("text") ?? (text(node.text, BLOCK_LIMITS.label) ? null : `${where} needs a text of at most ${BLOCK_LIMITS.label} characters`);
      case "text":
        return only("text", "muted") ?? (text(node.text) && flag("muted") ? null : `${where} needs a text of at most ${BLOCK_LIMITS.text} characters`);
      case "list": {
        const { items } = node;
        return only("items", "numbered") ?? (Array.isArray(items) && items.length > 0 && items.length <= BLOCK_LIMITS.items && items.every((item) => text(item)) && flag("numbered") ? null : `${where} needs 1 to ${BLOCK_LIMITS.items} items, each a text`);
      }
      case "table": {
        const { head, rows, caption } = node;
        const cells = (row: unknown): row is string[] => Array.isArray(row) && row.every((cell) => typeof cell === "string" && cell.length <= BLOCK_LIMITS.label);
        const refused = only("caption", "head", "rows");
        if (refused) return refused;
        if (caption !== undefined && !text(caption, BLOCK_LIMITS.label)) return `${where}'s caption is a text of at most ${BLOCK_LIMITS.label} characters`;
        if (!cells(head) || head.length < 1 || head.length > BLOCK_LIMITS.columns) return `${where} needs a head of 1 to ${BLOCK_LIMITS.columns} texts`;
        return Array.isArray(rows) && rows.length > 0 && rows.length <= BLOCK_LIMITS.rows && rows.every((row) => cells(row) && row.length === head.length) ? null : `${where} needs 1 to ${BLOCK_LIMITS.rows} rows, each as long as its head`;
      }
      case "image": {
        const { image, alt } = node;
        const refused = only("image", "alt");
        if (refused) return refused;
        if (!isRecord(image) || typeof image.key !== "string" || typeof image.url !== "string" || !image.url.startsWith(`${rules.mediaOrigin}/`)) return `${where} is not one of the store's own pictures`;
        return typeof alt === "string" && alt.length <= BLOCK_LIMITS.label ? null : `${where} needs an alt text, empty for a decoration`;
      }
      case "link":
        return only("label", "href", "look") ?? (!text(node.label, BLOCK_LIMITS.label) ? `${where} needs a label` : !isBlockLink(node.href) ? `${where} leads to "${String(node.href).slice(0, 100)}": give a page of the store or an https address` : node.look === undefined || node.look === "button" || node.look === "text" ? null : `${where} looks like a "button" or a "text"`);
      case "notice":
        return only("text", "tone") ?? (text(node.text) && ["info", "success", "warning"].includes(node.tone as string) ? null : `${where} needs a text and a tone: info, success or warning`);
      case "details": {
        const refused = nested ? `${where} is inside another details` : only("title", "content");
        if (refused) return refused;
        if (!text(node.title, BLOCK_LIMITS.label)) return `${where} needs a title`;
        if (!Array.isArray(node.content) || node.content.length === 0) return `${where} needs its content`;
        for (const [index, child] of node.content.entries()) {
          const problem = check(child, `${where}, node ${index + 1}`, true);
          if (problem) return problem;
        }
        return null;
      }
      case "form": {
        const refused = nested ? `${where} is a form inside a details` : only("action", "labels", "submit");
        if (refused) return refused;
        const action = typeof node.action === "string" && Object.hasOwn(rules.actions ?? {}, node.action) ? rules.actions![node.action]! : null;
        if (!action) return `${where} posts to "${String(node.action)}", which is not one of the block's actions`;
        if (!text(node.submit, BLOCK_LIMITS.label)) return `${where} needs the words of its button`;
        const { labels } = node;
        const unlabelled = Object.keys(formFields(action)).find((field) => !isRecord(labels) || !Object.hasOwn(labels, field) || !text(labels[field], BLOCK_LIMITS.label));
        return unlabelled === undefined ? null : `${where} has no label for "${unlabelled}"`;
      }
      default:
        return `${where} is a "${String(node.type)}", which is not a node`;
    }
  };
  for (const [index, node] of described.entries()) {
    const problem = check(node, `node ${index + 1}`, false);
    if (problem) return problem;
  }
  return new TextEncoder().encode(JSON.stringify(described)).byteLength > BLOCK_LIMITS.bytes ? `it describes more than ${BLOCK_LIMITS.bytes / 1024} KB` : null;
}
