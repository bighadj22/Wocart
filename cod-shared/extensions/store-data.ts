/**
 * The products and customers an extension reads (experimental), built by D1
 * in the shape the contract gives (`ProductSnapshot`, `CustomerSnapshot`):
 * what the merchant shows and sells, never what it costs them. Orders,
 * shipments and reviews come in their Business Events' own snapshots
 * (`events/snapshots`).
 */
import { sql } from "drizzle-orm";
import type { CustomerSnapshot, ProductSnapshot } from "../../wocart-extension/src/data";
import { instantSql, moneySql, SqlJson } from "../events/snapshots";
import { variantLabel } from "../i18n/translations";
import type { MediaDelivery } from "../media/delivery";
import { imageOf } from "../media/views";
import { customerTotals } from "../queries/customers";

type StoredProduct = Omit<ProductSnapshot, "image" | "variants"> & {
  image: { key: string; width: number | null; height: number | null } | null;
  variants: Omit<ProductSnapshot["variants"][number], "label">[];
};

const flag = (condition: ReturnType<typeof sql>) => sql`json(case when ${condition} then 'true' else 'false' end)`;
const reducedFrom = (column: ReturnType<typeof sql>) => sql`case when ${column} is null then null else ${moneySql(column)} end`;

/** The product of each row read `from products`. */
export const productJson = new SqlJson<StoredProduct>(sql`json_object(
  'id', products.id,
  'name', products.name,
  'handle', products.handle,
  'status', lower(products.status),
  'inStore', ${flag(sql`products.status = 'ACTIVE' and products.visibility and products.show_in_store`)},
  'price', ${moneySql(sql`products.price`)},
  'compareAtPrice', ${reducedFrom(sql`products.compare_at_price`)},
  'sku', case when products.has_variants then null else products.sku end,
  'inventory', case when products.has_variants or not products.track_inventory then null else products.inventory end,
  'lowStockThreshold', products.low_stock_threshold,
  'image', json((select json_object('key', i.media_key, 'width', i.width, 'height', i.height) from product_images i where i.product_id = products.id and i.type = 1 and i.media_key is not null order by i.position limit 1)),
  'tags', case when json_valid(products.tags) and json_type(products.tags) = 'array' then json(products.tags) else json('[]') end,
  'variants', case when not products.has_variants then json('[]') else json((select json_group_array(json(variant)) from (
    select json_object(
      'id', v.id,
      'options', json(v.variations),
      'sku', v.sku,
      'price', ${moneySql(sql`v.price`)},
      'compareAtPrice', ${reducedFrom(sql`v.compare_at_price`)},
      'inventory', case when products.track_inventory then v.inventory else null end,
      'lowStockThreshold', v.low_stock_threshold,
      'active', ${flag(sql`v.active`)}
    ) as variant
    from product_variants v where v.product_id = products.id order by v.position, v.id
  ))) end,
  'createdAt', ${instantSql(sql`products.created_at`)},
  'updatedAt', ${instantSql(sql`products.updated_at`)}
)`);

export function readProduct(json: string, delivery: MediaDelivery): ProductSnapshot {
  const { image, variants, ...product } = JSON.parse(json) as StoredProduct;
  return { ...product, image: image && imageOf(image.key, delivery, image), variants: variants.map((variant) => ({ ...variant, label: variantLabel(variant.options) })) };
}

/** The customer of each row read `from customers`. */
export const customerJson = new SqlJson<CustomerSnapshot>(sql`json_object(
  'id', customers.id,
  'name', customers.name,
  'phone', customers.phone,
  'otherPhone', customers.phone2,
  'email', customers.email,
  'wilaya', json((select json_object('id', w.id, 'name', w.name, 'nameAr', w.name_ar) from wilayas w where w.id = customers.wilaya_id)),
  'commune', json((select json_object('id', c.id, 'name', c.name, 'nameAr', c.name_ar) from communes c where c.id = customers.commune_id)),
  'address', customers.address,
  'orders', json_object(
    'placed', ${customerTotals.totalOrders},
    'delivered', (select count(*) from orders o join shipments s on s.order_id = o.id where o.customer_id = customers.id and s.delivered_at is not null),
    'lastAt', ${instantSql(sql`${customerTotals.lastOrderAt}`)}
  ),
  'spent', ${moneySql(sql`${customerTotals.totalSpent}`)},
  'createdAt', ${instantSql(sql`customers.created_at`)}
)`);
