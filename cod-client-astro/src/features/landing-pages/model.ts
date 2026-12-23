import { storefrontPath } from "../../../../cod-shared/storefront/routes";
import type { Translate } from "@/i18n/core";
import type { BadgeTone } from "@/components/ui";
import type { LandingPage, LandingPageListItem, LandingPageStatus, UpdateLandingPageInput } from "./types";

/**
 * The public landing page URL — the thing the merchant pastes into an ad set.
 *
 * Server-resolved (never the dashboard origin — that would send shoppers to
 * a sign-in wall): the API builds it from the store's own domain (Store
 * Settings) or the deployment's storefront fallback. The relative `/lp/<slug>`
 * here is the last resort when neither is configured.
 */
export function landingPagePublicUrl(page: { publicUrl?: string; slug: string }): string {
  return page.publicUrl ?? storefrontPath("landing", { slug: page.slug });
}

export type LandingPageRoute =
  | { kind: "list" }
  | { kind: "new" }
  | { kind: "detail"; id: string }
  | { kind: "unknown" };

/** A landing page's own screen. */
export const landingPageHref = (id: string) => `/landing-pages/${encodeURIComponent(id)}`;

export const STATUS_TONE: Record<LandingPageStatus, BadgeTone> = { draft: "warning", published: "success", archived: "neutral" };

/** The page an address opens; `/landing-pages/<id>/studio`, an address of earlier versions, opens the same screen. */
export function parseLandingPageRoute(pathname: string): LandingPageRoute {
  const path = pathname.replace(/\/$/, "");
  if (path === "/landing-pages") return { kind: "list" };
  if (path === "/landing-pages/new") return { kind: "new" };
  const page = /^\/landing-pages\/([^/]+)(?:\/studio)?$/.exec(path);
  if (page) return { kind: "detail", id: decodeURIComponent(page[1]) };
  return { kind: "unknown" };
}

export interface LandingPageFilters {
  query: string;
  productId: string;
  status: LandingPageStatus | "all";
}

export function filterLandingPages(pages: LandingPageListItem[], filters: LandingPageFilters) {
  const q = filters.query.trim().toLocaleLowerCase();
  return pages.filter((page) => {
    if (filters.productId && page.productId !== filters.productId) return false;
    if (filters.status !== "all" && page.status !== filters.status) return false;
    if (q && `${page.name} ${page.slug} ${page.productName ?? ""}`.toLocaleLowerCase().indexOf(q) === -1) return false;
    return true;
  });
}

export function landingPageErrorMessage(cause: unknown, t: Translate) {
  const api =
    cause && typeof cause === "object" ? (cause as { code?: string; context?: Record<string, unknown> }) : null;
  const code = api?.code ?? "";
  const context = api?.context;

  if (code === "DUPLICATE_ENTITY") {
    const slug = typeof context?.slug === "string" ? context.slug : null;
    return slug ? t("error_duplicate_slug_named", { slug }) : t("error_duplicate_slug");
  }
  if (code === "PRODUCT_NOT_FOUND") return t("error_product_not_found");
  if (code === "VALIDATION_FAILED") return t("error_validation");
  if (typeof context?.requestId === "string") return t("error_unexpected_id", { id: context.requestId });
  return t("error_generic");
}

/** What a merchant writes about a page on its own screen. */
export interface LandingPageForm {
  name: string;
  slug: string;
  metaTitle: string;
  metaDescription: string;
}

export const NAME_LENGTH = { min: 2, max: 200 };
export const META_TITLE_MAX = 200;
export const META_DESCRIPTION_MAX = 300;
const SLUG = /^[a-z0-9-]{3,60}$/;

export function landingPageForm({ name, slug, metaTitle, metaDescription }: Pick<LandingPage, "name" | "slug" | "metaTitle" | "metaDescription">): LandingPageForm {
  return { name, slug, metaTitle: metaTitle ?? "", metaDescription: metaDescription ?? "" };
}

/** A link as it is typed: small letters, a hyphen for each space. */
export const typedSlug = (typed: string) => typed.toLowerCase().replace(/\s/g, "-");

/** What the form changes on the page, or null when it changes nothing. */
export function landingPageChanges(page: LandingPage, form: LandingPageForm): UpdateLandingPageInput | null {
  const stored = landingPageForm(page);
  const changes: UpdateLandingPageInput = {
    ...(form.name.trim() !== stored.name && { name: form.name.trim() }),
    ...(form.slug !== stored.slug && { slug: form.slug }),
    ...(form.metaTitle.trim() !== stored.metaTitle && { metaTitle: form.metaTitle.trim() || null }),
    ...(form.metaDescription.trim() !== stored.metaDescription && { metaDescription: form.metaDescription.trim() || null }),
  };
  return Object.keys(changes).length > 0 ? changes : null;
}

/** The first field the server would refuse, or null. */
export function landingPageFormProblem(form: LandingPageForm): "name" | "slug" | null {
  if (form.name.trim().length < NAME_LENGTH.min) return "name";
  return SLUG.test(form.slug) ? null : "slug";
}
