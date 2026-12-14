import { Info } from "lucide-react";
import { useT } from "@/i18n/react";

/** What a merchant should know about a Storefront Tag App: what it hides, when it shows, what it needs. */
export function TagNotes({ notes }: { notes: string[] }) {
  const t = useT("apps");
  return (
    <section className="rounded-xl bg-card px-5 py-4 shadow-card" aria-labelledby="tag-notes-title">
      <h2 id="tag-notes-title" className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <Info size={16} aria-hidden="true" className="text-muted-foreground" />
        {t("tags.notes_title")}
      </h2>
      <ul className="mt-3 list-disc space-y-1.5 ps-5 text-sm text-muted-foreground">
        {notes.map((note) => (
          <li key={note}>{note}</li>
        ))}
      </ul>
    </section>
  );
}
