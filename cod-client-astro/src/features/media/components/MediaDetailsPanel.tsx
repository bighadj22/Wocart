import { useState, type FormEvent, type ReactNode } from "react";
import { Check, Copy, ExternalLink, Trash2 } from "lucide-react";
import { Button, Dialog, Field, Input, Select } from "@/components/ui";
import { buttonVariants } from "@/components/ui/button";
import { ProductPicture } from "@/features/products/components/ProductPicture";
import { useLocale, useT } from "@/i18n/react";
import { notify } from "@/lib/notify";
import { isUploadFolder } from "../../../../../cod-shared/media/keys";
import { IMAGE_NAME_MAX, imageName } from "../../../../../cod-shared/media/names";
import type { LibraryImage, MediaFolderInfo } from "../api";
import { failureText, imageDate, imageSize } from "../model";
import { useImageUses } from "../useImageUses";
import { UsedIn } from "./UsedIn";

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium text-foreground">{children}</dd>
    </div>
  );
}

/** One image, whole: its name and folder, where the store shows it, its link, and its deletion. */
export function MediaDetailsPanel({ image, folders, refused, canManage, busy, onRename, onMove, onDelete, onClose }: {
  image: LibraryImage;
  folders: MediaFolderInfo[];
  /** The store refused to delete it: something still shows it. */
  refused: boolean;
  canManage: boolean;
  busy: boolean;
  onRename: (name: string) => Promise<void>;
  onMove: (folder: MediaFolderInfo | null) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const t = useT("media");
  const common = useT("common");
  const locale = useLocale();
  const [copied, setCopied] = useState(false);
  const size = imageSize(image);
  const found = useImageUses(image.key, refused);
  const used = found.status === "ready" && found.uses.length > 0;
  const [name, setName] = useState(image.name ?? "");
  const [naming, setNaming] = useState(false);
  const typed = imageName(name);
  const renamed = typed !== null && typed !== image.name;
  const uploadedInto = image.key.slice(0, image.key.indexOf("/"));

  async function rename(event: FormEvent) {
    event.preventDefault();
    if (!renamed || naming) return;
    setNaming(true);
    try {
      await onRename(name);
      setName(typed);
      notify.success(t("details.renamed"));
    } catch (cause) {
      notify.error(failureText(cause, t, common));
    } finally {
      setNaming(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(image.url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2_000);
    } catch {
      notify.error(common("feedback.copy_failed"));
    }
  }

  return (
    <Dialog
      placement="end"
      onClose={onClose}
      preventClose={busy}
      title={(!canManage && image.name) || t("details.title")}
      footer={
        canManage && (
          <>
            {used && <p className="me-auto min-w-0 flex-1 text-xs text-muted-foreground">{t("details.in_use")}</p>}
            <Button type="button" variant="dangerOutline" disabled={busy || used} onClick={onDelete}>
              <Trash2 size={16} aria-hidden="true" />
              {common("delete")}
            </Button>
          </>
        )
      }
    >
      <div className="grid max-h-[36dvh] min-h-40 place-items-center overflow-hidden rounded-xl bg-muted">
        <ProductPicture src={image.url} className="max-h-[36dvh] w-full object-contain" />
      </div>
      {canManage && (
        <div className="mt-4 space-y-3">
          <form onSubmit={(event) => void rename(event)}>
            <Field label={t("details.name")}>
              <span className="flex gap-2">
                <Input dir="auto" value={name} maxLength={IMAGE_NAME_MAX} disabled={naming} placeholder={t("details.name_example")} onChange={(event) => setName(event.currentTarget.value)} />
                {renamed && (
                  <Button type="submit" disabled={naming}>
                    {common("save")}
                  </Button>
                )}
              </span>
            </Field>
          </form>
          {folders.length > 0 && (
            <Field label={t("details.folder")} as="div">
              <Select aria-label={t("details.folder")} value={image.folderId ?? ""} disabled={busy} onChange={(event) => onMove(folders.find((folder) => folder.id === event.currentTarget.value) ?? null)}>
                <option value="">{isUploadFolder(uploadedInto) ? t(`folders.${uploadedInto}`) : t("folders.all")}</option>
                {folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
              </Select>
            </Field>
          )}
        </div>
      )}
      <UsedIn found={found} />
      <dl className="mt-3 divide-y divide-border">
        <Fact label={t("details.added")}>{imageDate(image, locale)}</Fact>
        {size && (
          <Fact label={t("details.size")}>
            <span dir="ltr" className="tabular-nums">{size}</span>
          </Fact>
        )}
      </dl>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={() => void copy()}>
          {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          {copied ? common("feedback.copied") : t("details.copy_link")}
        </Button>
        <a href={image.url} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "secondary", size: "sm" })}>
          <ExternalLink size={14} aria-hidden="true" />
          {t("details.open")}
        </a>
      </div>
    </Dialog>
  );
}
