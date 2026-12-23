import { Package } from "lucide-react";
import type { MediaImage } from "../../../../../cod-shared/media/model";
import { ProductPicture } from "./ProductPicture";

const SIZES = { sm: { box: "size-9", icon: 15 }, md: { box: "size-11", icon: 18 }, lg: { box: "size-14", icon: 22 } };

/** A product's small square picture, or a quiet package icon when it has none. */
export function ProductThumbnail({ image, size, alt = "" }: { image: MediaImage | null | undefined; size: keyof typeof SIZES; alt?: string }) {
  return (
    <span className={`grid shrink-0 place-items-center overflow-hidden rounded-lg bg-muted shadow-card ${SIZES[size].box}`}>
      {image ? <ProductPicture src={image.url} alt={alt} /> : <Package size={SIZES[size].icon} aria-hidden="true" className="text-subtle-foreground" />}
    </span>
  );
}
