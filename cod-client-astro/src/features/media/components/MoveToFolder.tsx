import { useState } from "react";
import { Folder, FolderInput, FolderMinus, FolderPlus } from "lucide-react";
import { DropdownItem, DropdownMenu, DropdownSeparator } from "@/components/ui";
import { buttonVariants } from "@/components/ui/button";
import { useT } from "@/i18n/react";
import type { MediaFolderInfo } from "../api";
import { ownFolder, type MediaLibraryView } from "../useMediaLibrary";
import { FolderNameDialog } from "./FolderNameDialog";

/** Where the chosen images go: another folder of the merchant's, a new one, or none. */
export function MoveToFolder({ library, disabled, onMove }: { library: MediaLibraryView; disabled: boolean; onMove: (folder: MediaFolderInfo | null) => Promise<void> }) {
  const t = useT("media");
  const [naming, setNaming] = useState(false);
  const open = ownFolder(library.folder);
  const others = library.folders.filter((folder) => folder.id !== open);

  return (
    <>
      <DropdownMenu
        triggerLabel={t("move.to")}
        triggerClassName={`${buttonVariants({ variant: "secondary" })} ${disabled ? "pointer-events-none opacity-50" : ""}`}
        menuClassName="max-w-72"
        trigger={
          <>
            <FolderInput size={16} aria-hidden="true" />
            {t("move.to")}
          </>
        }
      >
        {others.map((folder) => (
          <DropdownItem key={folder.id} onClick={() => void onMove(folder)}>
            <Folder aria-hidden="true" />
            <span dir="auto" className="truncate">{folder.name}</span>
          </DropdownItem>
        ))}
        {others.length > 0 && <DropdownSeparator />}
        {open !== null && (
          <DropdownItem onClick={() => void onMove(null)}>
            <FolderMinus aria-hidden="true" />
            {t("move.out")}
          </DropdownItem>
        )}
        <DropdownItem onClick={() => setNaming(true)}>
          <FolderPlus aria-hidden="true" />
          {t("folder.new")}
        </DropdownItem>
      </DropdownMenu>
      {naming && <FolderNameDialog title={t("folder.new")} confirmLabel={t("move.create")} onSave={async (name) => onMove(await library.createFolder(name))} onClose={() => setNaming(false)} />}
    </>
  );
}
