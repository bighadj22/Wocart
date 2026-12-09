import { describe, expect, it } from "vitest";
import { verifiedBy } from "./verified";

describe("a verified extension", () => {
  it("is one installed from the npm registry under a listed publisher's scope", () => {
    expect(verifiedBy({ name: "@wocart/studio", version: "0.1.1", source: "registry" })).toBe("Wocart");
  });

  it("is never one from a folder, a tarball or another source, whatever its name", () => {
    expect(verifiedBy({ name: "@wocart/studio", version: "0.1.1", source: "folder" })).toBeNull();
    expect(verifiedBy({ name: "@wocart/studio", version: "0.1.1", source: "other" })).toBeNull();
  });

  it("is never one under another scope, nor one whose name only starts like a listed scope", () => {
    expect(verifiedBy({ name: "@someone/reports", version: "1.0.0", source: "registry" })).toBeNull();
    expect(verifiedBy({ name: "@wocart-fan/reports", version: "1.0.0", source: "registry" })).toBeNull();
    expect(verifiedBy({ name: "wocart-reports", version: "1.0.0", source: "registry" })).toBeNull();
  });

  it("is never one the build knows nothing about", () => {
    expect(verifiedBy(null)).toBeNull();
    expect(verifiedBy(undefined)).toBeNull();
  });
});
