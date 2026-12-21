import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";

export function PageHeader({
  title,
  subtitle,
  backHref,
  backLabel,
  actions,
  badges,
  media,
  className = "",
}: {
  title: ReactNode;
  /** Status marks shown beside the title. */
  badges?: ReactNode;
  /** A small picture of the record: its image or initial. */
  media?: ReactNode;
  subtitle?: ReactNode;
  backHref?: string;
  backLabel?: string;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header
      className={`mb-7 flex min-h-10 flex-wrap items-center justify-between gap-x-4 gap-y-3 ${className}`}
    >
      <div className="flex min-w-0 items-center gap-2">
        {backHref && (
          <a
            href={backHref}
            aria-label={backLabel}
            className="grid size-10 shrink-0 place-items-center rounded-full bg-card text-foreground shadow-card transition-colors hover:bg-subtle"
          >
            <ArrowLeft
              size={16}
              className="rtl:rotate-180"
              aria-hidden="true"
            />
          </a>
        )}
        {media && <div className="me-1 shrink-0">{media}</div>}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h1 className="text-[22px] font-semibold sm:text-[26px] leading-tight text-foreground ltr:tracking-[-0.02em]">{title}</h1>
            {badges}
          </div>
          {subtitle && (
            <p className="mt-0.5 max-w-2xl text-sm text-muted-foreground">
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          {actions}
        </div>
      )}
    </header>
  );
}
