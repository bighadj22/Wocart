import { uploadFailure } from "@/features/uploads/api";
import { ApiError } from "@/lib/api";
import { intlLocale } from "@/lib/store-time";
import type { LibraryImage, MediaUse } from "./api";

export function imageDate(image: Pick<LibraryImage, "createdAt">, locale: string): string {
  return new Intl.DateTimeFormat(intlLocale(locale), { day: "numeric", month: "long", year: "numeric" }).format(new Date(image.createdAt));
}

/** An image's width and height in pixels, when the store knows them. */
export function imageSize(image: Pick<LibraryImage, "width" | "height">): string | null {
  return image.width && image.height ? `${image.width} × ${image.height}` : null;
}

/** What tells one image from the next, for a tooltip and a screen reader: its name, when it was added, and its size. */
export function imageTitle(image: LibraryImage, locale: string): string {
  return [image.name, imageDate(image, locale), imageSize(image)].filter(Boolean).join(" · ");
}

type Translate = (key: string) => string;

const FOLDER_FAILURES: Readonly<Record<string, string>> = {
  MEDIA_FOLDER_NAME_TAKEN: "folder.name_taken",
  MEDIA_FOLDER_LIMIT_REACHED: "folder.limit",
  MEDIA_FOLDER_NOT_FOUND: "folder.gone",
};

/** Why the library could not do something, in the merchant's words. `t` is the `media` namespace. */
export function failureText(cause: unknown, t: Translate, common: Translate): string {
  const folder = cause instanceof ApiError && cause.code ? FOLDER_FAILURES[cause.code] : undefined;
  if (folder) return t(folder);
  const failure = uploadFailure(cause);
  return common(`feedback.${failure === "upload_failed" ? "action_failed" : failure}`);
}

/** The page where a merchant takes the image away from what shows it; null for the theme, which is not edited here. */
export function hrefOfUse({ place, id }: MediaUse): string | null {
  const of = (path: string) => (id === null ? null : path.replace("*", encodeURIComponent(id)));
  switch (place) {
    case "product":
      return of("/products/*/edit");
    case "category":
      return "/product-groups";
    case "landingPage":
      return of("/landing-pages/*/studio");
    case "page":
      return of("/pages?page=*");
    case "logo":
    case "shareImage":
      return "/settings";
    case "whatsapp":
      return "/apps/whatsapp-button";
    case "member":
      return of("/team/*");
    case "review":
      return "/reviews";
    case "extension":
      return of("/apps/extensions/*");
    case "theme":
    case "themeDraft":
    case "themeVersion":
    case "other":
      return null;
  }
}
