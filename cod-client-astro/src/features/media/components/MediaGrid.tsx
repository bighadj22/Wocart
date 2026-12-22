import { Check } from "lucide-react";
import { ProductPicture } from "@/features/products/components/ProductPicture";
import { Badge } from "@/components/ui";
import { useLocale, useT } from "@/i18n/react";
import { imageDate, imageTitle } from "../model";
import type { LibraryImage } from "../api";

export interface TileMark {
  label: string;
  /** The image cannot be chosen: it is there already. */
  locked?: boolean;
}

/**
 * The images as tiles. A tile chooses its image; with `onOpen` it opens it
 * instead, and a mark in its corner chooses it.
 */
export function MediaGrid({ images, selected, markOf, onToggle, onOpen }: {
  images: LibraryImage[];
  selected: ReadonlySet<string>;
  markOf?: (key: string) => TileMark | undefined;
  onToggle?: (key: string) => void;
  onOpen?: (image: LibraryImage) => void;
}) {
  const t = useT("media");
  const locale = useLocale();

  return (
    <ul className="grid grid-cols-3 gap-x-2 gap-y-3 @xl:grid-cols-4 @xl:gap-x-3 @3xl:grid-cols-5 @5xl:grid-cols-6">
      {images.map((image) => {
        const chosen = selected.has(image.key);
        const mark = markOf?.(image.key);
        const title = imageTitle(image, locale);
        const check = (
          <span className={`grid size-6 place-items-center rounded-full border-2 transition-colors ${chosen ? "border-primary bg-primary text-primary-foreground" : "border-white bg-black/25 text-transparent"}`}>
            <Check size={14} strokeWidth={3} aria-hidden="true" />
          </span>
        );
        return (
          <li key={image.key} className="group relative">
            <button
              type="button"
              title={title}
              aria-label={onOpen ? t("open_image", { image: title }) : t("choose_image", { image: title })}
              aria-pressed={onOpen ? undefined : chosen || Boolean(mark?.locked)}
              disabled={mark?.locked}
              onClick={() => (onOpen ? onOpen(image) : onToggle?.(image.key))}
              className={`block aspect-square w-full overflow-hidden rounded-xl bg-muted outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card ${chosen ? "ring-2 ring-primary ring-offset-2 ring-offset-card" : "ring-1 ring-inset ring-border"} ${mark?.locked ? "opacity-50" : ""}`}
            >
              <ProductPicture src={image.thumbUrl} fallback={image.url} className="size-full object-cover transition-transform duration-200 group-hover:scale-[1.03]" />
            </button>
            <p aria-hidden="true" className={`mt-1.5 flex text-xs ${image.name ? "text-foreground" : "text-muted-foreground"}`}>
              <span dir="auto" className="truncate">{image.name ?? imageDate(image, locale)}</span>
            </p>
            {mark && (
              <span className="pointer-events-none absolute start-1.5 top-1.5">
                <Badge tone={mark.locked ? "neutral" : "warning"}>{mark.label}</Badge>
              </span>
            )}
            {onToggle && !mark?.locked && (onOpen ? (
              <button
                type="button"
                role="checkbox"
                aria-checked={chosen}
                aria-label={t("choose_image", { image: title })}
                onClick={() => onToggle(image.key)}
                className={`absolute end-0 top-0 grid size-10 place-items-center rounded-xl outline-none transition-opacity focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring ${chosen || selected.size > 0 ? "" : "pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100"}`}
              >
                {check}
              </button>
            ) : (
              <span className={`pointer-events-none absolute end-2 top-2 transition-opacity ${chosen ? "" : "pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100"}`}>{check}</span>
            ))}
          </li>
        );
      })}
    </ul>
  );
}

export function MediaGridSkeleton() {
  return (
    <div role="status" aria-busy="true" className="grid grid-cols-3 gap-x-2 gap-y-3 @xl:grid-cols-4 @xl:gap-x-3 @3xl:grid-cols-5 @5xl:grid-cols-6">
      {Array.from({ length: 12 }, (_, i) => (
        <div key={i} className="aspect-square shimmer rounded-xl" />
      ))}
    </div>
  );
}
