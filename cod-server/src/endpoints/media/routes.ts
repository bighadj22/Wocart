/**
 * Media (ADR 0021, cod-shared/media/CONTEXT.md). Two routers:
 *   - mediaRouter   → /api/media/*  (auth): the store's images, and a
 *     browser's upload in three steps
 *       GET  /                      the images, newest first, a page at a time
 *       GET  /uses                  where the store shows an image
 *       POST /rename                an image named
 *       POST /move                  images put in a folder, or taken out
 *       POST /release               images deleted, unless the store shows them
 *       …    /folders               the merchant's folders
 *       POST /uploads               an Upload Ticket
 *       PUT  /uploads/{id}/content  the bytes, when the ticket says `relay`
 *       POST /uploads/{id}/complete the upload confirmed with the host
 *   - serveRouter   → /media/:key{.+}  (public): files the store's server
 *     serves itself. Plain Hono: a key holds slashes, which the regex param
 *     matches and a createRoute path cannot express.
 */
import { OpenAPIHono, z } from "@hono/zod-openapi";
import { Hono } from "hono";
import type { AppContext } from "@/types";
import { defineRoute } from "@/lib/route-builder";
import { SCOPES } from "../../../../cod-shared/rbac/scopes";
import {
  LibraryImageSchema,
  LibraryQuerySchema,
  ListResponseSchema,
  MediaFolderNameSchema,
  MediaFolderSchema,
  MediaImageSchema,
  MediaUsesQuerySchema,
  MediaUsesSchema,
  MoveImagesSchema,
  ReleaseRequestSchema,
  ReleaseResultSchema,
  RenameImageSchema,
  SuccessResponseSchema,
  UploadReportSchema,
  UploadRequestSchema,
  UploadTicketSchema,
} from "@/openapi/schemas";
import * as h from "./handlers";

const jsonContent = <T extends z.ZodType>(schema: T) => ({ "application/json": { schema } });
const uploadParams = z.object({ id: z.string().openapi({ description: "The ticket's `mediaId`" }) });

const listImagesRoute = defineRoute({
  method: "get",
  path: "/",
  auth: { scope: SCOPES.PRODUCTS_READ },
  tags: ["Media"],
  summary: "List the store's images",
  description: "The images uploaded to the store's Media Library, newest first: all of them, one folder's, or the ones a search names. `nextCursor` fetches the next page (null on the last one). Attach one anywhere an image is taken by its `key`.",
  operationId: "listMediaImages",
  query: LibraryQuerySchema,
  responses: {
    200: {
      description: "A page of images",
      content: jsonContent(ListResponseSchema(LibraryImageSchema).extend({ nextCursor: z.string().nullable().openapi({ description: "Pass as `after` for the next page; null on the last page" }) })),
    },
  },
  handler: h.listImages,
});

const releaseImagesRoute = defineRoute({
  method: "post",
  path: "/release",
  auth: { scope: SCOPES.PRODUCTS_MANAGE },
  tags: ["Media"],
  summary: "Delete images nothing shows",
  description: "Deletes up to 100 images from the store's media host. An image the store still shows — on a product, a category, a page, the theme, the logo — is kept and named in `shown`.",
  operationId: "releaseMediaImages",
  body: ReleaseRequestSchema,
  responses: {
    200: { description: "What was deleted, and what is still shown", content: jsonContent(SuccessResponseSchema(ReleaseResultSchema)) },
    503: { description: "The media host cannot delete now; nothing was forgotten, try again (MEDIA_HOST_UNAVAILABLE)" },
  },
  handler: h.releaseImages,
});

const imageUsesRoute = defineRoute({
  method: "get",
  path: "/uses",
  auth: { scope: SCOPES.PRODUCTS_READ },
  tags: ["Media"],
  summary: "Find where an image is used",
  description: "What in the store shows the image: products, categories, pages, landing pages, the logo, the theme and its drafts, extensions. Empty when nothing does, and it can be deleted.",
  operationId: "listMediaImageUses",
  query: MediaUsesQuerySchema,
  responses: { 200: { description: "Each place once", content: jsonContent(SuccessResponseSchema(MediaUsesSchema)) } },
  handler: h.imageUses,
});

