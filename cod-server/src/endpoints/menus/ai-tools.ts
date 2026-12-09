/**
 * Menus for AI agents: the store's navigation menus (the header's main-menu,
 * the footer's footer) that a theme shows by handle. Every write goes through
 * the same cod-shared queries as the dashboard's routes and is recorded in
 * the activity log.
 */
import { tool } from "ai";
import { z } from "zod";
import { getDb } from "@/db";
import { ACTIONS, logActivity } from "@/lib/activity";
import { toolOutput } from "@/lib/tool-output-schema";
import type { McpProps } from "@/mcp/props";
import {
  MENU_HANDLE_RE,
  MENU_MAX_ITEMS,
  MENU_PAGE_DESTINATIONS,
  MENU_RESOURCE_DESTINATIONS,
  isMenuUrl,
  type MenuDestination,
} from "../../../../cod-shared/navigation/menus";
import { createMenu, getMenu, listMenus, saveMenuItems, searchMenuDestinations, type MenuItemInput } from "../../../../cod-shared/queries/menus";
import { getStore } from "../../../../cod-shared/queries/stores";

const menuRef = z.string().trim().min(1).max(100).describe("The menu's id or handle (main-menu, footer), from listMenus");

const destinationSchema = z
  .strictObject({
    type: z.enum([...MENU_PAGE_DESTINATIONS, ...MENU_RESOURCE_DESTINATIONS, "url"]),
    ref: z.string().trim().min(1).max(100).optional().describe("For category, collection, product, page or landing: its id, or its handle or slug"),
    url: z.string().trim().max(500).optional().describe('For url: a path of the store ("/pages/faq") or a full https address'),
  })
  .describe(
    'Where the item leads: {"type": "home" | "catalog" | "search" | "trackOrder" | "contact"}, ' +
      '{"type": "category" | "collection" | "product" | "page" | "landing", "ref": "<id, handle or slug>"}, or {"type": "url", "url": "/pages/faq"}',
  );

type ItemInput = { id?: string; label: string; destination: z.infer<typeof destinationSchema>; children?: ItemInput[] };
const itemSchema: z.ZodType<ItemInput> = z.lazy(() =>
  z.strictObject({
    id: z.string().trim().min(1).max(100).optional().describe("An existing item's id, from getMenu: keeps it and its translations"),
    label: z.string().trim().min(1).max(100).describe("In the store's primary language"),
    destination: destinationSchema,
    children: z.array(itemSchema).optional().describe("Items under it; a menu has at most three levels"),
  }),
);

export const listMenusSchema = z.strictObject({});
export const getMenuSchema = z.strictObject({ menu: menuRef });
export const createMenuToolSchema = z.strictObject({
  handle: z.string().trim().toLowerCase().regex(MENU_HANDLE_RE, "lowercase latin letters, digits and hyphens, e.g. footer-help").describe("How a theme names it, e.g. footer-help"),
  title: z.string().trim().min(1).max(100).describe("Its name for the merchant, e.g. Help"),
});
export const saveMenuItemsToolSchema = z.strictObject({
  menu: menuRef,
  items: z.array(itemSchema).describe(`The WHOLE menu, in order: it replaces the menu's items (at most ${MENU_MAX_ITEMS})`),
});
export const findMenuDestinationsSchema = z.strictObject({
  type: z.enum(MENU_RESOURCE_DESTINATIONS),
  query: z.string().trim().max(100).optional().describe("Part of its name, handle or slug; empty lists the first ones"),
});

export const MENU_TOOL_SCHEMAS: Record<string, z.ZodRawShape> = {
  listMenus: listMenusSchema.shape,
  getMenu: getMenuSchema.shape,
  createMenu: createMenuToolSchema.shape,
  saveMenuItems: saveMenuItemsToolSchema.shape,
  findMenuDestinations: findMenuDestinationsSchema.shape,
};

const menuSchema = z.looseObject({
  id: z.string(),
  handle: z.string().describe("How a theme names it"),
  title: z.string(),
  items: z.array(z.looseObject({ id: z.string(), label: z.string(), destination: z.looseObject({ type: z.string() }), destinationStatus: z.string() })),
});

