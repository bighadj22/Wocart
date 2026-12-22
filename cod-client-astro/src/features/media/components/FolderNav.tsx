import { useState } from "react";
import { Folder, FolderOpen, FolderPlus, Images, LayoutTemplate, MoreHorizontal, Package, Pencil, Trash2, type LucideIcon } from "lucide-react";
import { DropdownItem, DropdownMenu, Select, useConfirmDialog } from "@/components/ui";
import { useT } from "@/i18n/react";
import { notify } from "@/lib/notify";
import type { MediaFolderInfo } from "../api";
import { failureText } from "../model";
import { EVERY_IMAGE, ownFolder, type LibraryFolder, type MediaLibraryView } from "../useMediaLibrary";
import { FolderNameDialog } from "./FolderNameDialog";

const STORE_FOLDERS: ReadonlyArray<{ key: LibraryFolder; icon: LucideIcon }> = [
  { key: EVERY_IMAGE, icon: Images },
  { key: "products", icon: Package },
  { key: "landing", icon: LayoutTemplate },
];

/** The folders of the library: the ones every store has, then the merchant's. A list beside the images; on a phone, one field above them. */
export function FolderNav({ library, canManage, disabled, scroll }: { library: MediaLibraryView; canManage: boolean; disabled: boolean; scroll: boolean }) {
  const t = useT("media");
  const common = useT("common");
  const confirm = useConfirmDialog();
  const [naming, setNaming] = useState<"new" | MediaFolderInfo | null>(null);
  const { folder: open, folders, setFolder } = library;
  const openFolder = folders.find((item) => item.id === ownFolder(open));

  async function remove(folder: MediaFolderInfo) {
    const accepted = await confirm({ title: t("folder.delete_title", { folder: folder.name }), description: t("folder.delete_description"), confirmLabel: common("delete"), tone: "danger" });
    if (!accepted) return;
    try {
      await library.deleteFolder(folder.id);
      notify.success(t("folder.deleted"));
    } catch (cause) {
      notify.error(failureText(cause, t, common));
    }
  }

  const menu = (folder: MediaFolderInfo) => (
    <DropdownMenu trigger={<MoreHorizontal size={16} aria-hidden="true" />} triggerLabel={t("folder.actions", { folder: folder.name })}>
      <DropdownItem onClick={() => setNaming(folder)}>
        <Pencil aria-hidden="true" />
        {t("folder.rename")}
      </DropdownItem>
      <DropdownItem danger onClick={() => void remove(folder)}>
        <Trash2 aria-hidden="true" />
        {t("folder.delete")}
      </DropdownItem>
    </DropdownMenu>
  );

  const row = (key: LibraryFolder, label: string, Icon: LucideIcon, folder?: MediaFolderInfo) => {
    const current = key === open;
    return (
      <li key={key} className={`flex items-center rounded-[11px] transition-colors ${current ? "bg-foreground/[0.07]" : "hover:bg-foreground/[0.04]"}`}>
        <button
          type="button"
          aria-current={current ? "true" : undefined}
          disabled={disabled}
          onClick={() => setFolder(key)}
          className={`flex min-h-9 min-w-0 flex-1 items-center gap-2.5 rounded-[11px] px-2.5 text-start text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring ${current ? "font-semibold text-foreground" : "font-medium text-muted-foreground hover:text-foreground"}`}
        >
          <Icon size={16} className="shrink-0" aria-hidden="true" />
          <span dir="auto" className="truncate" title={label}>{label}</span>
        </button>
        {current && folder && canManage && menu(folder)}
      </li>
    );
  };

  return (
    <nav aria-label={t("folders_label")} className="min-w-0">
      <div className="flex items-center gap-1.5 md:hidden">
        <Select aria-label={t("folders_label")} wrapperClassName="min-w-0 flex-1" value={open} disabled={disabled} onChange={(event) => setFolder(event.currentTarget.value)}>
          {STORE_FOLDERS.map(({ key }) => <option key={key} value={key}>{t(`folders.${key}`)}</option>)}
          {folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
        </Select>
        {openFolder && canManage && menu(openFolder)}
        {canManage && (
          <button type="button" aria-label={t("folder.new")} disabled={disabled} onClick={() => setNaming("new")} className="grid size-10 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground">
            <FolderPlus size={18} aria-hidden="true" />
          </button>
        )}
      </div>
      <div className={`hidden md:block ${scroll ? "max-h-[min(56dvh,560px)] overflow-y-auto overscroll-contain" : ""}`}>
        <ul className="space-y-0.5">{STORE_FOLDERS.map(({ key, icon }) => row(key, t(`folders.${key}`), icon))}</ul>
        {folders.length > 0 && (
          <ul className="mt-2 space-y-0.5 border-t border-border pt-2">{folders.map((folder) => row(folder.id, folder.name, folder.id === open ? FolderOpen : Folder, folder))}</ul>
        )}
        {canManage && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => setNaming("new")}
            className="mt-2 flex min-h-9 w-full items-center gap-2.5 rounded-[11px] px-2.5 text-start text-sm font-medium text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.04] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <FolderPlus size={16} className="shrink-0" aria-hidden="true" />
            {t("folder.new")}
          </button>
        )}
      </div>
      {naming === "new" && (
        <FolderNameDialog title={t("folder.new")} confirmLabel={t("folder.create")} onSave={async (name) => setFolder((await library.createFolder(name)).id)} onClose={() => setNaming(null)} />
      )}
      {naming !== null && naming !== "new" && (
        <FolderNameDialog title={t("folder.rename")} name={naming.name} confirmLabel={common("save")} onSave={(name) => library.renameFolder(naming.id, name)} onClose={() => setNaming(null)} />
      )}
    </nav>
  );
}
