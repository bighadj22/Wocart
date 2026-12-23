import { useRef, useState } from "react";
import { Camera, Images, Loader2, Trash2, Upload } from "lucide-react";
import { Button, DropdownItem, DropdownMenu, DropdownSeparator, Initial, buttonVariants } from "@/components/ui";
import { useIdentity } from "@/features/auth/components/RequireAuth";
import { MediaPickerDialog } from "@/features/media/components/MediaPickerDialog";
import { choosePhoto, removePhoto, sendPhoto } from "@/features/team/photos";
import { ACCEPTED_IMAGE_TYPES, MAX_UPLOAD_MB, uploadFailure, validateUploadFile } from "@/features/uploads/api";
import { useT } from "@/i18n/react";
import { notify } from "@/lib/notify";

/**
 * A member's photo and the way to change it: their own from the profile, or
 * anyone's by an admin, who may also choose an image of the Media Library.
 */
export function MemberPhoto({ userId, name, image, onChange }: { userId: string; name: string; image: string | null | undefined; onChange: (image: string | null) => void }) {
  const t = useT("team");
  const common = useT("common");
  const media = useT("media");
  const identity = useIdentity();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const isAdmin = identity?.role === "admin";
  const mine = identity?.user.id === userId;
  const owner = mine ? ({ me: true } as const) : { userId };
  const choices = isAdmin || Boolean(image);
  const label = busy ? common("image.uploading") : t(image ? "photo.change" : "photo.add");
  const browse = () => input.current?.click();
  const trigger = (
    <>
      <Camera size={14} aria-hidden="true" />
      {label}
    </>
  );

  async function apply(work: () => Promise<string | null>) {
    if (busy) return;
    setBusy(true);
    try {
      const now = await work();
      onChange(now);
      notify.success(t(now ? "photo.saved" : "photo.removed"));
    } catch (cause) {
      const failure = uploadFailure(cause);
      notify.error(failure === "upload_failed" ? t("photo.failed") : common(`feedback.${failure}`));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-4" aria-busy={busy}>
      <span className="relative shrink-0">
        <Initial name={name} photo={image} className="size-16 text-xl" />
        {busy && (
          <span className="absolute inset-0 grid place-items-center rounded-full bg-background/70">
            <Loader2 size={20} className="animate-spin text-foreground" aria-hidden="true" />
          </span>
        )}
      </span>
      <div className="min-w-0 space-y-1.5">
        {choices ? (
          <DropdownMenu align="start" triggerLabel={label} triggerClassName={buttonVariants({ variant: "secondary", size: "sm" })} trigger={trigger}>
            <DropdownItem disabled={busy} onClick={browse}>
              <Upload aria-hidden="true" />
              {t("photo.upload")}
            </DropdownItem>
            {isAdmin && (
              <DropdownItem disabled={busy} onClick={() => setPicking(true)}>
                <Images aria-hidden="true" />
                {media("picker.open")}
              </DropdownItem>
            )}
            {image && (
              <>
                <DropdownSeparator />
                <DropdownItem danger disabled={busy} onClick={() => void apply(() => removePhoto(owner, mine))}>
                  <Trash2 aria-hidden="true" />
                  {t("photo.remove")}
                </DropdownItem>
              </>
            )}
          </DropdownMenu>
        ) : (
          <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={browse}>
            {trigger}
          </Button>
        )}
        <p className="text-xs text-muted-foreground">{common("image.formats", { mb: MAX_UPLOAD_MB })}</p>
      </div>
      {picking && <MediaPickerDialog onPick={([picked]) => picked && void apply(() => choosePhoto(userId, picked.key, mine))} onClose={() => setPicking(false)} />}
      <input
        ref={input}
        type="file"
        aria-label={t("photo.title")}
        accept={ACCEPTED_IMAGE_TYPES.join(",")}
        className="hidden"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (!file) return;
          void apply(async () => {
            validateUploadFile(file);
            return sendPhoto(owner, file, mine);
          });
        }}
      />
    </div>
  );
}
