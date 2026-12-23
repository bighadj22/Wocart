import type { ReactNode } from "react";
import { BellRing, PackageX, PhoneCall, ShoppingBag, ShoppingCart, Star, TrendingDown, Undo2, UserRoundCheck, type LucideIcon } from "lucide-react";
import { formatMoney } from "@/features/orders/model";
import type { Locale } from "@/i18n/config";
import type { useT } from "@/i18n/react";
import type { Money } from "../../../../cod-shared/events/snapshots";
import { stockPageOf } from "../../../../cod-shared/inventory/list-view";
import type { OrderPushEvent } from "../../../../cod-shared/push/model";
import type { RecentNotice } from "../../../../cod-shared/push/recent";

/** A test this browser received: nothing happened in the store, so only this browser keeps it. */
export interface TestNotice {
  id: string;
  type: "test";
  occurredAt: string;
  seen: boolean;
}

export type Notice = RecentNotice | TestNotice;

const ABOUT_ORDERS = {
  "order.created": { icon: ShoppingBag, title: "bell.order_created" },
  "order.assigned": { icon: UserRoundCheck, title: "bell.order_assigned" },
  "order.callback_due": { icon: PhoneCall, title: "bell.order_callback" },
  "shipment.delivery_failed": { icon: PackageX, title: "bell.delivery_failed" },
  "shipment.returned": { icon: Undo2, title: "bell.parcel_returned" },
} as const satisfies Record<OrderPushEvent, { icon: LucideIcon; title: string }>;

interface Look {
  icon: LucideIcon;
  title: string;
  detail: ReactNode;
  href: string;
}

/** What a notification says and opens, in the bell and over the page alike. */
export function noticeLook(notice: Notice, t: ReturnType<typeof useT>, locale: Locale): Look {
  const price = ({ amount }: Money) => <bdi className="whitespace-nowrap">{formatMoney(Number(amount), locale)}</bdi>;
  switch (notice.type) {
    case "test":
      return { icon: BellRing, title: t("bell.test"), detail: t("bell.test_detail"), href: "/profile?section=notifications" };
    case "review.submitted":
      return {
        icon: Star,
        title: t("bell.review"),
        detail: (
          <>
            <bdi className="whitespace-nowrap">{notice.review.rating}/5</bdi> · <bdi>{notice.review.product}</bdi>
          </>
        ),
        href: "/reviews",
      };
    case "stock.low": {
      const { name, variantLabel, sku, inventory } = notice.stock;
      const left = inventory > 0;
      return {
        icon: TrendingDown,
        title: t(left ? "bell.stock_low" : "bell.stock_out"),
        detail: (
          <>
            <bdi>{variantLabel ? `${name} (${variantLabel})` : name}</bdi>
            {left && <> · {t("bell.stock_left", { units: inventory })}</>}
          </>
        ),
        href: stockPageOf({ sku, name }),
      };
    }
    case "checkout.abandoned": {
      const { product, products, subtotal } = notice.checkout;
      return {
        icon: ShoppingCart,
        title: t("bell.abandoned_order"),
        detail: (
          <>
            {product && <bdi>{product}</bdi>}
            {products > 1 && (
              <>
                {" "}
                <bdi>+{products - 1}</bdi>
              </>
            )}
            {product && subtotal && " · "}
            {subtotal && price(subtotal)}
          </>
        ),
        href: "/orders/abandoned",
      };
    }
    default: {
      const { icon, title } = ABOUT_ORDERS[notice.type];
      const { id, number, total } = notice.order;
      return {
        icon,
        title: t(title),
        detail: (
          <>
            <bdi className="whitespace-nowrap">{number}</bdi> · {price(total)}
          </>
        ),
        href: `/orders/${encodeURIComponent(id)}`,
      };
    }
  }
}
