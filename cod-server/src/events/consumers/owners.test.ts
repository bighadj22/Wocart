import { describe, expect, it } from "vitest";
import { PERSONAL_CONSUMER_KINDS, consumerKindsFor, consumerOwner, consumerPermissions } from "../../../../cod-shared/apps/catalog";
import { CONSUMER_KINDS } from "./index";
import { META_CAPI_KIND } from "./meta-capi";
import { EXTENSION_KIND } from "../../../../cod-shared/extensions/state";
import { PUSH_KIND } from "../../../../cod-shared/push/model";

describe("every Consumer Kind the store delivers to", () => {
  it("belongs to an App, to the merchant's Integrations, to one member, or to an extension, steered from the extension's own page", () => {
    const unowned = Object.keys(CONSUMER_KINDS).filter((kind) => consumerOwner(kind) === null);
    expect(unowned).toEqual([...PERSONAL_CONSUMER_KINDS, EXTENSION_KIND]);
    expect(consumerPermissions(EXTENSION_KIND)).toBeNull();
    expect(consumerKindsFor(["*"], "manage")).not.toContain(EXTENSION_KIND);
  });

  it("shows a member's own device to nobody else, whatever they may do", () => {
    expect(consumerPermissions(PUSH_KIND)).toBeNull();
    expect(consumerKindsFor(["*"], "read")).not.toContain(PUSH_KIND);
  });

  it("gives Meta conversions to the Meta App, and Telegram chats to the Telegram App", () => {
    expect(consumerOwner(META_CAPI_KIND)).toBe("meta");
    expect(consumerOwner("telegram")).toBe("telegram");
  });
});
