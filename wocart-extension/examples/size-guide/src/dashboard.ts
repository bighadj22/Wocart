import { fileURLToPath } from "node:url";
import { Ruler } from "lucide-react";
import { defineDashboardExtension } from "@wocart/extension/dashboard";
import { passport } from "./passport";

export default defineDashboardExtension({
  passport,
  pages: [{ path: "/ext/size-guide", component: fileURLToPath(new URL("./SizeGuideScreen.tsx", import.meta.url)), frame: "dashboard", permission: "size-guide:view" }],
  links: [{ href: "/ext/size-guide", label: { ar: "جداول المقاسات", en: "Size guide", fr: "Guide des tailles" }, icon: Ruler, permission: "size-guide:view" }],
});
