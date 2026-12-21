import { Card } from "@/components/ui";
import { useT } from "@/i18n/react";
import type { ProductImage } from "@/features/products/types";
import { ProductPicture } from "./ProductPicture";

export function ProductImagesCard({
  productName,
  images,
}: {
  productName: string;
  images: ProductImage[];
}) {
  const t = useT("products");

  if (!images || images.length === 0) return null;

  return (
    <Card title={`${t("form.images_label")} (${images.length})`}>
      <div className="grid grid-cols-4 gap-2">
        {images.map((image, index) => (
          <div
            key={image.id}
            className={`relative aspect-square overflow-hidden border border-border bg-muted ${index === 0 ? "col-span-4 rounded-[16px]" : "rounded-[10px]"}`}
          >
            <ProductPicture src={image.url} alt={image.altText || `${productName} - ${index + 1}`} />
            <span className={`absolute bottom-2 start-2 rounded-full bg-black/60 font-semibold text-white ${index === 0 ? "px-2 py-1 text-[11px]" : "sr-only"}`}>
              #{index + 1}
            </span>
            {index === 0 && (
              <span className="absolute end-2 top-2 rounded-full bg-primary px-2 py-1 text-[11px] font-semibold text-primary-foreground">
                {t("form.primary_image")}
              </span>
            )}
          </div>
        ))}
      </div>
    </Card>
  );
}