export const MENU_TOOL_OUTPUT_SCHEMAS: Record<string, z.ZodType> = {
  listMenus: toolOutput({ menus: z.array(z.looseObject({ id: z.string(), handle: z.string(), title: z.string(), itemCount: z.number().int() })) }),
  getMenu: toolOutput({ menu: menuSchema }),
  createMenu: toolOutput({ menu: menuSchema, message: z.string() }),
  saveMenuItems: toolOutput({ menu: menuSchema, message: z.string() }),
  findMenuDestinations: toolOutput({ destinations: z.array(z.looseObject({ id: z.string(), label: z.string(), path: z.string(), visible: z.boolean() })) }),
};

const issues = (error: z.ZodError) => error.issues.map((issue) => (issue.path.length ? `${issue.path.join(".")}: ${issue.message}` : issue.message)).join("; ");

export const getMenuTools = (db: ReturnType<typeof getDb>, props: McpProps) => {
  const actor = { id: props.userId, name: props.name || props.email || props.userId, role: props.role };

  async function find(store: string, ref: string) {
    const all = await listMenus(db, store);
    return all.find((menu) => menu.id === ref) ?? all.find((menu) => menu.handle === ref.toLowerCase()) ?? null;
  }

  const notFound = (ref: string) => ({ success: false as const, error: `No menu "${ref}". listMenus gives every menu's id and handle.` });

  async function destinationOf(store: string, input: ItemInput["destination"], where: string): Promise<MenuDestination | string> {
    if ((MENU_PAGE_DESTINATIONS as readonly string[]).includes(input.type)) return { type: input.type as (typeof MENU_PAGE_DESTINATIONS)[number] };
    if (input.type === "url") {
      if (!input.url || !isMenuUrl(input.url)) return `${where}: a url destination needs url, a path of the store ("/pages/faq"), an http(s) address, or a mailto/tel link.`;
      return { type: "url", url: input.url };
    }
    const type = input.type as (typeof MENU_RESOURCE_DESTINATIONS)[number];
    if (!input.ref) return `${where}: a ${type} destination needs ref (its id, handle or slug; findMenuDestinations lists them).`;
    const ref = input.ref;
    const options = await searchMenuDestinations(db, store, type, ref, 50);
    const hit = options.find((option) => option.id === ref) ?? options.find((option) => option.path.split("/").pop() === ref.toLowerCase());
    if (!hit) return `${where}: no ${type} "${ref}". findMenuDestinations with type "${type}" lists them.`;
    return { type, ref: hit.id };
  }

  async function itemsOf(store: string, items: readonly ItemInput[], path: string): Promise<MenuItemInput[] | string> {
    const out: MenuItemInput[] = [];
    for (const [index, item] of items.entries()) {
      const where = `${path}${index + 1}`;
      const destination = await destinationOf(store, item.destination, `item ${where} ("${item.label}")`);
      if (typeof destination === "string") return destination;
      const children = item.children?.length ? await itemsOf(store, item.children, `${where}.`) : [];
      if (typeof children === "string") return children;
      out.push({ ...(item.id ? { id: item.id } : {}), label: item.label, destination, children } as MenuItemInput);
    }
    return out;
  }

  return {
    listMenus: tool({
      description:
        "List the store's navigation menus: the header shows main-menu, the footer's menu columns show footer by default (design_page area:header and area:footer say which). Each with its id, handle, title and item count.",
      inputSchema: z.object({}).passthrough(),
      execute: async () => {
        const store = await getStore(db);
        if (!store) return { success: false, error: "The store is not set up yet." };
        const menus = await listMenus(db, store.id);
        return { success: true, menus: menus.map(({ id, handle, title, itemCount }) => ({ id, handle, title, itemCount })) };
      },
    }),

    getMenu: tool({
      description:
        "One menu with its items in order: each item's id, label (primary language), destination and destinationStatus (ok, or missing/hidden: shoppers do not see that item). " +
        "Item labels in other languages: getTranslations / translateContent with resource menuItem and the item's id.",
      inputSchema: z.object({}).passthrough(),
      execute: async (args) => {
        const parsed = getMenuSchema.safeParse(args ?? {});
        if (!parsed.success) return { success: false, error: `Invalid arguments: ${issues(parsed.error)}. Expected: menu (id or handle).` };
        const store = await getStore(db);
        const hit = store ? await find(store.id, parsed.data.menu) : null;
        if (!store || !hit) return notFound(parsed.data.menu);
        return { success: true, menu: await getMenu(db, store.id, hit.id) };
      },
    }),

    createMenu: tool({
      description:
        "Create an empty menu, then fill it with saveMenuItems. A theme shows it once a section's menu field names its handle (design_edit), e.g. a footer menu column.",
      inputSchema: z.object({}).passthrough(),
      execute: async (args) => {
        const parsed = createMenuToolSchema.safeParse(args ?? {});
        if (!parsed.success) return { success: false, error: `Invalid arguments: ${issues(parsed.error)}. Expected: handle, title.` };
        const store = await getStore(db);
        if (!store) return { success: false, error: "The store is not set up yet." };
        const created = await createMenu(db, store.id, parsed.data);
        if (!created.ok) return { success: false, error: `Another menu already has the handle "${parsed.data.handle}": change that one (getMenu), or pick another handle. Nothing was created.` };
        await logActivity(db, actor, ACTIONS.MENU_CREATED, { type: "menu", id: created.id, label: parsed.data.title }, { handle: parsed.data.handle, via: "mcp" });
        return { success: true, menu: await getMenu(db, store.id, created.id), message: `Menu "${parsed.data.title}" created with the handle ${parsed.data.handle}.` };
      },
    }),

    saveMenuItems: tool({
      description:
        "Replace a menu's items with the WHOLE list as it should read, in order (read it first with getMenu). " +
        "Send each existing item's id to keep it and its translations; an item without an id is new; items left out are removed. " +
        "Labels are in the primary language; translate new ones with translateContent (resource menuItem). Up to three levels with children.",
      inputSchema: z.object({}).passthrough(),
      execute: async (args) => {
        const parsed = saveMenuItemsToolSchema.safeParse(args ?? {});
        if (!parsed.success) return { success: false, error: `Invalid arguments: ${issues(parsed.error)}. Expected: menu (id or handle), items [{id?, label, destination, children?}].` };
        const store = await getStore(db);
        const hit = store ? await find(store.id, parsed.data.menu) : null;
        if (!store || !hit) return notFound(parsed.data.menu);
        const items = await itemsOf(store.id, parsed.data.items, "");
        if (typeof items === "string") return { success: false, error: `${items} Nothing was changed.` };
        const saved = await saveMenuItems(db, store.id, hit.id, items);
        if (!saved.ok) {
          const why =
            saved.reason === "not_found" ? "The menu no longer exists."
            : saved.reason === "too_deep" ? `A menu has at most ${saved.max} levels.`
            : saved.reason === "too_many" ? `A menu has at most ${saved.max} items.`
            : `The item id ${saved.id} is sent twice.`;
          return { success: false, error: `${why} Nothing was changed.` };
        }
        await logActivity(db, actor, ACTIONS.MENU_ITEMS_SAVED, { type: "menu", id: hit.id, label: hit.title }, { via: "mcp" });
        return { success: true, menu: await getMenu(db, store.id, hit.id), message: `Menu "${hit.title}" saved.` };
      },
    }),

    findMenuDestinations: tool({
      description: "Find what a menu item can lead to: the store's categories, collections, products, text pages or landing pages, each with its id, name, public path and whether shoppers see it now.",
      inputSchema: z.object({}).passthrough(),
      execute: async (args) => {
        const parsed = findMenuDestinationsSchema.safeParse(args ?? {});
        if (!parsed.success) return { success: false, error: `Invalid arguments: ${issues(parsed.error)}. Expected: type (${MENU_RESOURCE_DESTINATIONS.join(", ")}), optional query.` };
        const store = await getStore(db);
        if (!store) return { success: false, error: "The store is not set up yet." };
        return { success: true, destinations: await searchMenuDestinations(db, store.id, parsed.data.type, parsed.data.query ?? "", 50) };
      },
    }),
  };
};
