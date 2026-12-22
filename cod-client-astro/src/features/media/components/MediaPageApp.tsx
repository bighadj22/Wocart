import { useState } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { DashboardPage } from "@/components/layout/page";
import { Alert, Button, PageHeader, useConfirmDialog } from "@/components/ui";
import { canScope, RequireAuth, useIdentity } from "@/features/auth/components/RequireAuth";
import { useT } from "@/i18n/react";
import { notify } from "@/lib/notify";
import { SCOPES } from "../../../../../cod-shared/rbac/scopes";
import type { LibraryImage, MediaFolderInfo } from "../api";
import { failureText } from "../model";
import { useMediaLibrary } from "../useMediaLibrary";
import { MediaBrowser } from "./MediaBrowser";
import { MediaDetailsPanel } from "./MediaDetailsPanel";
import { MoveToFolder } from "./MoveToFolder";

const NONE: ReadonlySet<string> = new Set();

/** Every image of the store in one place: added, looked at, and deleted once nothing shows it. */
function MediaLibraryPage() {
  const t = useT("media");
  const common = useT("common");
  const confirm = useConfirmDialog();
  const identity = useIdentity();
  const canManage = canScope(identity, SCOPES.PRODUCTS_MANAGE);
  const library = useMediaLibrary();
  const [selected, setSelected] = useState<ReadonlySet<string>>(NONE);
  /** The images the store refused to delete: marked, so the merchant sees which. */
  const [inUse, setInUse] = useState<ReadonlySet<string>>(NONE);
  const [opened, setOpened] = useState<LibraryImage | null>(null);
  const [busy, setBusy] = useState(false);

  function toggle(key: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  async function remove(keys: string[]) {
    const accepted = await confirm({
      title: t("delete.title", { count: keys.length }),
      description: t("delete.description"),
      confirmLabel: common("delete"),
      tone: "danger",
    });
    if (!accepted) return;
    setBusy(true);
    try {
      const { deleted, shown } = await library.remove(keys);
      setInUse((current) => new Set([...current, ...shown]));
      setSelected(NONE);
      if (deleted > 0) {
        setOpened(null);
        notify.success(t("delete.done", { count: deleted }));
      }
      if (shown.length > 0) notify.error(t("delete.in_use", { count: shown.length }));
    } catch (cause) {
      notify.error(failureText(cause, t, common));
    } finally {
      setBusy(false);
    }
  }

  async function move(keys: string[], folder: MediaFolderInfo | null) {
    setBusy(true);
    try {
      await library.move(keys, folder?.id ?? null);
      setSelected(NONE);
      setOpened((image) => image && { ...image, folderId: folder?.id ?? null });
      notify.success(folder ? t("move.done", { count: keys.length, folder: folder.name }) : t("move.out_done", { count: keys.length }));
    } catch (cause) {
      notify.error(failureText(cause, t, common));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <div className="rounded-xl bg-card p-4 shadow-card sm:p-5">
        <MediaBrowser
          library={{
            ...library,
            setFolder: (folder) => {
              setSelected(NONE);
              library.setFolder(folder);
            },
            setSearch: (search) => {
              setSelected(NONE);
              library.setSearch(search);
            },
          }}
          selected={selected}
          markOf={(key) => (inUse.has(key) ? { label: t("in_use") } : undefined)}
          onToggle={canManage ? toggle : undefined}
          onOpen={setOpened}
          canUpload={canManage}
          disabled={busy}
          toolbar={
            selected.size > 0 && (
              <>
                <p className="text-sm font-semibold text-foreground" aria-live="polite">{t("selected", { count: selected.size })}</p>
                <div className="flex gap-2">
                  <Button type="button" variant="ghost" disabled={busy} onClick={() => setSelected(NONE)}>
                    {common("clear")}
                  </Button>
                  <MoveToFolder library={library} disabled={busy} onMove={(folder) => move([...selected], folder)} />
                  <Button type="button" variant="dangerOutline" disabled={busy} onClick={() => void remove([...selected])}>
                    {busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Trash2 size={16} aria-hidden="true" />}
                    {common("delete")}
                  </Button>
                </div>
              </>
            )
          }
        />
      </div>
      {opened && (
        <MediaDetailsPanel
          key={opened.key}
          image={opened}
          folders={library.folders}
          refused={inUse.has(opened.key)}
          canManage={canManage}
          busy={busy}
          onRename={async (name) => setOpened(await library.rename(opened.key, name))}
          onMove={(folder) => void move([opened.key], folder)}
          onDelete={() => void remove([opened.key])}
          onClose={() => setOpened(null)}
        />
      )}
    </>
  );
}

function Gated() {
  const auth = useT("auth");
  const identity = useIdentity();
  return (
    <DashboardPage>
      {canScope(identity, SCOPES.PRODUCTS_READ) ? <MediaLibraryPage /> : <Alert role="alert" tone="critical">{auth("no_access")}</Alert>}
    </DashboardPage>
  );
}

export default function MediaPageApp() {
  return (
    <RequireAuth>
      <Gated />
    </RequireAuth>
  );
}
