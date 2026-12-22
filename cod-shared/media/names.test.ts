import { describe, expect, it } from "vitest";
import { FOLDER_NAME_MAX, IMAGE_NAME_MAX, folderName, imageName, nameOfFile } from "./names";

describe("an image's name", () => {
  it("is its file's, without the ending of an image", () => {
    expect(nameOfFile("robe_rouge.v2.JPG")).toBe("robe_rouge.v2");
    expect(nameOfFile("robe.jpeg")).toBe("robe");
    expect(nameOfFile("robe.webp")).toBe("robe");
    expect(nameOfFile("catalogue 2026.12")).toBe("catalogue 2026.12");
    expect(nameOfFile(".png")).toBeNull();
  });

  it("is one line, composed, and no longer than a name may be", () => {
    expect(imageName("  Été\n\t2026\u0000 ")).toBe("Été 2026");
    expect(imageName("e\u0301te\u0301")).toBe("\u00e9t\u00e9");
    expect(imageName(" \u0007 ")).toBeNull();
    expect([...imageName("👗".repeat(IMAGE_NAME_MAX + 5))!]).toHaveLength(IMAGE_NAME_MAX);
  });
});

it("a folder's name follows the same rule, shorter", () => {
  expect(folderName(" صور   الصيف ")).toBe("صور الصيف");
  expect(folderName("x".repeat(80))).toHaveLength(FOLDER_NAME_MAX);
  expect(folderName("  ")).toBeNull();
});
