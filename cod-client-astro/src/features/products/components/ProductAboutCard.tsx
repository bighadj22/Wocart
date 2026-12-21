import { useMemo, useState } from "react";
import { ExternalLink, Star } from "lucide-react";
import { Badge, Card } from "@/components/ui";
import { useLocale, useT } from "@/i18n/react";
import type { Product } from "@/features/products/types";

/** The description as words: the dashboard shows it to read, the editor shows it to change. */
function descriptionText(html: string | null | undefined): string {
  if (!html) return "";
  const body = new DOMParser().parseFromString(html, "text/html").body;
  body.querySelectorAll("p, li, h2, h3, h4, h5, h6, br").forEach((node) => node.append("\n"));
  return (body.textContent ?? "").replace(/\n{3,}/g, "\n\n").trim();
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="py-3 first:pt-0 last:pb-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 min-w-0 text-sm text-foreground">{children}</dd>
    </div>
  );
}

/** What the product is, in the store's default language, as a shopper reads it: clamped to four lines until asked for more. */
export function ProductDescriptionCard({ product }: { product: Product }) {
  const t = useT("products");
  const [open, setOpen] = useState(false);
  const text = useMemo(() => descriptionText(product.description), [product.description]);
  const long = text.length > 280 || text.split("\n").length > 4;

  return (
    <Card title={t("detail.about_title")}>
      {text ? (
        <>
          <p style={{ unicodeBidi: "plaintext" }} className={`whitespace-pre-line text-left text-sm leading-relaxed rtl:text-right ${open ? "" : "line-clamp-4"}`}>
            {text}
          </p>
          {long && (
            <button type="button" onClick={() => setOpen((value) => !value)} className="mt-2 text-xs font-semibold text-link hover:underline">
              {open ? t("detail.show_less") : t("detail.show_more")}
            </button>
          )}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">{t("detail.no_description")}</p>
      )}
    </Card>
  );
}

/**
 * Where the product sits in the catalog — category, collections, tags —
 * what shoppers said of it, and its address in the store.
 */
export function ProductAboutCard({ product, category, collections }: { product: Product; category: string | null; collections: { id: string; title: string }[] }) {
  const t = useT("products");
  const locale = useLocale();
  const none = <span className="text-muted-foreground">—</span>;
  const reviews = product.reviewCount ?? 0;

  return (
    <Card title={t("detail.catalog_title")}>
      <dl className="divide-y divide-border">
        <Row label={t("detail.category")}>{category ? <bdi>{category}</bdi> : none}</Row>
        <Row label={t("detail.collections")}>
          {collections.length > 0 ? (
            <span className="flex flex-wrap gap-1.5">
              {collections.map((collection) => (
                <a key={collection.id} href={`/collections?collection=${encodeURIComponent(collection.id)}`} className="hover:underline">
                  <Badge tone="neutral">
                    <bdi>{collection.title}</bdi>
                  </Badge>
                </a>
              ))}
            </span>
          ) : (
            none
          )}
        </Row>
        <Row label={t("form.tags_label")}>
          {product.tags.length > 0 ? (
            <span className="flex flex-wrap gap-1.5">
              {product.tags.map((tag) => (
                <Badge key={tag} tone="neutral">
                  <bdi>{tag}</bdi>
                </Badge>
              ))}
            </span>
          ) : (
            none
          )}
        </Row>
        <Row label={t("table.reviews")}>
          {reviews > 0 ? (
            <span className="inline-flex items-center gap-1.5">
              <Star size={14} aria-hidden="true" className="fill-current text-tone-warning-text" />
              {product.avgRating != null && <span className="font-semibold tabular-nums">{product.avgRating.toLocaleString(locale === "ar" ? "ar-DZ" : locale, { maximumFractionDigits: 1 })}</span>}
              <span className="text-muted-foreground">{t("detail.reviews", { count: reviews })}</span>
            </span>
          ) : (
            <span className="text-muted-foreground">{t("detail.no_reviews")}</span>
          )}
        </Row>
        <Row label={t("detail.link")}>
          <span className="inline-flex min-w-0 items-center gap-1.5 break-all text-muted-foreground" dir="ltr">
            <ExternalLink size={13} aria-hidden="true" className="shrink-0" />
            /products/{product.handle}
          </span>
        </Row>
      </dl>
    </Card>
  );
}
