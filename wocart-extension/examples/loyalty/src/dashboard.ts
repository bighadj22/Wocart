import { fileURLToPath } from "node:url";
import { Gift } from "lucide-react";
import { defineDashboardExtension } from "@wocart/extension/dashboard";
import { passport } from "./passport";

const file = (name: string) => fileURLToPath(new URL(name, import.meta.url));

export default defineDashboardExtension({
  passport,
  pages: [{ path: "/ext/loyalty", component: file("./LoyaltyScreen.tsx"), frame: "dashboard", permission: "loyalty:view" }],
  links: [{ href: "/ext/loyalty", label: { ar: "نقاط الولاء", en: "Loyalty points", fr: "Points de fidélité" }, icon: Gift, permission: "loyalty:view" }],
  panels: [{ place: "customer", title: { ar: "نقاط الولاء", en: "Loyalty points", fr: "Points de fidélité" }, component: file("./CustomerPoints.tsx"), permission: "loyalty:view" }],
});
