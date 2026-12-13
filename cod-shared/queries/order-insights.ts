/**
 * What an order's page shows beside the order itself, read in one batch:
 * each line's picture, the customer's delivery record and tags, and how
 * deliveries to the order's commune went lately.
 *
 * Every read goes through an index: the lines by order, a variant and a
 * product picture by key, the customer's orders by customer
 * (`idx_orders_customer`), the commune's by commune and date
 * (`orders_commune_created`), each order's parcel by its unique order id.
 */

import { asc, eq, sql } from "drizzle-orm";
import type { AppDb } from "../db/client";
import { customerTagAssignments, customerTags, orderProducts } from "../db/schema";
import type { MediaDelivery } from "../media/delivery";
import type { MediaImage } from "../media/model";
import { firstImage } from "../media/views";
import { COMMUNE_RECORD_DAYS, deliveryRecordOf, type DeliveryRecord } from "../orders/delivery-record";
import { communeStageCounts, customerStageCounts } from "./delivery-records";

export interface OrderInsights {
  /** Each line's picture by line id: its variant's own, else its product's first; null when it has none. */
  linePictures: Map<string, MediaImage | null>;
  customer: DeliveryRecord & { tags: Array<{ id: string; name: string; color: string }> };
  /** Deliveries to the order's commune over the last `COMMUNE_RECORD_DAYS` days; null for an order without a commune. */
  commune: (DeliveryRecord & { days: number }) | null;
}

const pictureJson = (alias: string) => sql.raw(`json_object('key', ${alias}.media_key, 'width', ${alias}.width, 'height', ${alias}.height)`);

export async function getOrderInsights(
  db: AppDb,
  order: { id: string; customerId: string; communeId: string | null },
  delivery: MediaDelivery,
  now: Date = new Date(),
): Promise<OrderInsights> {
  const pictures = db
    .select({
      id: orderProducts.id,
      image: sql<string | null>`coalesce(
        (select ${pictureJson("vi")} from product_variants pv join product_images vi on vi.id = pv.image_id where pv.id = order_products.variant_id and vi.media_key is not null),
        (select ${pictureJson("pi")} from product_images pi where pi.product_id = order_products.product_id and pi.media_key is not null order by pi.position limit 1)
      )`,
    })
    .from(orderProducts)
    .where(eq(orderProducts.orderId, order.id));
  const customerStages = customerStageCounts(db, order.customerId);
  const tags = db
    .select({ id: customerTags.id, name: customerTags.name, color: customerTags.color })
    .from(customerTagAssignments)
    .innerJoin(customerTags, eq(customerTags.id, customerTagAssignments.tagId))
    .where(eq(customerTagAssignments.customerId, order.customerId))
    .orderBy(asc(customerTags.name));

  const since = new Date(now.getTime() - COMMUNE_RECORD_DAYS * 86_400_000).toISOString();
  const [pictureRows, customerRows, tagRows, communeRows] = order.communeId
    ? await db.batch([pictures, customerStages, tags, communeStageCounts(db, order.communeId, since)])
    : [...(await db.batch([pictures, customerStages, tags])), null];

  return {
    linePictures: new Map(pictureRows.map((row) => [row.id, firstImage(row.image, delivery)])),
    customer: { ...deliveryRecordOf(customerRows), tags: tagRows },
    commune: communeRows ? { ...deliveryRecordOf(communeRows), days: COMMUNE_RECORD_DAYS } : null,
  };
}
