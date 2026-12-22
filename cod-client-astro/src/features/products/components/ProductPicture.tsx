import { useState } from "react";
import { ImageOff } from "lucide-react";

/**
 * A product's picture that stays tidy when the file cannot be loaded (moved,
 * deleted, offline): a quiet icon in its place, never the browser's broken
 * image with its alt text spilling over the tile. A small preview gives the
 * image itself as its `fallback`, tried before the icon.
 */
export function ProductPicture({ src, fallback, alt = "", className = "size-full object-cover" }: { src: string; fallback?: string; alt?: string; className?: string }) {
  const [failed, setFailed] = useState<readonly string[]>([]);
  const shown = [src, fallback].find((url) => url !== undefined && !failed.includes(url));
  if (shown === undefined) {
    return (
      <span role={alt ? "img" : undefined} aria-label={alt || undefined} className="flex size-full items-center justify-center bg-muted text-muted-foreground">
        <ImageOff size={18} aria-hidden="true" />
      </span>
    );
  }
  return <img src={shown} alt={alt} loading="lazy" decoding="async" onError={() => setFailed((current) => [...current, shown])} className={className} />;
}
