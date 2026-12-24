/**
 * Extensions as a Consumer Kind: a Business Event handed to the handler an
 * extension built into this store gives for its type. One Consumer for each
 * extension, made by the platform when it prepares it. A handler that throws,
 * runs out of time or spends too much is an Attempt to retry; an extension
 * that is off, or no longer handles the type, skips the event.
 */
import { BUILT } from "@/extensions";
import type { BuiltExtension } from "@/extensions/gate";
import { closedMessage, openExtension } from "@/extensions/gate";
import { inBackground } from "@/extensions/background";
import { EXTENSION_KIND } from "../../../../cod-shared/extensions/state";
import { EVENT_TIMEOUT_SECONDS, type StoreEvent } from "../../../../wocart-extension/src/events";
import type { ExtensionContext } from "../../../../wocart-extension/src/context";
import type { Cost } from "../meter";
import type { ConsumerKind } from "./kind";

/** What one handler may spend. */
export const EXTENSION_EVENT_BUDGET: Cost = { external: 10, services: 50 };
/** Opening it, beside what its handler spends: its state, and preparing it once after a change. */
const OPENING: Cost = { external: 0, services: 60 };

const keyOf = (settings: string): string | null => {
  try {
    const { extension } = JSON.parse(settings) as { extension?: unknown };
    return typeof extension === "string" ? extension : null;
  } catch {
    return null;
  }
};

export const extensionKind = (installed: () => ReadonlyMap<string, BuiltExtension> = () => BUILT): ConsumerKind => ({
  kind: EXTENSION_KIND,
  cost: { external: EXTENSION_EVENT_BUDGET.external, services: EXTENSION_EVENT_BUDGET.services + OPENING.services },
  async deliver({ event, consumer, now, d1, fetch: send, env }) {
    const built = installed().get(keyOf(consumer.settings) ?? "");
    if (!built) return { kind: "skipped", reason: "The extension is not built into this store any more" };
    const handler = built.extension.events?.[event.type] as ((event: StoreEvent, ctx: ExtensionContext) => unknown) | undefined;
    if (!handler) return { kind: "skipped", reason: `${built.passport.name} does not handle ${event.type}` };
    const opened = await openExtension(built, { ...env, DB: d1 }, now);
    if (!opened.ok) return opened.standing === "on" ? { kind: "retry", error: closedMessage(built.passport.name, opened) } : { kind: "skipped", reason: closedMessage(built.passport.name, opened) };
    const { id, sequence, type, occurredAt, actor, data } = event;
    const result = await inBackground(
      { built, env, values: opened.values, budget: EXTENSION_EVENT_BUDGET, seconds: EVENT_TIMEOUT_SECONDS, what: `its handler of ${type}`, d1, fetch: send },
      (ctx) => handler({ id, sequence, type, occurredAt, actor, data } as StoreEvent, ctx),
    );
    return result.ok ? { kind: "delivered" } : { kind: "retry", error: result.error };
  },
});
