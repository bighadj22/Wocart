import type { ReactNode } from "react";
import { BellRing, PhoneCall, ShoppingBag, UserRoundCheck, type LucideIcon } from "lucide-react";
import { formatMoney } from "@/features/orders/model";
import type { Locale } from "@/i18n/config";
import type { useT } from "@/i18n/react";
import type { RecentNotice } from "../../../../cod-shared/push/recent";

/** A test this browser received: it is about no order, so only this browser keeps it. */
export interface TestNotice {
  id: string;
  type: "test";
  occurredAt: string;
  seen: boolean;
}

export type Notice = RecentNotice | TestNotice;

const LOOKS = {
  "order.created": { icon: ShoppingBag, title: "bell.order_created" },
  "order.assigned": { icon: UserRoundCheck, title: "bell.order_assigned" },
  "order.callback_due": { icon: PhoneCall, title: "bell.order_callback" },
  test: { icon: BellRing, title: "bell.test" },
} as const satisfies Record<Notice["type"], { icon: LucideIcon; title: string }>;

/** What a notification says and opens, in the bell and over the page alike. */
export function noticeLook(notice: Notice, t: ReturnType<typeof useT>, locale: Locale): { icon: LucideIcon; title: string; detail: ReactNode; href: string } {
  const { icon, title } = LOOKS[notice.type];
  if (notice.type === "test") return { icon, title: t(title), detail: t("bell.test_detail"), href: "/profile?section=notifications" };
  const { id, number, total } = notice.order;
  return {
    icon,
    title: t(title),
    detail: (
      <>
        <bdi className="whitespace-nowrap">{number}</bdi> · <bdi className="whitespace-nowrap">{formatMoney(Number(total.amount), locale)}</bdi>
      </>
    ),
    href: `/orders/${encodeURIComponent(id)}`,
  };
}
