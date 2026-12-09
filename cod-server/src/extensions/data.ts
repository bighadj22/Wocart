/**
 * The store data an extension reads (experimental), each area only with its
 * scope: an area it may not read is absent. Data comes in the shapes the
 * store's Business Events carry (`cod-shared/events/snapshots`), the same an
 * outside service receives, so they hold across releases and never show the
 * store's own columns, costs or internals.
 *
 * A change goes through the writer the dashboard uses, under the same
 * lifecycle, recording its Business Event with the extension's key. It names
 * the order as the extension read it, so it never overwrites a change made
 * since.
 */
import { and, desc, eq, lt, or, sql } from "drizzle-orm";
import type { AppDb } from "@/db";
import { orders } from "@/db/schema";
import { SCOPES } from "../../../cod-shared/rbac/scopes";
import { ORDER_STATUSES, isOrderStatus, statusMovedOn, type OrderStatus } from "../../../cod-shared/orders/lifecycle";
import { orderSnapshot, type OrderSnapshot } from "../../../cod-shared/events/snapshots";
import { MAX_LANDING_IMAGE_GAP, type ExtensionData, type LandingPagesData, type LandingPageView, type OrdersData, type SeenOrderSnapshot, type StatusChange } from "../../../wocart-extension/src/data";
import { ExtensionError } from "../../../wocart-extension/src/routes";
import type { MediaDelivery } from "../../../cod-shared/media/delivery";
import type { MediaLibrary } from "../../../cod-shared/media/library";
import { MediaError } from "../../../cod-shared/media/errors";
import {
  addLandingPageImage,
  deleteLandingPageImage,
  getLandingPageImage,
  getLandingPageImages,
  getLandingPageRow,
  landingImageOrderProblem,
  reorderLandingPageImages,
  updateLandingPage,
} from "../../../cod-shared/queries/landing-pages";
import { mediaRefusal } from "./media";
import type { Author } from "../../../cod-shared/events/actor";
import { updateOrderStatus } from "../../../cod-shared/queries/orders";
import { getOrderShipment } from "../../../cod-shared/shipments/queries";
import { transitionVerdict } from "@/endpoints/orders/transitions";
import { ACTIONS, logActivity } from "@/lib/activity";
import type { AuthUser } from "@/types";

export type ExtensionDataCode = "INVALID_ID" | "INVALID_QUERY" | "INVALID_CURSOR";

export class ExtensionDataError extends Error {
  constructor(
    readonly code: ExtensionDataCode,
    message: string,
  ) {
    super(message);
    this.name = "ExtensionDataError";
  }
}

const fail = (code: ExtensionDataCode, message: string): never => {
  throw new ExtensionDataError(code, message);
};

export const DATA_PAGE_SIZE = 100;

export type { DataPage, ExtensionData, LandingPagesData, LandingPageView, OrdersData, SeenOrderSnapshot, StatusChange } from "../../../wocart-extension/src/data";

/** Who a change is made by: the member or the system, through the extension. */
export interface DataAuthor {
  readonly author: Author & { extension: string };
  /** The member, for the store's activity log; null for the system. */
  readonly member: Pick<AuthUser, "id" | "name" | "role"> | null;
}

const ID = /^[^\u0000-\u001f\u007f]{1,128}$/;
const checkId = (id: unknown): string => (typeof id === "string" && ID.test(id) ? id : fail("INVALID_ID", "An id is 1 to 128 characters, none of them control characters"));

interface Position {
  c: string;
  i: string;
}

