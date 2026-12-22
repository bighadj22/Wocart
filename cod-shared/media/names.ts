/**
 * What a merchant calls an image or a folder: one line of text, composed
 * (NFC) so that a name typed on one system finds a file named on another —
 * macOS hands "é" over as two characters.
 */
import { IMAGE_TYPES, extensionOf } from "./keys";

export const IMAGE_NAME_MAX = 120;
export const FOLDER_NAME_MAX = 50;
/** The most folders a store keeps. */
export const MEDIA_FOLDERS_MAX = 100;
/** The most images one move or one release takes. */
export const IMAGES_PER_CHANGE = 100;

const FILE_ENDING = new RegExp(`\\.(jpeg|${IMAGE_TYPES.map(extensionOf).join("|")})$`, "i");

function oneLine(text: string, max: number): string {
  const line = text.normalize("NFC").replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, " ").trim();
  return [...line].slice(0, max).join("").trim();
}

/** An image's name as it is kept; null when nothing is left of it. */
export function imageName(text: string): string | null {
  return oneLine(text, IMAGE_NAME_MAX) || null;
}

/** The name an uploaded file gives its image: the file's own, without its ending. */
export function nameOfFile(fileName: string): string | null {
  return imageName(fileName.replace(FILE_ENDING, ""));
}

/** A folder's name as it is kept; null when nothing is left of it. */
export function folderName(text: string): string | null {
  return oneLine(text, FOLDER_NAME_MAX) || null;
}
