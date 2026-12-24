import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Plus, Ruler } from "lucide-react";
import { ApiError, useExtension } from "wocart:dashboard";
import { Alert, Button, Card, Dialog, EmptyState, Field, Input, PageHeader, Skeleton, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Textarea, makeT, notify, useConfirmDialog, type Translate } from "wocart:dashboard/ui";
import type { Page, StoredDocument } from "@wocart/extension";
import { say, tableFromText, textFromTable } from "./guide";
import { messages } from "./messages";
import { EVERY_PRODUCT, type Guide, type Words } from "./passport";

const LANGUAGES = ["ar", "fr", "en"] as const;
const EXAMPLE = "S | 88 | 92\nM | 92 | 96";
type Draft = { tag: string; every: boolean; title: Words; tip: Words; table: string; revision: string | null };
const NEW: Draft = { tag: "", every: false, title: {}, tip: {}, table: "", revision: null };
const draftOf = ({ id, data, revision }: StoredDocument<Guide>): Draft => ({ tag: id, every: id === EVERY_PRODUCT, title: data.title, tip: data.tip, table: textFromTable(data), revision });

function SizeTable({ head, rows }: Pick<Guide, "head" | "rows">) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <Table>
        <TableHeader>
          <TableRow>{head.map((cell, column) => <TableHead key={column}><bdi>{cell}</bdi></TableHead>)}</TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row, index) => (
            <TableRow key={index}>{row.map((cell, column) => <TableCell key={column}><bdi>{cell}</bdi></TableCell>)}</TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function Editor({ draft: opened, t, onClose, onSaved }: { draft: Draft; t: Translate; onClose: () => void; onSaved: () => void }) {
  const { api, locale } = useExtension();
  const [draft, setDraft] = useState(opened);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const table = tableFromText(draft.table);
  const isNew = draft.revision === null;
  const languages = [locale, ...LANGUAGES.filter((language) => language !== locale)];

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      const { title, tip, revision } = draft;
      await api("/api/ext/size-guide/guides/save", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tag: draft.every ? EVERY_PRODUCT : draft.tag, title, tip, ...table, revision }) });
      notify.success(t("saved"));
      onSaved();
    } catch (error) {
      setProblem(error instanceof ApiError && error.code && error.code in messages.en ? error.code : "failed");
      setBusy(false);
    }
  };

  return (
    <Dialog
      onClose={onClose}
      placement="end"
      title={isNew ? t("add") : draft.every ? t("every") : draft.tag}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t("cancel")}</Button>
          <Button type="submit" form="size-guide" disabled={busy}>{t("save")}</Button>
        </>
      }
    >
      <form id="size-guide" onSubmit={save} className="space-y-4">
        {problem && <Alert tone="critical" role="alert">{t(problem)}</Alert>}
        {isNew && (
          <div className="space-y-2">
            {!draft.every && (
              <Field label={t("tag")} hint={t("tag_hint")}>
                <Input value={draft.tag} maxLength={64} required onChange={(event) => setDraft({ ...draft, tag: event.target.value })} />
              </Field>
            )}
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input type="checkbox" className="size-4 accent-primary" checked={draft.every} onChange={(event) => setDraft({ ...draft, every: event.target.checked })} />
              {t("for_every")}
            </label>
          </div>
        )}
        {languages.map((language) => (
          <Field key={language} label={t("name", { language: t(`language_${language}`) })}>
            <Input value={draft.title[language] ?? ""} maxLength={80} dir={language === "ar" ? "rtl" : "ltr"} lang={language} onChange={(event) => setDraft({ ...draft, title: { ...draft.title, [language]: event.target.value } })} />
          </Field>
        ))}
        <Field label={t("table")} hint={t("table_hint")}>
          <Textarea value={draft.table} rows={7} required placeholder={EXAMPLE} className="font-mono" dir="auto" onChange={(event) => setDraft({ ...draft, table: event.target.value })} />
        </Field>
        {table.head.length > 1 && table.rows.length > 0 && (
          <section aria-label={t("preview")} className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">{t("preview")}</p>
            <SizeTable {...table} />
          </section>
        )}
        {languages.map((language) => (
          <Field key={language} label={t("tip", { language: t(`language_${language}`) })}>
            <Textarea value={draft.tip[language] ?? ""} rows={2} maxLength={300} dir={language === "ar" ? "rtl" : "ltr"} lang={language} onChange={(event) => setDraft({ ...draft, tip: { ...draft.tip, [language]: event.target.value } })} />
          </Field>
        ))}
      </form>
    </Dialog>
  );
}

export default function SizeGuideScreen() {
  const { api, can, locale } = useExtension();
  const t = useMemo(() => makeT(messages[locale], messages.en, locale), [locale]);
  const confirm = useConfirmDialog();
  const [guides, setGuides] = useState<StoredDocument<Guide>[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const canEdit = can("size-guide:edit");

  const load = async (after: string | null = null) => {
    try {
      const page = await api<Page<Guide>>(`/api/ext/size-guide/guides${after ? `?cursor=${encodeURIComponent(after)}` : ""}`);
      setGuides((shown) => (after ? [...(shown ?? []), ...page.items] : page.items));
      setCursor(page.cursor);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };
  useEffect(() => void load(), []);

  const remove = async (tag: string) => {
    if (!(await confirm({ title: t("confirm_remove"), description: t("confirm_note"), tone: "danger", confirmLabel: t("remove") }))) return;
    try {
      await api("/api/ext/size-guide/guides/remove", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tag }) });
      notify.success(t("removed"));
    } catch {
      notify.error(t("failed"));
    }
    await load();
  };

  const add = canEdit && (
    <Button onClick={() => setDraft(NEW)}>
      <Plus className="size-4" aria-hidden="true" />
      {t("add")}
    </Button>
  );
  return (
    <div className="mx-auto max-w-[1144px] space-y-5 px-4 pt-5 pb-10 sm:px-8 sm:pt-8" data-extension-size-guide="">
      <PageHeader title={t("title")} subtitle={t("subtitle")} actions={guides?.length ? add : undefined} />
      {failed && <Alert tone="critical" role="alert">{t("failed")}</Alert>}
      {guides === null ? (
        !failed && <Skeleton className="h-40 w-full" />
      ) : guides.length === 0 ? (
        <Card>
          <EmptyState icon={<Ruler size={20} aria-hidden="true" />} title={t("empty")} description={t("empty_hint")} action={add || undefined} />
        </Card>
      ) : (
        <ul className="grid gap-4 lg:grid-cols-2">
          {guides.map((guide) => (
            <li key={guide.id} data-guide={guide.id}>
              <Card
                title={say(guide.data.title, locale)}
                subtitle={`${guide.id === EVERY_PRODUCT ? t("every") : guide.id}, ${t("rows", { count: guide.data.rows.length })}`}
                action={
                  canEdit && (
                    <span className="flex gap-1">
                      <Button variant="ghost" size="sm" onClick={() => setDraft(draftOf(guide))}>{t("edit")}</Button>
                      <Button variant="ghost" size="sm" onClick={() => void remove(guide.id)}>{t("remove")}</Button>
                    </span>
                  )
                }
              >
                <SizeTable head={guide.data.head} rows={guide.data.rows.slice(0, 4)} />
              </Card>
            </li>
          ))}
        </ul>
      )}
      {cursor && <Button variant="secondary" onClick={() => void load(cursor)}>{t("more")}</Button>}
      {draft && <Editor key={draft.revision ?? "new"} draft={draft} t={t} onClose={() => setDraft(null)} onSaved={() => { setDraft(null); void load(); }} />}
    </div>
  );
}
