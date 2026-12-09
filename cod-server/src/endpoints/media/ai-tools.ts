/**
 * The store's Media Library for AI agents: an image kept for whatever shows
 * it (a theme's image field takes its key), and the images already there.
 * A product's own photos go through uploadProductImage, which also puts
 * them in its gallery.
 */
import { tool } from "ai";
import { z } from "zod";
import { getDb } from "@/db";
import { agentImageShape, agentImageSource, exactlyOneImage, ONE_IMAGE_SOURCE } from "@/lib/agent-image-input";
import { LandingImageError, storeAgentImage } from "@/lib/landing-image-upload";
import { mediaDeliveryOf, mediaOf } from "@/lib/media";
import { toolOutput } from "@/lib/tool-output-schema";
import type { Env } from "@/types/env";
import { mediaImage } from "../../../../cod-shared/media/delivery";
import { UPLOAD_FOLDERS } from "../../../../cod-shared/media/keys";

export const uploadStoreImageSchema = z
  .strictObject({
    ...agentImageShape,
    folder: z.enum(UPLOAD_FOLDERS).optional().describe("products (default: theme pictures and product photos) or landing (landing page creatives)"),
  })
  .refine(exactlyOneImage, { message: ONE_IMAGE_SOURCE });
export const listStoreImagesSchema = z.strictObject({
  folder: z.enum(UPLOAD_FOLDERS).optional().describe("products (default) or landing"),
  cursor: z.string().max(200).optional().describe("The previous answer's next, for the following page"),
});

export const MEDIA_TOOL_SCHEMAS: Record<string, z.ZodRawShape> = {
  uploadStoreImage: uploadStoreImageSchema.shape,
  listStoreImages: listStoreImagesSchema.shape,
};

const imageSchema = z.looseObject({
  key: z.string().describe("The Media Key: what a theme image field takes"),
  url: z.string().describe("Where browsers fetch it"),
  width: z.number().nullable(),
  height: z.number().nullable(),
});

export const MEDIA_TOOL_OUTPUT_SCHEMAS: Record<string, z.ZodType> = {
  uploadStoreImage: toolOutput({ image: imageSchema, converted: z.boolean(), advice: z.string() }),
  listStoreImages: toolOutput({ images: z.array(imageSchema), next: z.string().nullable().describe("Pass as cursor for more; null when there are no more") }),
};

const issues = (error: z.ZodError) => error.issues.map((issue) => (issue.path.length ? `${issue.path.join(".")}: ${issue.message}` : issue.message)).join("; ");

export const getMediaTools = (_db: ReturnType<typeof getDb>, env: Env) => ({
  uploadStoreImage: tool({
    description:
      "Keep an image in the store's Media Library and get its key, for a theme picture (the hero, a banner, an image-with-text section) or the store's logo or share picture. " +
      "Then set the theme's image field to the key with design_edit, or send it to updateStoreSettings as logoKey or ogImageKey. (A product's photo: use uploadProductImage instead.)\n" +
      "Pass the image in EXACTLY ONE way: image (a chat client's file object), imageUrl (a public http(s) URL, e.g. of an image you generated) or imageBase64 (programmatic clients only). " +
      "contentType must match the bytes. It is stored as WebP when it can be.",
    inputSchema: z.object({}).passthrough(),
    execute: async (args) => {
      const parsed = uploadStoreImageSchema.safeParse(args ?? {});
      if (!parsed.success) return { success: false, error: `Invalid arguments: ${issues(parsed.error)}. Expected: contentType and exactly one of image, imageUrl or imageBase64; optional folder.` };
      const picked = agentImageSource(parsed.data);
      if (!picked.ok) return { success: false, error: picked.error };
      try {
        const stored = await storeAgentImage(env, { source: picked.source, contentType: parsed.data.contentType, folder: parsed.data.folder ?? "products" });
        return {
          success: true,
          image: mediaImage(stored.file, mediaDeliveryOf(env)),
          converted: stored.converted,
          advice: "Set a theme image field to image.key with design_edit (op set, value the key), or send it to updateStoreSettings as logoKey or ogImageKey. The file stays in the Media Library until nothing shows it.",
        };
      } catch (error) {
        if (error instanceof LandingImageError) return { success: false, error: error.message };
        return { success: false, error: `Failed to upload image: ${(error as Error).message}` };
      }
    },
  }),

  listStoreImages: tool({
    description: "The images in the store's Media Library, newest first, 50 at a time: reuse one for a theme picture by its key.",
    inputSchema: z.object({}).passthrough(),
    execute: async (args) => {
      const parsed = listStoreImagesSchema.safeParse(args ?? {});
      if (!parsed.success) return { success: false, error: `Invalid arguments: ${issues(parsed.error)}. Expected: optional folder (products|landing), cursor.` };
      const page = await mediaOf(env).list({ folder: parsed.data.folder ?? "products", after: parsed.data.cursor ?? null });
      return { success: true, images: page.items.map(({ key, url, width, height }) => ({ key, url, width, height })), next: page.next };
    },
  }),
});