const renameImageRoute = defineRoute({
  method: "post",
  path: "/rename",
  auth: { scope: SCOPES.PRODUCTS_MANAGE },
  tags: ["Media"],
  summary: "Name an image",
  description: "The name the merchant finds the image by. Its key and its URL stay the same.",
  operationId: "renameMediaImage",
  body: RenameImageSchema,
  responses: {
    200: { description: "The image", content: jsonContent(SuccessResponseSchema(LibraryImageSchema)) },
    404: { description: "No image has this key (MEDIA_NOT_FOUND)" },
  },
  handler: h.renameImage,
});

const moveImagesRoute = defineRoute({
  method: "post",
  path: "/move",
  auth: { scope: SCOPES.PRODUCTS_MANAGE },
  tags: ["Media"],
  summary: "Move images to a folder",
  description: "Puts up to 100 images in a folder, or in none. Their keys and URLs stay the same, so nothing that shows them changes.",
  operationId: "moveMediaImages",
  body: MoveImagesSchema,
  responses: {
    200: { description: "How many were moved", content: jsonContent(SuccessResponseSchema(z.object({ moved: z.number().int() }))) },
    404: { description: "No folder has this id (MEDIA_FOLDER_NOT_FOUND)" },
  },
  handler: h.moveImages,
});

const folderParams = z.object({ id: z.string().openapi({ description: "The folder's id" }) });
const folderAnswer = jsonContent(SuccessResponseSchema(MediaFolderSchema));

const listFoldersRoute = defineRoute({
  method: "get",
  path: "/folders",
  auth: { scope: SCOPES.PRODUCTS_READ },
  tags: ["Media"],
  summary: "List the media folders",
  description: "The folders the merchant made, by name.",
  operationId: "listMediaFolders",
  responses: { 200: { description: "Every folder", content: jsonContent(ListResponseSchema(MediaFolderSchema)) } },
  handler: h.listFolders,
});

const createFolderRoute = defineRoute({
  method: "post",
  path: "/folders",
  auth: { scope: SCOPES.PRODUCTS_MANAGE },
  tags: ["Media"],
  summary: "Create a media folder",
  operationId: "createMediaFolder",
  body: MediaFolderNameSchema,
  responses: {
    201: { description: "The new folder", content: folderAnswer },
    409: { description: "Another folder has this name (MEDIA_FOLDER_NAME_TAKEN)" },
    422: { description: "The store has 100 folders already (MEDIA_FOLDER_LIMIT_REACHED)" },
  },
  handler: h.createFolder,
});

const renameFolderRoute = defineRoute({
  method: "patch",
  path: "/folders/{id}",
  auth: { scope: SCOPES.PRODUCTS_MANAGE },
  tags: ["Media"],
  summary: "Rename a media folder",
  operationId: "renameMediaFolder",
  params: folderParams,
  body: MediaFolderNameSchema,
  responses: {
    200: { description: "The folder", content: folderAnswer },
    404: { description: "No folder has this id (MEDIA_FOLDER_NOT_FOUND)" },
    409: { description: "Another folder has this name (MEDIA_FOLDER_NAME_TAKEN)" },
  },
  handler: h.renameFolder,
});

const deleteFolderRoute = defineRoute({
  method: "delete",
  path: "/folders/{id}",
  auth: { scope: SCOPES.PRODUCTS_MANAGE },
  tags: ["Media"],
  summary: "Delete a media folder",
  description: "Deletes the folder alone: its images are kept, in no folder.",
  operationId: "deleteMediaFolder",
  params: folderParams,
  responses: {
    200: { description: "The folder that was deleted", content: folderAnswer },
    404: { description: "No folder has this id (MEDIA_FOLDER_NOT_FOUND)" },
  },
  handler: h.deleteFolder,
});

