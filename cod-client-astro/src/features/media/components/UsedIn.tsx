import { ArrowUpRight } from "lucide-react";
import { Skeleton } from "@/components/ui";
import { EXTENSIONS } from "@/extensions";
import { useT } from "@/i18n/react";
import type { MediaUse } from "../api";
import { hrefOfUse } from "../model";
import type { useImageUses } from "../useImageUses";

function Use({ use }: { use: MediaUse }) {
  const t = useT("media");
  const href = hrefOfUse(use);
  const title = use.place === "extension" ? (EXTENSIONS.find(({ passport }) => passport.key === use.id)?.passport.name ?? use.id) : use.title;
  const words = (
    <span className="flex min-w-0 flex-1 flex-col items-start">
      <span dir="auto" className="max-w-full truncate text-sm font-medium text-foreground">{title ?? t(`places.${use.place}`)}</span>
      {title && <span className="text-xs text-muted-foreground">{t(`places.${use.place}`)}</span>}
    </span>
  );
  if (href === null) return <div className="flex min-h-11 items-center gap-3 px-3 py-2">{words}</div>;
  return (
    <a href={href} target="_blank" rel="noreferrer" className="flex min-h-11 items-center gap-3 px-3 py-2 outline-none transition-colors hover:bg-foreground/[0.04] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
      {words}
      <ArrowUpRight size={16} className="shrink-0 text-muted-foreground rtl:-scale-x-100" aria-hidden="true" />
    </a>
  );
}

/** What in the store shows an image, each with the page where a merchant takes it away. */
export function UsedIn({ found }: { found: ReturnType<typeof useImageUses> }) {
  const t = useT("media");
  const common = useT("common");
  return (
    <section className="mt-5">
      <h3 className="mb-2 text-sm font-semibold text-foreground">{t("used.title")}</h3>
      {found.status === "loading" && (
        <div role="status" aria-busy="true">
          <Skeleton className="h-11 w-full rounded-xl" />
        </div>
      )}
      {found.status === "error" && (
        <p role="alert" className="text-sm text-muted-foreground">
          {t("used.failed")}{" "}
          <button type="button" onClick={found.reload} className="font-semibold text-foreground underline underline-offset-4">
            {common("retry")}
          </button>
        </p>
      )}
      {found.status === "ready" && found.uses.length === 0 && <p className="text-sm text-muted-foreground">{t("used.nowhere")}</p>}
      {found.status === "ready" && found.uses.length > 0 && (
        <>
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
            {found.uses.map((use) => (
              <li key={`${use.place}|${use.id}`}>
                <Use use={use} />
              </li>
            ))}
          </ul>
          {found.more && <p className="mt-2 text-xs text-muted-foreground">{t("used.more")}</p>}
        </>
      )}
    </section>
  );
}
