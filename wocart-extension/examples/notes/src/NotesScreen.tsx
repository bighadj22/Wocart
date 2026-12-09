import { useEffect, useMemo, useState, type FormEvent } from "react";
import { NotebookPen, Pin } from "lucide-react";
import { ApiError, useExtension } from "wocart:dashboard";
import { Badge, Button, Card, EmptyState, Field, PageHeader, Skeleton, Textarea, makeT, notify, useConfirmDialog } from "wocart:dashboard/ui";
import type { Page } from "@wocart/extension";
import type { Note } from "./passport";
import { messages } from "./messages";

const newId = () => `note-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export default function NotesScreen() {
  const extension = useExtension();
  const t = useMemo(() => makeT(messages[extension.locale], messages.en, extension.locale), [extension.locale]);
  const confirm = useConfirmDialog();
  const [page, setPage] = useState<Page<Note> | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const canWrite = extension.can("notes:write");

  const load = () =>
    extension
      .api<Page<Note>>("/api/ext/notes")
      .then(setPage)
      .catch(() => notify.error(t("failed")));

  useEffect(() => {
    void load();
  }, []);

  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    try {
      await extension.api(`/api/ext/notes/${newId()}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, pinned: false, revision: null }) });
      setText("");
      notify.success(t("saved"));
      await load();
    } catch (error) {
      notify.error(error instanceof ApiError && error.code === "NOTE_CHANGED" ? t("changed") : t("failed"));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    if (!(await confirm({ title: t("confirm_remove"), tone: "danger", confirmLabel: t("remove") }))) return;
    try {
      await extension.api(`/api/ext/notes/${id}`, { method: "DELETE" });
      notify.success(t("removed"));
      await load();
    } catch {
      notify.error(t("failed"));
    }
  };

  return (
    <div className="mx-auto max-w-[1144px] space-y-4 px-4 pt-5 sm:px-8 sm:pt-8" dir={extension.dir} data-extension-notes="">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      {canWrite && (
        <Card title={t("add")}>
          <form onSubmit={add} className="space-y-3">
            <Field label={t("text")}>
              <Textarea value={text} onChange={(event) => setText(event.target.value)} maxLength={2000} required />
            </Field>
            <Button type="submit" disabled={busy || !text.trim()}>
              {t("save")}
            </Button>
          </form>
        </Card>
      )}
      {page === null ? (
        <Skeleton className="h-24 w-full" />
      ) : page.items.length === 0 ? (
        <EmptyState icon={<NotebookPen aria-hidden="true" />} title={t("empty")} description={canWrite ? t("empty_hint") : undefined} />
      ) : (
        <ul className="space-y-2">
          {page.items.map((note) => (
            <li key={note.id}>
              <Card>
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 whitespace-pre-wrap text-sm text-card-foreground">{note.data.text}</p>
                  <div className="flex shrink-0 items-center gap-2">
                    {note.data.pinned && (
                      <Badge tone="info">
                        <Pin className="size-3" aria-hidden="true" />
                        {t("pinned")}
                      </Badge>
                    )}
                    {canWrite && (
                      <Button variant="ghost" size="sm" onClick={() => void remove(note.id)}>
                        {t("remove")}
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
