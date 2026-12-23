import { fileURLToPath } from "node:url";
import { Sheet } from "lucide-react";
import { defineDashboardExtension } from "@wocart/extension/dashboard";
import { passport } from "./passport";

export default defineDashboardExtension({
  passport,
  pages: [{ path: "/ext/sheets-orders", component: fileURLToPath(new URL("./SheetsScreen.tsx", import.meta.url)), frame: "dashboard", permission: "sheets-orders:view" }],
  links: [{ href: "/ext/sheets-orders", label: { ar: "Google Sheets", en: "Google Sheets", fr: "Google Sheets" }, icon: Sheet, permission: "sheets-orders:view" }],
});
