/**
 * The contract declares the store's data in the shapes its Business Events
 * carry, and the platform writes those shapes in `cod-shared`. They are the
 * same, exactly: a change on either side fails here (and in `tsc`) until the
 * other follows.
 */
import { describe, expect, it } from "vitest";
import { ORDER_STATUSES as PLATFORM_STATUSES, type OrderStatus as PlatformStatus } from "../../../cod-shared/orders/lifecycle";
import type { Money as PlatformMoney, OrderLineSnapshot as PlatformLine, OrderSnapshot as PlatformOrder, Place as PlatformPlace } from "../../../cod-shared/events/snapshots";
import type { EventDataMap as PlatformEvents } from "../../../cod-shared/events/catalogue";
import { EVENT_TYPES as PLATFORM_EVENT_TYPES } from "../../../cod-shared/events/catalogue";
import { platformScopeProblem } from "../../../cod-shared/extensions/access";
import { EVENT_SCOPES, EVENT_TYPES, type EventDataMap } from "../../../wocart-extension/src/events";
import type { MediaDelivery as PlatformMedia } from "../../../cod-shared/media/delivery";
import { STORE_LOCALES } from "../../../cod-shared/i18n/locales";
import { ORDER_STATUSES, type Money, type OrderLineSnapshot, type OrderSnapshot, type OrderStatus, type Place } from "../../../wocart-extension/src/data";
import type { MediaDelivery } from "../../../wocart-extension/src/context";
import { EXTENSION_LANGUAGES } from "../../../wocart-extension/src/passport";
import { MEDIA_FOLDERS, MEDIA_TYPES, UPLOAD_FOLDERS, isMediaKey, mediaUrl, type MediaImage, type UploadSend, type UploadTicket } from "../../../wocart-extension/src/media";
import { MAX_LANDING_IMAGE_GAP, type LandingPageImage } from "../../../wocart-extension/src/data";
import { IMAGE_TYPES, MEDIA_FOLDERS as PLATFORM_FOLDERS, UPLOAD_FOLDERS as PLATFORM_UPLOAD_FOLDERS, isMediaKey as platformIsMediaKey } from "../../../cod-shared/media/keys";
import { mediaUrl as platformMediaUrl } from "../../../cod-shared/media/delivery";
import type { MediaImage as PlatformImage } from "../../../cod-shared/media/model";
import type { LandingImageView } from "../../../cod-shared/media/views";
import type { UploadSend as PlatformSend, UploadTicket as PlatformTicket } from "../../../cod-shared/media/library";

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const holds = <T extends true>(value: T) => value;

holds<Equal<OrderSnapshot, PlatformOrder>>(true);
holds<Equal<OrderLineSnapshot, PlatformLine>>(true);
holds<Equal<Money, PlatformMoney>>(true);
type Same = { [T in keyof PlatformEvents]: T extends keyof EventDataMap ? Equal<EventDataMap[T], PlatformEvents[T]> : false }[keyof PlatformEvents];
holds<Equal<Same, true>>(true);
holds<Equal<Place<number>, PlatformPlace<number>>>(true);
holds<Equal<OrderStatus, PlatformStatus>>(true);
holds<Equal<MediaDelivery, PlatformMedia>>(true);
holds<Equal<MediaImage, PlatformImage>>(true);
holds<Equal<UploadSend, PlatformSend>>(true);
holds<Equal<UploadTicket, PlatformTicket>>(true);
holds<Equal<LandingPageImage, LandingImageView>>(true);

describe("the contract's data", () => {
  it("names the order statuses the platform has, in its order", () => {
    expect(ORDER_STATUSES).toEqual(PLATFORM_STATUSES);
  });

  it("names the folders, image types and spacing the Media Library and landing pages take", () => {
    expect(MEDIA_FOLDERS).toBe(PLATFORM_FOLDERS);
    expect(UPLOAD_FOLDERS).toBe(PLATFORM_UPLOAD_FOLDERS);
    expect(MEDIA_TYPES).toEqual(IMAGE_TYPES);
    expect(MAX_LANDING_IMAGE_GAP).toBe(200);
  });

  it("is the platform's one rule for Media Keys, and builds their URLs as the platform does", () => {
    expect(isMediaKey).toBe(platformIsMediaKey);
    const delivery = { kind: "imagekit" as const, origin: "https://ik.imagekit.io/wocart/stores/maysa" };
    for (const key of ["products/2026/a.webp", "landing/x_1-2.jpg", "reviews/r/p.webp"]) expect(mediaUrl(key, delivery)).toBe(platformMediaUrl(key, delivery));
    for (const key of ["", "products", "products/", "products/../a", "products/.a", "other/a.jpg", "products/a b.jpg", "products/a?b", `products/${"a".repeat(512)}`]) {
      expect(isMediaKey(key)).toBe(false);
      expect(() => mediaUrl(key, delivery)).toThrow(TypeError);
    }
  });

  it("names every event the store publishes, each with scopes an extension can be given", () => {
    expect([...EVENT_TYPES].sort()).toEqual([...PLATFORM_EVENT_TYPES].sort());
    for (const scope of Object.values(EVENT_SCOPES).flat()) expect(platformScopeProblem(scope)).toBeNull();
  });

  it("asks a label in each of the store's languages", () => {
    expect([...EXTENSION_LANGUAGES].sort()).toEqual([...STORE_LOCALES].sort());
  });
});
