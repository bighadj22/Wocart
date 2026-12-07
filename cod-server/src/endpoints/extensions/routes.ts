/**
 * What is built into this store (experimental): each extension's name,
 * version, publisher and the permissions it adds, so whoever runs the store
 * can always see what code is in it. Read-only; any signed-in member may read it.
 */
import { OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { AppContext } from "@/types";
import { defineRoute } from "@/lib/route-builder";
import { EXTENSIONS, type ServerExtension } from "@/extensions";
import { EXTENSION_LANGUAGES, permissionsOf } from "../../../../cod-shared/extensions/passport";

const LocalizedSchema = z.object(Object.fromEntries(EXTENSION_LANGUAGES.map((language) => [language, z.string()])) as Record<(typeof EXTENSION_LANGUAGES)[number], z.ZodString>);

const ExtensionSchema = z
  .object({
    key: z.string().openapi({ example: "sales-reports" }),
    name: z.string(),
    version: z.string().openapi({ example: "1.2.0" }),
    publisher: z.string(),
    platform: z.string().openapi({ description: "The platform versions it works with", example: ">=10.0.0 <11.0.0" }),
    about: LocalizedSchema,
    permissions: z.array(z.object({ permission: z.string().openapi({ example: "sales-reports:view" }), label: LocalizedSchema })),
  })
  .openapi("Extension");

const describe = ({ passport }: ServerExtension) => ({
  key: passport.key,
  name: passport.name,
  version: passport.version,
  publisher: passport.publisher,
  platform: passport.platform,
  about: passport.about,
  permissions: permissionsOf(passport).map((permission, index) => ({ permission, label: Object.values(passport.permissions)[index]! })),
});

export function extensionsRouter(extensions: readonly ServerExtension[]): OpenAPIHono<AppContext> {
  const listRoute = defineRoute({
    method: "get",
    path: "/",
    auth: "api-key",
    tags: ["Extensions"],
    summary: "List what is built into this store",
    description: "Every extension this store was built with: name, version, publisher, the platform versions it works with, and the permissions it adds. Experimental.",
    operationId: "listExtensions",
    responses: {
      200: { description: "The extensions, in build order", content: { "application/json": { schema: z.object({ success: z.boolean(), data: z.array(ExtensionSchema) }) } } },
    },
    handler: (c: Context<AppContext>) => c.json({ success: true, data: extensions.map(describe) }, 200),
  });
  const router = new OpenAPIHono<AppContext>();
  router.openapi(listRoute.route, listRoute.handler);
  return router;
}

export default extensionsRouter(EXTENSIONS);
