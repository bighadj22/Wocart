import { useRef, useState, type FormEvent } from "react";
import { FolderPlus, Loader2 } from "lucide-react";
import { Button, Dialog, Field, Input } from "@/components/ui";
import { useT } from "@/i18n/react";
import { FOLDER_NAME_MAX, folderName } from "../../../../../cod-shared/media/names";
import { failureText } from "../model";

/** A folder's name, asked for. It stays open with the reason when the store refuses it. */
export function FolderNameDialog({ title, name = "", confirmLabel, onSave, onClose }: {
  title: string;
  name?: string;
  confirmLabel: string;
  onSave: (name: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const t = useT("media");
  const common = useT("common");
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(name);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();

  async function save(event: FormEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (saving || folderName(value) === null) return;
    setSaving(true);
    setError(undefined);
    try {
      await onSave(value);
      onClose();
    } catch (cause) {
      setError(failureText(cause, t, common));
      setSaving(false);
    }
  }

  return (
    <Dialog onClose={onClose} preventClose={saving} title={title} icon={<FolderPlus size={18} aria-hidden="true" />} initialFocusRef={inputRef} className="max-w-md">
      <form onSubmit={(event) => void save(event)} className="space-y-5">
        <Field label={t("folder.name")} error={error}>
          <Input ref={inputRef} dir="auto" value={value} maxLength={FOLDER_NAME_MAX} disabled={saving} placeholder={t("folder.name_example")} onChange={(event) => setValue(event.currentTarget.value)} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" disabled={saving} onClick={onClose}>
            {common("cancel")}
          </Button>
          <Button type="submit" disabled={saving || folderName(value) === null}>
            {saving && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
            {confirmLabel}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
