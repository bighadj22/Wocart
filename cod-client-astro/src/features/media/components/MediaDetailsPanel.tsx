import { useState, type ReactNode } from "react";
import { Check, Copy, ExternalLink, Trash2 } from "lucide-react";
import { Alert, Button, Dialog } from "@/components/ui";
import { buttonVariants } from "@/components/ui/button";
import { ProductPicture } from "@/features/products/components/ProductPicture";
import { useLocale, useT } from "@/i18n/react";
import { notify } from "@/lib/notify";
import { imageDate, imageSize } from "../model";
import type { LibraryImage } from "../api";

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium text-foreground">{children}</dd>
    </div>
  );
}

/** One image, whole: what it is, its link, and its deletion. */
export function MediaDetailsPanel({ image, inUse, canDelete, busy, onDelete, onClose }: {
  image: LibraryImage;
  /** The store refused to delete it: something still shows it. */
  inUse: boolean;
  canDelete: boolean;
  busy: boolean;
  onDelete: () => void;
  onClose: () => void;
}) {
  const t = useT("media");
  const common = useT("common");
  const locale = useLocale();
  const [copied, setCopied] = useState(false);
  const size = imageSize(image);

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
      title={t("details.title")}
      footer={
        canDelete && (
          <Button type="button" variant="dangerOutline" disabled={busy} onClick={onDelete}>
            <Trash2 size={16} aria-hidden="true" />
            {common("delete")}
          </Button>
        )
      }
    >
      <div className="grid max-h-[50dvh] min-h-40 place-items-center overflow-hidden rounded-xl bg-muted">
        <ProductPicture src={image.url} className="max-h-[50dvh] w-full object-contain" />
      </div>
      {inUse && (
        <Alert tone="warning" className="mt-4">
          {t("details.in_use")}
        </Alert>
      )}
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
