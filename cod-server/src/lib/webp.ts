/**
 * A photo as the store keeps it: re-encoded to WebP by the Images binding,
 * which drops its EXIF, so a phone's location never leaves our hands.
 */
import { ValidationError } from "@/lib/errors/classes";
import { ERROR_CODES } from "../../../cod-shared/errors/codes";

/** Images errors 9400–9499 are about the input (not an image, too large, too many pixels): retrying cannot help. */
function isBadImage(error: unknown): boolean {
  const code = Number((error as { code?: unknown })?.code);
  return code >= 9400 && code < 9500;
}

/** The photo in WebP. One that cannot be read is refused (INVALID_FILE_TYPE); a passing failure throws as it is. */
export async function photoToWebp(images: ImagesBinding, bytes: Uint8Array<ArrayBuffer>, transform: ImageTransform, output: Pick<ImageOutputOptions, "quality" | "anim">): Promise<Uint8Array<ArrayBuffer>> {
  try {
    const result = await images.input(new Blob([bytes]).stream()).transform(transform).output({ format: "image/webp", ...output });
    const response = result.response();
    if (!response.ok) throw new Error(`image service answered HTTP ${response.status}`);
    const webp = new Uint8Array(await response.arrayBuffer());
    if (webp.byteLength === 0) throw new Error("image service returned an empty file");
    return webp;
  } catch (error) {
    if (isBadImage(error)) throw new ValidationError("This photo cannot be read — send another one", ERROR_CODES.INVALID_FILE_TYPE);
    throw error;
  }
}
