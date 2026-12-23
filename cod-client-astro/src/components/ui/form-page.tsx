import { useEffect, useRef, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { useT } from "@/i18n/react";
import { Alert } from "./alert";
import { Button } from "./button";
import { LinkButton } from "./link-button";
import { PageHeader } from "./page-header";
import { StickyFormActions } from "./sticky-form-actions";

/**
 * Every create and edit screen: a header with the way back, the form's cards,
 * and one bar at the bottom — Cancel and Save — that stays in reach however
 * long the form is. A save that is refused brings its first error into sight.
 * `aside` adds a narrow second column for wide forms.
 */
export function FormPage({
  title,
  badges,
  backHref,
  error,
  onSave,
  saving = false,
  saveLabel,
  canSave = true,
  aside,
  children,
}: {
  title: ReactNode;
  badges?: ReactNode;
  /** Where Back and Cancel go: the record, or the list it belongs to. */
  backHref: string;
  /** Why the last save failed. */
  error?: string | null;
  onSave: () => void;
  saving?: boolean;
  saveLabel?: string;
  /** False while the form cannot be saved yet (nothing changed, or invalid). */
  canSave?: boolean;
  aside?: ReactNode;
  children: ReactNode;
}) {
  const common = useT("common");
  const form = useRef<HTMLDivElement>(null);
  const pressed = useRef(false);

  useEffect(() => {
    if (!pressed.current || saving) return;
    pressed.current = false;
    form.current?.querySelector('[role="alert"]')?.scrollIntoView({ block: "center" });
  });

  function save() {
    pressed.current = true;
    onSave();
  }

  return (
    <div ref={form}>
      <PageHeader title={title} badges={badges} backHref={backHref} backLabel={common("back")} />
      {error && (
        <Alert role="alert" tone="critical" className="mb-4">
          <span>{error}</span>
        </Alert>
      )}
      {aside ? (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="min-w-0 space-y-4">{children}</div>
          <aside className="space-y-4">{aside}</aside>
        </div>
      ) : (
        <div className="space-y-4">{children}</div>
      )}
      <StickyFormActions className="mt-4">
        <LinkButton href={backHref} variant="secondary">
          {common("cancel")}
        </LinkButton>
        <Button type="button" onClick={save} disabled={saving || !canSave}>
          {saving && <Loader2 size={15} className="animate-spin" aria-hidden="true" />}
          {saving ? common("saving") : (saveLabel ?? common("save"))}
        </Button>
      </StickyFormActions>
    </div>
  );
}
