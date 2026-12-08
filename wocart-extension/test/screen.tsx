import { ApiError, useExtension } from "wocart:dashboard";
import { Badge, Button, Card, EmptyState, Field, Input, PageHeader, Table, TableBody, TableCell, TableRow, makeT, notify, useConfirmDialog, type Translate } from "wocart:dashboard/ui";
import { NotebookPen } from "lucide-react";
import type { DashboardExtension } from "@wocart/extension/dashboard";
import type { ExtensionRoute, StoredDocument } from "@wocart/extension";

const messages = { en: { title: "Notes", empty: "No notes yet", saved: "Saved" } };

export default function NotesScreen() {
  const extension = useExtension();
  const t: Translate = makeT(messages.en, messages.en, extension.locale);
  const confirm = useConfirmDialog();
  const save = async () => {
    if (!(await confirm({ title: t("title"), tone: "danger", consequences: [{ text: "x", kept: true }] }))) return;
    try {
      await extension.api<StoredDocument<{ text: string }>>("/api/ext/notes/notes/a", { method: "POST" });
      notify.success(t("saved"));
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) notify.error(error.message);
    }
  };
  return (
    <div dir={extension.dir}>
      <PageHeader title={t("title")} badges={<Badge tone="info">{extension.key}</Badge>} />
      <Card title={t("title")}>
        <EmptyState icon={<NotebookPen />} title={t("empty")} />
        <Field label="Text">
          <Input name="text" />
        </Field>
        <Table>
          <TableBody>
            <TableRow>
              <TableCell numeric>1</TableCell>
            </TableRow>
          </TableBody>
        </Table>
        {extension.can("notes:write") && <Button onClick={save}>{t("saved")}</Button>}
        {/* @ts-expect-error */}
        <Badge tone="loud">x</Badge>
      </Card>
    </div>
  );
}

export const dashboard: DashboardExtension = {
  passport: { key: "notes", name: "Notes", version: "0.1.0", publisher: "x", platform: ">=10.3.0", about: messages.en as never, permissions: {} },
  links: [{ href: "/ext/notes", label: { ar: "x", en: "x", fr: "x" }, icon: NotebookPen, permission: "notes:view" }],
};

export const route: ExtensionRoute = {
  method: "GET",
  path: "/notes",
  permission: "notes:view",
  async handle(request, ctx) {
    const page = await ctx.storage?.collection<{ text: string }>("notes").query({ where: { orderId: request.query.order ?? null }, limit: 10 });
    return { body: page?.items.map((item) => item.data.text) ?? [] };
  },
};
