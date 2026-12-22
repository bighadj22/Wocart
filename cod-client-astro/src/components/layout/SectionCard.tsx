import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

/** The top of a section's card: what it is about. */
export function SectionHeading({ icon: Icon, title, subtitle }: { icon: LucideIcon; title: string; subtitle: string }) {
  return (
    <div className="flex items-start gap-3 border-b border-border px-5 py-4">
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-accent-foreground">
        <Icon size={18} aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>
      </div>
    </div>
  );
}

/** One section of a page of sections: what it is about, its content, and its actions below. */
export function SectionCard({ icon, title, subtitle, footer, busy, children }: {
  icon: LucideIcon;
  title: string;
  subtitle: string;
  footer?: ReactNode;
  busy?: boolean;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} aria-busy={busy} className="rounded-xl bg-card shadow-card">
      <SectionHeading icon={icon} title={title} subtitle={subtitle} />
      {children}
      {footer && <div className="flex items-center justify-end gap-3 border-t border-border px-5 py-4">{footer}</div>}
    </section>
  );
}
