import { useRef, useState, type DragEvent, type ReactNode } from "react";
import { Images, Loader2, UploadCloud } from "lucide-react";
import { Alert, Button, EmptyState, Tabs } from "@/components/ui";
import { ACCEPTED_IMAGE_TYPES, MAX_UPLOAD_MB, type MediaImage } from "@/features/uploads/api";
import { useImageUploads } from "@/features/uploads/useImageUploads";
import { useT } from "@/i18n/react";
import { notify } from "@/lib/notify";
import { libraryFailure } from "../model";
import type { LibraryFolder, MediaLibraryView } from "../useMediaLibrary";
import type { LibraryImage } from "../api";
import { MediaGrid, MediaGridSkeleton, type TileMark } from "./MediaGrid";

const FOLDERS: readonly LibraryFolder[] = ["all", "products", "landing"];

/** The store's images: their folders, an upload into the open one, and the tiles, a page at a time. */
export function MediaBrowser({ library, selected, markOf, onToggle, onOpen, onUploaded, canUpload, disabled = false, scroll = false, toolbar }: {
  library: MediaLibraryView;
  selected: ReadonlySet<string>;
  markOf?: (key: string) => TileMark | undefined;
  onToggle?: (key: string) => void;
  onOpen?: (image: LibraryImage) => void;
  onUploaded?: (image: MediaImage) => void;
  canUpload: boolean;
  disabled?: boolean;
  /** Inside a dialog: the tiles scroll, and what is around them stays. */
  scroll?: boolean;
  /** Takes the place of the folders and the upload button, while images are chosen. */
  toolbar?: ReactNode;
}) {
  const t = useT("media");
  const common = useT("common");
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const { uploadAll, uploading } = useImageUploads(library.folder === "landing" ? "landing" : "products", (image) => {
    library.add(image);
    onUploaded?.(image);
  });
  const empty = library.status === "ready" && library.images.length === 0 && library.next === null;
  const locked = disabled || uploading || !canUpload || library.status === "loading";

  const drop = {
    onDragOver: (event: DragEvent) => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      if (!locked) setDragging(true);
    },
    onDragLeave: (event: DragEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
    },
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      setDragging(false);
      if (!locked) void uploadAll(event.dataTransfer.files);
    },
  };

  const uploadButton = (variant: "primary" | "secondary") => (
    <Button type="button" variant={variant} disabled={locked} onClick={() => inputRef.current?.click()}>
      {uploading ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <UploadCloud size={16} aria-hidden="true" />}
      {uploading ? common("image.uploading") : t("upload")}
    </Button>
  );

  async function more() {
    try {
      await library.loadMore();
    } catch (cause) {
      notify.error(common(libraryFailure(cause)));
    }
  }

  function content() {
    if (library.status === "loading") return <MediaGridSkeleton />;
    if (library.status === "error") {
      return (
        <Alert role="alert" tone="critical">
          <div className="flex-1">
            <p className="font-semibold">{t("load_failed")}</p>
            <button type="button" onClick={() => void library.reload()} className="mt-2 text-xs font-semibold underline underline-offset-4">
              {common("retry")}
            </button>
          </div>
        </Alert>
      );
    }
    if (empty) {
      return <EmptyState icon={<Images size={22} />} title={t("empty_title")} description={t("empty_description", { mb: MAX_UPLOAD_MB })} action={canUpload ? uploadButton("primary") : undefined} />;
    }
    return (
      <>
        <MediaGrid images={library.images} selected={selected} markOf={markOf} onToggle={onToggle} onOpen={onOpen} />
        {library.next !== null && (
          <div className="mt-5 flex justify-center">
            <Button type="button" variant="secondary" disabled={library.loadingMore} onClick={() => void more()}>
              {library.loadingMore && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
              {t("load_more")}
            </Button>
          </div>
        )}
      </>
    );
  }

  return (
    <div {...drop} className="relative">
      <div className="mb-4 flex min-h-10 flex-wrap items-center justify-between gap-2">
        {toolbar || (
          <>
            <Tabs label={t("folders_label")} value={library.folder} onChange={library.setFolder} items={FOLDERS.map((key) => ({ key, label: t(`folders.${key}`) }))} />
            {canUpload && !empty && uploadButton("secondary")}
          </>
        )}
      </div>
      <div className={scroll ? "-mx-2 max-h-[min(56dvh,560px)] min-h-52 overflow-y-auto overscroll-contain scroll-py-2 px-2 py-2" : ""}>{content()}</div>
      {dragging && (
        <div className="pointer-events-none absolute -inset-2 z-10 grid place-items-center rounded-2xl border-2 border-dashed border-primary bg-card/90">
          <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <UploadCloud size={20} aria-hidden="true" />
            {common("image.drop_images")}
          </p>
        </div>
      )}
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ACCEPTED_IMAGE_TYPES.join(",")}
        className="hidden"
        disabled={locked}
        onChange={(event) => {
          const files = [...(event.currentTarget.files ?? [])];
          event.currentTarget.value = "";
          if (files.length) void uploadAll(files);
        }}
      />
    </div>
  );
}
