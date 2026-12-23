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
    readonly order: {
        readonly id: string;
        readonly number: string;
        readonly customerId: string;
    } | null;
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
export declare const BLOCK_LIMITS: {
    readonly blocks: 10;
    readonly actions: 5;
    readonly fields: 10;
    readonly nodes: 60;
    readonly text: 2000;
    readonly label: 200;
    readonly items: 60;
    readonly columns: 12;
    readonly rows: 60;
    readonly bytes: number;
    readonly fieldText: 1000;
    readonly defaultFieldText: 200;
};
/** Milliseconds a block or an action has to answer a shopper. */
export declare const BLOCK_TIMEOUT_MS = 3000;
/** The fields an action with `proof: "order"` adds, in this order. */
export declare const PROOF_FIELDS: Readonly<Record<"orderNumber" | "phone", ActionField>>;
/** Every problem with the blocks an extension declares; empty when they are accepted. */
export declare function checkStorefrontBlocks(blocks: unknown): string[];
/** The fields an action's form has, the proof's first. */
export declare const formFields: (action: Pick<BlockAction, "fields" | "proof">) => Readonly<Record<string, ActionField>>;
/** Whether a link is one a shopper may be sent to: a page of the store, or an https address without credentials. */
export declare function isBlockLink(href: unknown): href is string;
export interface DescriptionRules {
    readonly actions?: StorefrontBlock["actions"];
    /** Where the store's media is served from; an image of anywhere else is refused. */
    readonly mediaOrigin: string;
}
/** The first problem with what a block or an action described, or null when the theme may draw it. */
export declare function descriptionProblem(described: unknown, rules: DescriptionRules): string | null;
