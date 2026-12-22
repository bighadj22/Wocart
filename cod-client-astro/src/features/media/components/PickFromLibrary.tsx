import { useState } from "react";
import { Images } from "lucide-react";
import { Button } from "@/components/ui";
import { canScope, useIdentity } from "@/features/auth/components/RequireAuth";
import type { MediaImage } from "@/features/uploads/api";
import { useT } from "@/i18n/react";
import { SCOPES } from "../../../../../cod-shared/rbac/scopes";
import { MediaPickerDialog } from "./MediaPickerDialog";

/** The button beside an upload that opens the store's Media Library, for whoever may see it. */
export function PickFromLibrary({ multiple, taken, disabled, onPick }: {
  multiple?: boolean;
  taken?: readonly string[];
  disabled?: boolean;
  onPick: (images: MediaImage[]) => void;
}) {
  const t = useT("media");
  const identity = useIdentity();
  const [open, setOpen] = useState(false);
  if (!canScope(identity, SCOPES.PRODUCTS_READ)) return null;
  return (
    <>
      <Button type="button" variant="secondary" size="sm" disabled={disabled} onClick={() => setOpen(true)}>
        <Images size={14} aria-hidden="true" />
        {t("picker.open")}
      </Button>
      {open && <MediaPickerDialog multiple={multiple} taken={taken} onPick={onPick} onClose={() => setOpen(false)} />}
    </>
  );
}
