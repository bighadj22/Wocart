import { z } from "@hono/zod-openapi";
import { STORE_LOCALES } from "../../../../cod-shared/i18n/locales";
import { WEBHOOK_URL_MAX } from "../../../../cod-shared/events/webhooks";
import { DEVICE_NAME_MAX, PUSH_EVENTS, isPushEvent, type PushEvent } from "../../../../cod-shared/push/model";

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

/** What a dashboard from before `types` can show: it stops on one it does not know. */
const TYPES_AT_FIRST: readonly PushEvent[] = ["order.created", "order.assigned", "order.callback_due"];

export const recentQuerySchema = z.object({
  after: z.coerce.number().int().min(0).default(0).openapi({ description: "A `cursor` from an earlier answer; 0 reads the latest" }),
  types: z
    .string()
    .max(1000)
    .optional()
    .transform((list) => (list === undefined ? [...TYPES_AT_FIRST] : list.split(",").filter(isPushEvent)))
    .openapi({ type: "string", example: PUSH_EVENTS.join(","), description: `Which to list, separated by commas; one the store does not know is left out. Without it: ${TYPES_AT_FIRST.join(", ")}` }),
});
