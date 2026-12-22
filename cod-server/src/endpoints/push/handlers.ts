import type { Context } from "hono";
import type { AppContext } from "@/types";
import { getDb } from "@/db";
import { AppError, NotFoundError, ValidationError } from "@/lib/errors/classes";
import { newPushKeys } from "@/lib/web-push";
import { tellDevice } from "@/events/consumers/push";
import { ERROR_CATEGORIES, ERROR_CODES } from "../../../../cod-shared/errors/codes";
import { deviceToSend, listDevices, registerDevice, removeDevice, setDeviceEvents, storePushKeys } from "../../../../cod-shared/push/devices";
import { testPushMessage } from "../../../../cod-shared/push/messages";
import { PUSH_DEVICES_MAX, isUsableSubscription, testTag, type PushEvent } from "../../../../cod-shared/push/model";
import { pushMemberOf } from "../../../../cod-shared/push/audience";
import { recentNotices } from "../../../../cod-shared/push/recent";
import type { StoreLocale } from "../../../../cod-shared/i18n/locales";

const TEST_TTL_SECONDS = 60;

const memberId = (c: Context<AppContext>) => c.get("user").id;
const deviceId = (c: Context<AppContext>) => c.req.param("id")!;

export async function getRecent(c: Context<AppContext>) {
  const query = c.req.valid("query" as never) as { after: number; types: PushEvent[] };
  return c.json({ success: true, data: await recentNotices(getDb(c.env.DB), pushMemberOf(c.get("user")), query) }, 200);
}

export async function getDevices(c: Context<AppContext>) {
  const db = getDb(c.env.DB);
  const { publicKey } = await storePushKeys(db, newPushKeys, new Date());
  return c.json({ success: true, data: { publicKey, devices: await listDevices(db, memberId(c)) } }, 200);
}

export async function register(c: Context<AppContext>) {
  const { endpoint, keys, name, language, replaces } = c.req.valid("json" as never) as { endpoint: string; keys: { p256dh: string; auth: string }; name: string; language: StoreLocale; replaces?: string };
  const subscription = { endpoint, ...keys };
  if (!isUsableSubscription(subscription)) throw new ValidationError("This is not a browser's push subscription");
  const device = await registerDevice(getDb(c.env.DB), memberId(c), { subscription, name, language, replaces }, new Date());
  if (!device) {
    throw new AppError(`Notifications can be on for ${PUSH_DEVICES_MAX} devices at most`, ERROR_CODES.PUSH_DEVICE_LIMIT_REACHED, ERROR_CATEGORIES.BUSINESS_LOGIC, 409, { max: PUSH_DEVICES_MAX });
  }
  return c.json({ success: true, data: device }, 200);
}

export async function setEvents(c: Context<AppContext>) {
  const { events } = c.req.valid("json" as never) as { events: PushEvent[] };
  const device = await setDeviceEvents(getDb(c.env.DB), memberId(c), deviceId(c), events, new Date());
  if (!device) throw new NotFoundError("Device", deviceId(c));
  return c.json({ success: true, data: device }, 200);
}

export async function remove(c: Context<AppContext>) {
  if (!(await removeDevice(getDb(c.env.DB), memberId(c), deviceId(c)))) throw new NotFoundError("Device", deviceId(c));
  return c.json({ success: true, message: "Notifications are off on this device" }, 200);
}

export async function sendTest(c: Context<AppContext>) {
  const device = await deviceToSend(getDb(c.env.DB), deviceId(c));
  if (!device || device.userId !== memberId(c)) throw new NotFoundError("Device", deviceId(c));
  const tag = testTag();
  const outcome = await tellDevice(device, { body: testPushMessage(device.writesIn, c.env.BETTER_AUTH_URL, tag), ttlSeconds: TEST_TTL_SECONDS }, { env: c.env, fetch: (input, init) => fetch(input, init), now: new Date() }).catch(
    () => ({ kind: "retry" as const, error: "The push service could not be reached" }),
  );
  const sent = outcome.kind === "delivered";
  return c.json({ success: true, data: { sent, ended: outcome.kind === "reject" && outcome.stopsConsumer === "gone", tag } }, 200);
}
