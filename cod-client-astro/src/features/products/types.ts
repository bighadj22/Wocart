import type { MediaImage } from "../../../../cod-shared/media/model";

export type ProductType = "PHYSICAL" | "DIGITAL";
export type ProductStatus = "DRAFT" | "ACTIVE" | "ARCHIVED";
/** How a product description is stored. Mirrors the API enum — see ADR 0002. */
export type DescriptionFormat = "text" | "html";

export interface ProductCategory {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  parentId?: string | null;
  image?: MediaImage | null;
  position: number;
  productsCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface ShippingProfile {
  id: string;
  name: string;
  isDefault: boolean;
}

export interface VariantOptionValue {
  value: string;
  hexColor?: string | null;
}

export interface VariantOption {
  name: string;
  values: VariantOptionValue[];
}

export interface ProductVariant {
  id: string;
  productId: string;
  variations: Record<string, string>;
  currency: string;
  price: number;
  compareAtPrice?: number | null;
  /** What one unit costs the merchant; null uses the product's cost. */
  costPrice?: number | null;
  sku?: string | null;
  barcode?: string | null;
  inventory: number;
  lowStockThreshold?: number;
  weightKg?: number | null;
  imageId?: string | null;
  isDefault: boolean;
  active: boolean;
  position: number;
  createdAt: string;
  updatedAt: string;
}

export interface Product {
  id: string;
  name: string;
  description?: string | null;
  descriptionFormat?: DescriptionFormat;
  handle: string;
  currency: string;
  price: number;
  compareAtPrice?: number | null;
  costPrice?: number | null;
  type: ProductType;
  hasVariants: boolean;
  variantOptions?: VariantOption[] | null;
  sku?: string | null;
  inventory: number;
  lowStockThreshold?: number;
  trackInventory: boolean;
  categoryId?: string | null;
  shippingProfileId?: string | null;
  /** Null: search engines read the name. */
  metaTitle?: string | null;
  /** Null: search engines read the description, shortened. */
  metaDescription?: string | null;
  tags: string[];
  visibility: boolean;
  status: ProductStatus;
  showInStore: boolean;
  /** The collections the product is in (only on a single product's read). */
  collectionIds?: string[];
  publishedAt?: string | null;
  category?: ProductCategory | null;
  variants: ProductVariant[];
  images: ProductImage[];
  variantsCount?: number;
  totalInventory?: number;
  primaryImage?: MediaImage | null;
  reviewCount?: number;
  avgRating?: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProductImage {
  id: string;
  productId: string;
  key: string;
  url: string;
  width: number | null;
  height: number | null;
  altText?: string | null;
  position: number;
  createdAt: string;
  updatedAt: string;
}

export type StockMovementType =
  | "PURCHASE"
  | "ADJUSTMENT_ADD"
  | "ADJUSTMENT_REMOVE"
  | "ORDER_DEDUCTED"
  | "ORDER_CANCELLED"
  | "ORDER_RETURNED"
  | "OFFLINE_SALE"
  | "COUNT";

export interface StockMovement {
  id: string;
  productId: string;
  variantId: string | null;
  type: StockMovementType;
  delta: number;
  qtyBefore: number;
  qtyAfter: number;
  reason: string | null;
  reference: string | null;
  createdBy: string;
  createdByName: string;
  createdAt: string;
}

export interface StockAlertItem {
  productId: string;
  variantId: string | null;
  productName: string;
  variantLabel: string | null;
  sku: string | null;
  /** What one unit sells for. */
  price: number;
  inventory: number;
  lowStockThreshold: number;
  isOutOfStock: boolean;
  updatedAt: string;
}

export interface StockListItem extends StockAlertItem {
  /** The variant's own picture, else the product's first one. */
  image: MediaImage | null;
}

/** What the whole stock comes to, whatever the list is narrowed to. */
export interface StockSummary {
  totalSkus: number;
  outOfStockCount: number;
  lowStockCount: number;
  totalInventoryValue: number;
}

export interface StockCount {
  productId: string;
  variantId: string | null;
  /** The stock shown when it was counted. */
  seen: number;
  inventory: number;
}

/** A count that was not written, as the stock was no longer the one seen; `inventory` is null once it is gone. */
export interface StockMoved {
  productId: string;
  variantId: string | null;
  inventory: number | null;
}

export interface StockHistoryResponse {
  movements: StockMovement[];
  total: number;
}

export interface AdjustStockInput {
  type: StockMovementType;
  delta: number;
  reason?: string;
}

export interface StockAdjustStockResult {
  movement: StockMovement;
  currentInventory: number;
}

export interface VariantOptionFormState {
  id: string;
  name: string;
  values: VariantOptionValueFormState[];
}

export interface VariantOptionValueFormState {
  id: string;
  value: string;
  hexColor: string;
}

export interface ProductFormValues {
  name: string;
  description: string;
  handle: string;
  sku: string;
  categoryId: string;
  shippingProfileId: string;
  price: string;
  compareAtPrice: string;
  costPrice: string;
  status: ProductStatus;
  trackInventory: boolean;
  inventory: string;
  lowStockThreshold: string;
  hasVariants: boolean;
}

/** What removing a product takes with it, and what stays, as the server reads it. */
export interface ProductRemoval {
  id: string;
  name: string;
  variants: number;
  images: number;
  reviews: number;
  offers: number;
  landingPages: number;
  landingPageOrders: number;
  orderLines: number;
  ordersToShip: number;
}
