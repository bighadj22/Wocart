/**
 * A member's device as a Consumer Kind (ADR 0028). What its push service
 * answers decides the Attempt: 2xx delivered; 404 or 410, the browser ended
 * the subscription, so the device is stopped; 429 and 5xx retried; anything
 * else refused. What is no longer worth telling is Skipped.
 */

import type { AttemptOutcome } from "../../../../cod-shared/events/deliveries";
import { deviceToSend, type DeviceToSend } from "../../../../cod-shared/push/devices";
import { PUSH_WORTH_TELLING, pushMessage } from "../../../../cod-shared/push/messages";
import { PUSH_KIND, isPushEvent } from "../../../../cod-shared/push/model";
import { webhookUrlProblem } from "../../../../cod-shared/events/webhooks";
import type { BusinessEvent } from "../../../../cod-shared/events/log";
import type { PushEvent } from "../../../../cod-shared/push/model";
import { sendPush } from "@/lib/web-push";
import type { Env } from "@/types";
import type { ConsumerKind } from "./kind";
import { answerExcerpt, retryAfterSeconds } from "./webhook";

/** Who a push service can write to about this store. Apple refuses a loopback address. */
export function pushContact(dashboard: string): string {
  return webhookUrlProblem(dashboard) === null ? new URL(dashboard).origin : "https://docs.wocart.store";
}

/** Send one message to a device and say what came of it. */
export async function tellDevice(
  device: Pick<DeviceToSend, "subscription" | "keys">,
  message: { body: string; ttlSeconds: number },
  { env, fetch, now }: { env: Pick<Env, "BETTER_AUTH_URL">; fetch: typeof globalThis.fetch; now: Date },
): Promise<Exclude<AttemptOutcome, { kind: "skipped" }>> {
  const response = await sendPush({ ...message, subscription: device.subscription, keys: device.keys, contact: pushContact(env.BETTER_AUTH_URL), now }, fetch);
  const httpStatus = response.status;
  if (response.ok) {
    await response.body?.cancel();
    return { kind: "delivered", httpStatus };
  }
  const answer = await answerExcerpt(response);
  const said = { httpStatus, error: `The push service answered ${httpStatus}`, ...(answer ? { response: answer } : {}) };
  if (httpStatus === 404 || httpStatus === 410) return { kind: "reject", ...said, stopsConsumer: "gone" };
  if (httpStatus === 429 || httpStatus >= 500) {
    const wait = retryAfterSeconds(response.headers.get("Retry-After"), now);
    return { kind: "retry", ...said, ...(wait === undefined ? {} : { retryAfterSeconds: wait }) };
  }
  return { kind: "reject", ...said };
}

const isTellable = (event: BusinessEvent): event is Extract<BusinessEvent, { type: PushEvent }> => isPushEvent(event.type);

export const push: ConsumerKind = {
  kind: PUSH_KIND,
  cost: { external: 1, services: 1 },

  async deliver({ event, consumer, now, db, fetch, env }) {
    if (!isTellable(event)) return { kind: "skipped", reason: `A device is not told of ${event.type}` };
    const ttlSeconds = Math.floor(PUSH_WORTH_TELLING[event.type] - (now.getTime() - Date.parse(event.occurredAt)) / 1000);
    if (ttlSeconds <= 0) return { kind: "skipped", reason: "Too late to be worth telling" };
    const device = await deviceToSend(db, consumer.id);
    if (!device) return { kind: "skipped", reason: "The device was turned off" };
    if (!device.active) return { kind: "skipped", reason: "Its member's account is inactive" };
    return tellDevice(device, { body: pushMessage(event, device.writesIn, env.BETTER_AUTH_URL), ttlSeconds }, { env, fetch, now });
  },
};
