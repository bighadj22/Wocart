import { z } from "@hono/zod-openapi";
import { STORE_LOCALES } from "../../../../cod-shared/i18n/locales";
import { WEBHOOK_URL_MAX } from "../../../../cod-shared/events/webhooks";
import { DEVICE_NAME_MAX, PUSH_EVENTS } from "../../../../cod-shared/push/model";

export const deviceIdParams = z.object({ id: z.string().min(1).max(100) });

export const registerDeviceSchema = z
  .object({
    endpoint: z.string().min(1).max(WEBHOOK_URL_MAX).openapi({ description: "The subscription's `endpoint`" }),
    keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }).openapi({ description: "The subscription's `keys`, base64url" }),
    name: z.string().trim().min(1).max(DEVICE_NAME_MAX).openapi({ example: "Chrome · Android" }),
    language: z.enum(STORE_LOCALES),
    replaces: z.string().min(1).max(100).optional().openapi({ description: "The id of the caller's device whose subscription the browser replaced with this one: it stays the same device" }),
  })
  .openapi("RegisterPushDevice");

export const deviceEventsSchema = z.object({ events: z.array(z.enum(PUSH_EVENTS)).max(PUSH_EVENTS.length) }).openapi("PushDeviceEvents");

export const recentQuerySchema = z.object({
  after: z.coerce.number().int().min(0).default(0).openapi({ description: "A `cursor` from an earlier answer; 0 reads the latest" }),
});
