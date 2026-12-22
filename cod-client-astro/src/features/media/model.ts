import { uploadFailure } from "@/features/uploads/api";
import { intlLocale } from "@/lib/store-time";
import type { LibraryImage } from "./api";

export function imageDate(image: Pick<LibraryImage, "createdAt">, locale: string): string {
  return new Intl.DateTimeFormat(intlLocale(locale), { day: "numeric", month: "long", year: "numeric" }).format(new Date(image.createdAt));
}

/** An image's width and height in pixels, when the store knows them. */
export function imageSize(image: Pick<LibraryImage, "width" | "height">): string | null {
  return image.width && image.height ? `${image.width} × ${image.height}` : null;
}

/** What tells one image from the next, for a tooltip and a screen reader: when it was added, and its size. */
export function imageTitle(image: LibraryImage, locale: string): string {
  return [imageDate(image, locale), imageSize(image)].filter(Boolean).join(" · ");
}

/** Why the library could not do something, as the `common` namespace's key that says it. */
export function libraryFailure(cause: unknown): string {
  const failure = uploadFailure(cause);
  return `feedback.${failure === "upload_failed" ? "action_failed" : failure}`;
}
