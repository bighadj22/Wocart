import { Package } from "lucide-react";
import type { MediaImage } from "../../../../../cod-shared/media/model";
import { ProductPicture } from "./ProductPicture";

/** A product's small square picture, or a quiet package icon when it has none. */
export function ProductThumbnail({ image, size, alt = "" }: { image: MediaImage | null | undefined; size: "sm" | "md"; alt?: string }) {
  return (
    <span className={`grid shrink-0 place-items-center overflow-hidden rounded-lg bg-muted shadow-card ${size === "sm" ? "size-9" : "size-11"}`}>
      {image ? <ProductPicture src={image.url} alt={alt} /> : <Package size={size === "sm" ? 15 : 18} aria-hidden="true" className="text-subtle-foreground" />}
    </span>
  );
}
