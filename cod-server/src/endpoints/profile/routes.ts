/**
 * The caller's own photo. Every signed-in member has these, whatever their
 * permissions, and reaches only their own; an admin sets anyone's at
 * `/api/users/{id}/photo`.
 */
import { OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { AppContext } from "@/types";
import { getDb } from "@/db";
import { PHOTO_ANSWERS, PHOTO_FILE, photoUrls, receivePhoto, removePhoto } from "@/lib/member-photo";
import { defineRoute } from "@/lib/route-builder";
import { SuccessResponseSchema } from "@/openapi/schemas";
import { getUserById } from "../../../../cod-shared/queries/users";

const answer = {
  200: {
    description: "The photo now",
    content: { "application/json": { schema: SuccessResponseSchema(z.object({ image: z.string().nullable().openapi({ description: "Its URL, null without one" }) })) } },
  },
};

async function mine(c: Context<AppContext>) {
  const me = await getUserById(getDb(c.env.DB), c.get("user").id);
  return c.json({ success: true, data: { image: photoUrls(c.env)(me?.image) } }, 200);
}

const routes = [
  defineRoute({
    method: "put",
    path: "/photo",
    auth: "api-key",
    tags: ["Users"],
    summary: "Set my photo",
    description: "The photo's file is the body: JPEG, PNG, WebP or GIF, at most 10 MB. It is kept as a square WebP without the details a camera adds, such as where it was taken. The photo it replaces is deleted.",
    operationId: "setMyPhoto",
    bodyContent: PHOTO_FILE,
    responses: { ...answer, ...PHOTO_ANSWERS },
    handler: async (c) => {
      await receivePhoto(c, c.get("user").id);
      return mine(c);
    },
  }),
  defineRoute({
    method: "delete",
    path: "/photo",
    auth: "api-key",
    tags: ["Users"],
    summary: "Remove my photo",
    operationId: "removeMyPhoto",
    responses: answer,
    handler: async (c) => {
      await removePhoto(c, c.get("user").id);
      return mine(c);
    },
  }),
];

const router = new OpenAPIHono<AppContext>();
for (const { route, handler } of routes) router.openapi(route, handler);

export default router;
