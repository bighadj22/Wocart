import { EXTENSIONS } from "@/extensions";
import { canScope } from "@/features/auth/components/RequireAuth";

/** The key of Studio, the extension a store's pages are designed in. */
const STUDIO = "design";

/**
 * Where a landing page is designed: Studio, opened on that page. `missing`
 * when this store was built without it, `forbidden` for a member who may not
 * open it.
 */
export type Designer = { kind: "ready"; href: (landingPageId: string) => string } | { kind: "missing" } | { kind: "forbidden" };

export function designerFor(identity: Parameters<typeof canScope>[0]): Designer {
  const link = EXTENSIONS.find(({ passport }) => passport.key === STUDIO)?.links?.[0];
  if (!link) return { kind: "missing" };
  if (!canScope(identity, link.permission)) return { kind: "forbidden" };
  return { kind: "ready", href: (id) => `${link.href}?landing=${encodeURIComponent(id)}` };
}
