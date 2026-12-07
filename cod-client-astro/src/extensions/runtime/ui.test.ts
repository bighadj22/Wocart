/**
 * `wocart:dashboard/ui`, what an extension's screens may take from the
 * dashboard's design: the kit's components, its messages and its text rules,
 * and nothing else of the dashboard.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("astro:env/client", () => ({ PUBLIC_API_URL: "https://api.test" }));

import * as ui from "./ui";

const source = readFileSync(new URL("./ui.ts", import.meta.url), "utf8");
const specifiers = [...source.matchAll(/from\s+"([^"]+)"/g)].map((match) => match[1]!);

describe("wocart:dashboard/ui", () => {
  it("reaches only the kit, the messages and the text rules", () => {
    const outside = specifiers.filter((spec) => !/^@\/components\/ui\/[a-z-]+$/.test(spec) && spec !== "@/lib/notify" && spec !== "@/i18n/core");
    expect(outside).toEqual([]);
  });

  it("leaves out the parts every page already mounts: the toast host and the dialog provider", () => {
    expect(specifiers).not.toContain("@/components/ui/ToastHost");
    expect(Object.keys(ui)).not.toContain("ConfirmDialogProvider");
    expect(Object.keys(ui)).not.toContain("ToastHost");
  });

  it("is exactly this list, so a change to what extensions may use is a choice", () => {
    expect(Object.keys(ui).sort()).toEqual(
      [
        "ACTION_TOAST_MS", "Alert", "Badge", "Button", "Card", "CellEmpty", "Dialog", "DropdownItem", "DropdownLink", "DropdownMenu", "DropdownSeparator",
        "EmptyState", "ErrorBoundary", "Field", "FilterPill", "IconButton", "InfoTip", "Initial", "Input", "LinkButton", "ListToolbar", "PageHeader",
        "RowActions", "RowTitle", "Select", "Skeleton", "StatCard", "StatGroup", "StatStrip", "StickyFormActions", "Table", "TableBody", "TableCell",
        "TableHead", "TableHeader", "TableRow", "TableSkeleton", "Tabs", "Textarea", "buttonVariants", "inputClass", "makeT", "notify", "openRowOnClick",
        "showRowOnClick", "textareaClass", "useConfirmDialog",
      ].sort(),
    );
  });

  it("gives screens the dashboard's text rules: plural forms and numbers in the language", () => {
    const t = ui.makeT({ items_one: "{count} item", items_other: "{count} items", items_many: "{count} de produits" }, {}, "fr");
    expect([t("items", { count: 1 }), t("items", { count: 3 }), t("items", { count: 1_000_000 })]).toEqual(["1 item", "3 items", "1\u202f000\u202f000 de produits"]);
  });
});