const requestUploadRoute = defineRoute({
  method: "post",
  path: "/uploads",
  auth: { scope: SCOPES.PRODUCTS_MANAGE },
  tags: ["Media"],
  summary: "Ticket an image upload",
  description:
    "Records a pending upload and answers how the browser sends the file (`send`). Then call POST /api/media/uploads/{id}/complete; the image's `key` is attachable once complete.",
  operationId: "requestMediaUpload",
  body: UploadRequestSchema,
  responses: {
    201: { description: "The ticket", content: jsonContent(SuccessResponseSchema(UploadTicketSchema)) },
    400: { description: "A folder, type or size not allowed (VALIDATION_FAILED / INVALID_FILE_TYPE / FILE_TOO_LARGE)" },
    503: { description: "The store's media is not configured, or its host is unavailable (MEDIA_NOT_CONFIGURED / MEDIA_HOST_UNAVAILABLE)" },
  },
  handler: h.requestUpload,
});

const receiveUploadRoute = defineRoute({
  method: "put",
  path: "/uploads/{id}/content",
  auth: { scope: SCOPES.PRODUCTS_MANAGE },
  tags: ["Media"],
  summary: "Send a relayed upload's bytes",
  description: "For a `relay` ticket only: the file's bytes, no larger than the ticket's size, of its type. Then complete the upload.",
  operationId: "receiveMediaUpload",
  params: uploadParams,
  bodyContent: { "application/octet-stream": { schema: z.string().openapi({ type: "string", format: "binary" }) } },
  responses: {
    204: { description: "Stored; complete the upload" },
    400: { description: "Larger than the ticket, or not its type (FILE_TOO_LARGE / INVALID_FILE_TYPE)" },
    404: { description: "No such upload, or its ticket expired (MEDIA_UPLOAD_UNKNOWN)" },
  },
  handler: h.receiveUpload,
});

const completeUploadRoute = defineRoute({
  method: "post",
  path: "/uploads/{id}/complete",
  auth: { scope: SCOPES.PRODUCTS_MANAGE },
  tags: ["Media"],
  summary: "Complete an image upload",
  description: "Confirms the file with the store's host. Completing twice answers the same image.",
  operationId: "completeMediaUpload",
  params: uploadParams,
  body: UploadReportSchema,
  responses: {
    200: { description: "The image, ready", content: jsonContent(SuccessResponseSchema(MediaImageSchema)) },
    404: { description: "No such upload (MEDIA_UPLOAD_UNKNOWN)" },
    409: { description: "The host does not hold the file yet (MEDIA_UPLOAD_MISSING)" },
    422: { description: "The host holds another file than the ticket's; it was deleted, start again (MEDIA_UPLOAD_MISMATCH)" },
  },
  handler: h.completeUpload,
});

export const mediaRouter = new OpenAPIHono<AppContext>();
mediaRouter.openapi(listImagesRoute.route, listImagesRoute.handler);
mediaRouter.openapi(imageUsesRoute.route, imageUsesRoute.handler);
mediaRouter.openapi(renameImageRoute.route, renameImageRoute.handler);
mediaRouter.openapi(moveImagesRoute.route, moveImagesRoute.handler);
mediaRouter.openapi(releaseImagesRoute.route, releaseImagesRoute.handler);
mediaRouter.openapi(listFoldersRoute.route, listFoldersRoute.handler);
mediaRouter.openapi(createFolderRoute.route, createFolderRoute.handler);
mediaRouter.openapi(renameFolderRoute.route, renameFolderRoute.handler);
mediaRouter.openapi(deleteFolderRoute.route, deleteFolderRoute.handler);
mediaRouter.openapi(requestUploadRoute.route, requestUploadRoute.handler);
mediaRouter.openapi(receiveUploadRoute.route, receiveUploadRoute.handler);
mediaRouter.openapi(completeUploadRoute.route, completeUploadRoute.handler);

export const serveRouter = new Hono<AppContext>();
serveRouter.get("/:key{.+}", h.serveMedia);
