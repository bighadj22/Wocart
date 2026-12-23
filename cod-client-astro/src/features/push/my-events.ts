import { useIdentity } from "@/features/auth/components/RequireAuth";
import type { Identity } from "@/lib/gate";
import { pushMemberOf, toldTo } from "../../../../cod-shared/push/audience";
import type { PushEvent } from "../../../../cod-shared/push/model";

/** Each notification's name on the profile page; its help is under the same key with `_help`. */
export const EVENT_KEYS = {
  "order.created": "notifications_event_created",
  "order.assigned": "notifications_event_assigned",
  "order.callback_due": "notifications_event_callback",
  "shipment.delivery_failed": "notifications_event_delivery_failed",
  "shipment.returned": "notifications_event_returned",
  "review.submitted": "notifications_event_review",
  "stock.low": "notifications_event_stock",
  "checkout.abandoned": "notifications_event_checkout",
} as const satisfies Record<PushEvent, string>;

const eventsOf = ({ user, role, scopes }: Identity) => toldTo(pushMemberOf({ id: user.id, role, scopes }));

/** What the signed-in member's permissions let them be told of. */
export function useMyEvents(): readonly PushEvent[] {
  const identity = useIdentity();
  return identity ? eventsOf(identity) : [];
}
