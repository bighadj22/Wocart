/**
 * The contract declares the store's data in the shapes its Business Events
 * carry, and the platform writes those shapes in `cod-shared`. They are the
 * same, exactly: a change on either side fails here (and in `tsc`) until the
 * other follows.
 */
import { describe, expect, it } from "vitest";
import { ORDER_STATUSES as PLATFORM_STATUSES, type OrderStatus as PlatformStatus } from "../../../cod-shared/orders/lifecycle";
import type { Money as PlatformMoney, OrderLineSnapshot as PlatformLine, OrderSnapshot as PlatformOrder, Place as PlatformPlace } from "../../../cod-shared/events/snapshots";
import type { MediaDelivery as PlatformMedia } from "../../../cod-shared/media/delivery";
import { STORE_LOCALES } from "../../../cod-shared/i18n/locales";
import { ORDER_STATUSES, type Money, type OrderLineSnapshot, type OrderSnapshot, type OrderStatus, type Place } from "../../../wocart-extension/src/data";
import type { MediaDelivery } from "../../../wocart-extension/src/context";
import { EXTENSION_LANGUAGES } from "../../../wocart-extension/src/passport";

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const holds = <T extends true>(value: T) => value;

holds<Equal<OrderSnapshot, PlatformOrder>>(true);
holds<Equal<OrderLineSnapshot, PlatformLine>>(true);
holds<Equal<Money, PlatformMoney>>(true);
holds<Equal<Place<number>, PlatformPlace<number>>>(true);
holds<Equal<OrderStatus, PlatformStatus>>(true);
holds<Equal<MediaDelivery, PlatformMedia>>(true);

describe("the contract's data", () => {
  it("names the order statuses the platform has, in its order", () => {
    expect(ORDER_STATUSES).toEqual(PLATFORM_STATUSES);
  });

  it("asks a label in each of the store's languages", () => {
    expect([...EXTENSION_LANGUAGES].sort()).toEqual([...STORE_LOCALES].sort());
  });
});
