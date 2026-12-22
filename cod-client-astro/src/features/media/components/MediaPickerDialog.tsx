import { useMemo, useState } from "react";
import { Images } from "lucide-react";
import { Button, Dialog } from "@/components/ui";
import { canScope, useIdentity } from "@/features/auth/components/RequireAuth";
import type { MediaImage } from "@/features/uploads/api";
import { useT } from "@/i18n/react";
import { SCOPES } from "../../../../../cod-shared/rbac/scopes";
import { useMediaLibrary } from "../useMediaLibrary";
import { MediaBrowser } from "./MediaBrowser";

/** Images chosen from the store's Media Library: one, or several in the order they were chosen. `taken` are the ones the caller already has. */
export function MediaPickerDialog({ multiple = false, taken = [], onPick, onClose }: {
  multiple?: boolean;
  taken?: readonly string[];
  onPick: (images: MediaImage[]) => void;
  onClose: () => void;
}) {
  const t = useT("media");
  const common = useT("common");
  const identity = useIdentity();
  const library = useMediaLibrary();
  const [chosen, setChosen] = useState<MediaImage[]>([]);
  const selected = useMemo(() => new Set(chosen.map((image) => image.key)), [chosen]);
  const added = useMemo(() => new Set(taken), [taken]);

  const choose = (image: MediaImage) => setChosen((current) => (multiple ? [...current, image] : [image]));

  function toggle(key: string) {
    if (selected.has(key)) return setChosen((current) => current.filter((image) => image.key !== key));
    const image = library.images.find((item) => item.key === key);
    if (image) choose(image);
  }

  return (
    <Dialog
      onClose={onClose}
      title={t(multiple ? "picker.title_several" : "picker.title")}
      icon={<Images size={18} aria-hidden="true" />}
      className="max-w-4xl"
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            {common("cancel")}
          </Button>
          <Button
            type="button"
            disabled={chosen.length === 0}
            onClick={() => {
              onPick(chosen.map(({ key, url, width, height }) => ({ key, url, width, height })));
              onClose();
            }}
          >
            {multiple && chosen.length > 0 ? t("picker.add", { count: chosen.length }) : t(multiple ? "picker.add_none" : "picker.use")}
          </Button>
        </>
      }
    >
      <MediaBrowser
        library={library}
        selected={selected}
        markOf={(key) => (added.has(key) ? { label: t("picker.taken"), locked: true } : undefined)}
        onToggle={toggle}
        onUploaded={choose}
        canUpload={canScope(identity, SCOPES.PRODUCTS_MANAGE)}
        scroll
      />
    </Dialog>
  );
}