const encode = (position: Position): string => btoa(JSON.stringify(position)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

function decode(cursor: string): Position {
  let position: Position;
  try {
    if (cursor.length > 512) throw new Error();
    position = JSON.parse(atob(cursor.replace(/-/g, "+").replace(/_/g, "/"))) as Position;
  } catch {
    return fail("INVALID_CURSOR", "This cursor is not one a list returned");
  }
  if (!position || typeof position.c !== "string" || typeof position.i !== "string") fail("INVALID_CURSOR", "This cursor is not one a list returned");
  return position;
}

function ordersData(db: AppDb, scopes: ReadonlySet<string>, by: DataAuthor): OrdersData {
  const snapshot = orderSnapshot(sql`${orders.id}`).sql;
  const get = async (id: string) => {
    const row = await db.select({ snapshot }).from(orders).where(eq(orders.id, checkId(id))).get();
    return row ? (JSON.parse(row.snapshot as string) as OrderSnapshot) : null;
  };
  const setStatus = async (seen: SeenOrderSnapshot, status: OrderStatus): Promise<StatusChange> => {
    if (!seen || typeof seen !== "object" || !isOrderStatus(seen.status) || !Number.isSafeInteger(seen.unansweredCalls)) {
      fail("INVALID_QUERY", "A change names the order as it was read: { id, status, unansweredCalls }");
    }
    const id = checkId(seen.id);
    if (!isOrderStatus(status)) fail("INVALID_QUERY", `"${String(status)}" is not an order status`);
    const order = await db.select({ status: orders.status }).from(orders).where(eq(orders.id, id)).get();
    if (!order) return { ok: false, reason: "not_found" };
    const facts = { status: seen.status, unansweredCalls: seen.unansweredCalls };
    if (statusMovedOn(order, facts)) return { ok: false, reason: "changed" };
    const verdict = transitionVerdict(order.status, Boolean(await getOrderShipment(db, id)), status);
    if (!verdict.ok) return verdict.code === "ORDER_HAS_SHIPMENT" ? { ok: false, reason: "has_shipment" } : { ok: false, reason: "not_allowed", allowed: verdict.allowed };
    const change = await updateOrderStatus(db, id, status, by.author, facts);
    if (!change.ok) return { ok: false, reason: change.reason === "not_found" ? "not_found" : change.reason === "has_shipment" ? "has_shipment" : "changed" };
    if (by.member) await logActivity(db, by.member, ACTIONS.ORDER_STATUS_CHANGED, { type: "order", id }, { from: order.status, to: status, extension: by.author.extension });
    return { ok: true, order: (await get(id))! };
  };
  return {
    get,
    async list(query = {}) {
      if (!query || typeof query !== "object") fail("INVALID_QUERY", "A list query is { status?, limit?, cursor? }");
      const { status, limit = 50, cursor } = query;
      if (!Number.isInteger(limit) || limit < 1 || limit > DATA_PAGE_SIZE) fail("INVALID_QUERY", `A page holds 1 to ${DATA_PAGE_SIZE} orders`);
      if (status !== undefined && !(ORDER_STATUSES as readonly unknown[]).includes(status)) fail("INVALID_QUERY", `"${String(status)}" is not an order status`);
      const after = cursor ? decode(cursor) : null;
      const rows = await db
        .select({ snapshot, createdAt: orders.createdAt, id: orders.id })
        .from(orders)
        .where(
          and(
            status ? eq(orders.status, status) : undefined,
            after ? or(lt(orders.createdAt, after.c), and(eq(orders.createdAt, after.c), lt(orders.id, after.i))) : undefined,
          ),
        )
        .orderBy(desc(orders.createdAt), desc(orders.id))
        .limit(limit + 1)
        .all();
      const items = rows.slice(0, limit);
      const last = items.at(-1);
      return {
        items: items.map((row) => JSON.parse(row.snapshot as string) as OrderSnapshot),
        cursor: rows.length > limit && last ? encode({ c: last.createdAt, i: last.id }) : null,
      };
    },
    ...(scopes.has(SCOPES.ORDERS_UPDATE) ? { setStatus } : {}),
  };
}

/** What landing pages need of the store's media: how browsers fetch it, and its library (a ready check, releasing a file). */
export interface DataMedia {
  readonly delivery: MediaDelivery;
  library(): MediaLibrary;
}

const LANDING_NOT_FOUND = () => new ExtensionError(404, "LANDING_PAGE_NOT_FOUND", "Landing page not found");

function landingPagesData(db: AppDb, scopes: ReadonlySet<string>, by: DataAuthor, media: DataMedia): LandingPagesData {
  const page = async (id: string) => {
    const row = await getLandingPageRow(db, checkId(id));
    return row && row.status !== "archived" ? row : null;
  };
  const view = async (row: NonNullable<Awaited<ReturnType<typeof page>>>): Promise<LandingPageView> => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    status: row.status as LandingPageView["status"],
    path: `/lp/${row.slug}`,
    imageGap: row.imageGap,
    images: await getLandingPageImages(db, row.id, media.delivery),
  });
  const existing = async (id: string) => (await page(id)) ?? (() => { throw LANDING_NOT_FOUND(); })();
  const changed = async (id: string, what: string) => {
    if (by.member) await logActivity(db, by.member, ACTIONS.LANDING_PAGE_UPDATED, { type: "landing_page", id }, { changed: what, extension: by.author.extension });
  };
  const refusing = async <T>(work: () => Promise<T>): Promise<T> => {
    try {
      return await work();
    } catch (error) {
      throw mediaRefusal(error);
    }
  };
  const manage: Omit<Required<LandingPagesData>, "get"> = {
    async setImageGap(id, gap) {
      if (!Number.isInteger(gap) || gap < 0 || gap > MAX_LANDING_IMAGE_GAP) fail("INVALID_QUERY", `The gap between images is a whole number of pixels from 0 to ${MAX_LANDING_IMAGE_GAP}`);
      const row = await existing(id);
      await updateLandingPage(db, row.id, { imageGap: gap });
      await changed(row.id, "image_gap");
      return view({ ...row, imageGap: gap });
    },
    async addImage(id, image) {
      if (!image || typeof image !== "object" || typeof image.mediaKey !== "string") fail("INVALID_QUERY", "An image names a ready mediaKey of the store's Media Library");
      const altText = image.altText ?? null;
      if (altText !== null && (typeof altText !== "string" || altText.length > 300)) fail("INVALID_QUERY", "Alt text is at most 300 characters");
      if (image.position !== undefined && (!Number.isInteger(image.position) || image.position < 1)) fail("INVALID_QUERY", "A position is a whole number from 1");
      const row = await existing(id);
      const file = await refusing(() => media.library().ready(image.mediaKey));
      await addLandingPageImage(db, row.id, { mediaKey: file.key, altText, position: image.position, width: file.width, height: file.height }, media.delivery);
      await changed(row.id, "images");
      return view(row);
    },
    async reorderImages(id, imageIds) {
      if (!Array.isArray(imageIds) || imageIds.length < 1 || imageIds.length > 200 || !imageIds.every((imageId) => typeof imageId === "string" && imageId.length <= 64)) {
        fail("INVALID_QUERY", "An order lists every image's id, 1 to 200 of them");
      }
      const row = await existing(id);
      const current = await getLandingPageImages(db, row.id, media.delivery);
      if (landingImageOrderProblem(current.map((image) => image.id), imageIds)) throw new ExtensionError(409, "LANDING_IMAGES_CHANGED", "An order names each of the page's images once, and no other");
      await reorderLandingPageImages(db, row.id, [...imageIds], media.delivery);
      await changed(row.id, "images");
      return view(row);
    },
    async removeImage(id, imageId) {
      const row = await existing(id);
      const image = await getLandingPageImage(db, row.id, checkId(imageId));
      if (!image) throw new ExtensionError(404, "LANDING_IMAGE_NOT_FOUND", "Image not found");
      await deleteLandingPageImage(db, row.id, image.id);
      try {
        await media.library().release([image.mediaKey]);
      } catch (error) {
        if (!(error instanceof MediaError)) throw error;
        console.error(`[extension ${by.author.extension}] image ${image.id} of landing page ${row.id}: its file is not released now (${error.reason}); the sweep forgets it`);
      }
      await changed(row.id, "images");
      return view(row);
    },
  };
  return {
    async get(id) {
      const row = await page(id);
      return row ? view(row) : null;
    },
    ...(scopes.has(SCOPES.LANDING_PAGES_MANAGE) ? manage : {}),
  };
}

/** The store data these scopes open; the scopes are the ones both the extension and its member hold. */
export function extensionData(db: AppDb, scopes: ReadonlySet<string>, by: DataAuthor, media?: DataMedia): ExtensionData {
  return Object.freeze({
    ...(scopes.has(SCOPES.ORDERS_READ) ? { orders: Object.freeze(ordersData(db, scopes, by)) } : {}),
    ...(media && scopes.has(SCOPES.LANDING_PAGES_READ) ? { landingPages: Object.freeze(landingPagesData(db, scopes, by, media)) } : {}),
  });
}
