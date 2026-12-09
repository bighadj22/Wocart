/**
 * How an agent hands the store an image, for every tool that takes one: a
 * chat client's file object, a public URL, or base64 from code. Exactly one.
 */
import { z } from "zod";
import { BASE64_MAX_INPUT_LENGTH, decodeBase64Image, IMAGE_CONTENT_TYPES, type LandingImageSource } from "./landing-image-upload";

const fileObjectSchema = z.strictObject({
  download_url: z.string().min(1).describe("Direct fetchable URL of the image — filled in by the client, not the model"),
  file_id: z.string().min(1).describe("Client-side file identifier — filled in by the client, not the model"),
  mime_type: z.string().optional().describe("MIME type of the image, when the client knows it"),
  file_name: z.string().optional().describe("File name, when the client knows it"),
});

export const agentImageShape = {
  image: fileObjectSchema
    .optional()
    .describe("From ChatGPT and other chat clients: the conversation image as a file object; the client fills download_url. Do NOT inline image data."),
  imageUrl: z
    .url({ protocol: /^https?$/, message: "imageUrl must be an http(s) URL" })
    .optional()
    .describe("A directly fetchable public http(s) URL of the image, e.g. the download URL of an image you generated. Login-protected or expired links fail."),
  imageBase64: z
    .string()
    .max(BASE64_MAX_INPUT_LENGTH)
    .optional()
    .describe("Programmatic clients only: the bytes, base64-encoded (max 8 MB decoded). Never from a chat client."),
  contentType: z
    .enum(IMAGE_CONTENT_TYPES)
    .describe("MIME type of the actual bytes: image/png, image/jpeg, image/webp or image/gif. Checked against the bytes; a mismatch is refused."),
};

export const ONE_IMAGE_SOURCE = "Provide exactly one of image (chat clients — the file object), imageUrl (a public URL), or imageBase64 (programmatic clients only).";

export const exactlyOneImage = (data: { image?: unknown; imageUrl?: unknown; imageBase64?: unknown }) =>
  [data.image, data.imageUrl, data.imageBase64].filter((value) => value !== undefined).length === 1;

/** The source to fetch or decode, or the refusal to send back. */
export function agentImageSource(data: { image?: { download_url: string }; imageUrl?: string; imageBase64?: string }): { ok: true; source: LandingImageSource } | { ok: false; error: string } {
  if (data.image !== undefined) {
    if (!/^https?:\/\//.test(data.image.download_url)) return { ok: false, error: "The image file's download_url must be an http(s) URL — cannot fetch it server-side." };
    return { ok: true, source: { kind: "url", url: data.image.download_url } };
  }
  if (data.imageUrl !== undefined) return { ok: true, source: { kind: "url", url: data.imageUrl } };
  if (data.imageBase64 !== undefined) {
    try {
      return { ok: true, source: { kind: "bytes", bytes: decodeBase64Image(data.imageBase64) } };
    } catch {
      return { ok: false, error: "imageBase64 is not valid base64." };
    }
  }
  return { ok: false, error: ONE_IMAGE_SOURCE };
}
