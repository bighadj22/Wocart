import { fileURLToPath } from "node:url";
import { NotebookPen } from "lucide-react";
import { defineDashboardExtension } from "@wocart/extension/dashboard";
import { passport } from "./passport";

export default defineDashboardExtension({
  passport,
  pages: [{ path: "/ext/notes", component: fileURLToPath(new URL("./NotesScreen.tsx", import.meta.url)), frame: "dashboard", permission: "notes:view" }],
  links: [{ href: "/ext/notes", label: { ar: "الملاحظات", en: "Notes", fr: "Notes" }, icon: NotebookPen, permission: "notes:view" }],
});
