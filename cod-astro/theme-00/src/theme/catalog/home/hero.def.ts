import { defineComponent } from "@wocart/theme";
import { FIELD, GROUP, OPTION, SECTION } from "../labels";
import Hero from "@/theme/components/home/Hero.astro";
import { SCHEME_OF } from "@/theme/appearance";
import { collectionRead, copyOverrides, LINK_AI, schemeField, styleField } from "../shared";

/** A few products are read so the first one with a photo, in stock, can lead. */
const HERO_READ = 6;

/**
 * The page's first view: a large photo — the merchant's own, else the first
 * product of a collection — beside the store's promise and two actions.
 */
export const hero = defineComponent({
  type: "hero",
  ai: { purpose: "The home page's first view: a large photo beside the store's main promise and up to two buttons.", instructions: "Title: the store's main benefit in 3 to 8 words, not its name. Subtitle: one or two sentences. With no photo, the first in-stock product photo of the chosen collection is shown." },
  capabilities: { insertable: true, surfaces: ["home"] },
  component: Hero,
  label: SECTION.hero,
  group: GROUP.home,
  placement: "section",
  fields: [
    { key: "heroTitle", kind: "text", label: FIELD.title, contentKey: "heroTitle" },
    { key: "heroSubtitle", kind: "textarea", label: FIELD.subtitle, contentKey: "heroSubtitle" },
    { key: "heroCtaPrimary", kind: "text", label: FIELD.primaryButton, contentKey: "heroCtaPrimary", ai: { instructions: "One to three words, a verb first." } },
    { key: "ctaPrimaryHref", kind: "url", label: FIELD.primaryButtonLink, default: "/products", ai: LINK_AI },
    { key: "heroCtaSecondary", kind: "text", label: FIELD.secondaryButton, contentKey: "heroCtaSecondary" },
    { key: "ctaSecondaryHref", kind: "url", label: FIELD.secondaryButtonLink, default: "#best-sellers", ai: LINK_AI },
    { key: "image", kind: "image", label: FIELD.photo },
    { key: "collection", kind: "collection", label: FIELD.photoFallback, default: "featured" },
    {
      key: "layout",
      kind: "select",
      label: FIELD.layout,
      options: ["split", "cover"],
      optionLabels: { split: OPTION.sideBySide, cover: OPTION.acrossPage },
      default: "split",
      display: "segmented",
      ai: { instructions: "split: the photo fills one half, for product photos. cover: a wide photo across the page with the words on a card over it; only with a wide photo the merchant chose." },
    },
    {
      key: "photoSide",
      kind: "select",
      label: FIELD.photoSide,
      options: ["end", "start"],
      optionLabels: { end: OPTION.end, start: OPTION.start },
      default: "end",
      display: "segmented",
    },
    schemeField(SCHEME_OF.sand),
    styleField({ size: { width: { base: "full" } } }),
  ],
  load: async ({ storefront, reads, context, props }) => {
    const products = props.image
      ? []
      : await reads.get(collectionRead(props.collection, HERO_READ), () => storefront.products.list({ collection: props.collection, limit: HERO_READ }));
    const lead = products.find((product) => product.coverImage && product.inventory !== 0) ?? products.find((product) => product.coverImage) ?? null;
    return {
      lead: lead ? { src: lead.coverImage!.url, alt: lead.coverImage!.altText ?? lead.name } : null,
      content: copyOverrides(context.content, props),
    };
  },
});
