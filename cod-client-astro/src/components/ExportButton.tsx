import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { Alert, Button, Dialog } from "@/components/ui";
import { useLocale, useT } from "@/i18n/react";
import { readEvery, saveFile, type ExportPage } from "@/lib/export";
import { notify } from "@/lib/notify";
import { storeDay } from "@/lib/store-time";
import { workbook, type Sheet } from "@/lib/xlsx";

export interface ExportSource<Row> {
  /** What the file is of: its name, and its window's title. */
  of: "orders" | "customers" | "stock";
  read: (from: string | null) => Promise<ExportPage<Row>>;
  sheets: (rows: Row[]) => Sheet[];
}

/** Puts a list in an Excel file, all its pages, as it is searched and filtered now. */
export function ExportButton<Row>({ source, narrowed, disabled = false }: { source: ExportSource<Row>; narrowed: boolean; disabled?: boolean }) {
  const t = useT("export");
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="secondary" className="shrink-0" disabled={disabled} onClick={() => setOpen(true)} aria-label={t(source.of)}>
        <Download size={14} aria-hidden="true" />
        <span className="max-sm:hidden">{t("button")}</span>
      </Button>
      {open && <ExportDialog source={source} narrowed={narrowed} onClose={() => setOpen(false)} />}
    </>
  );
}

function ExportDialog<Row>({ source, narrowed, onClose }: { source: ExportSource<Row>; narrowed: boolean; onClose: () => void }) {
  const t = useT("export");
  const common = useT("common");
  const locale = useLocale();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  async function download() {
    const run = new AbortController();
    running.current = run;
    setFailed(false);
    setProgress({ done: 0, total: 0 });
    try {
      const rows = await readEvery(source.read, (done, total) => setProgress({ done, total }), run.signal);
      if (rows === null) return;
      if (rows.length === 0) notify.error(t("empty"));
      else {
        const file = await workbook(source.sheets(rows), { rightToLeft: locale === "ar" });
        if (run.signal.aborted) return;
        saveFile(file, `${source.of}-${storeDay()}.xlsx`);
        notify.success(t("ready", { count: rows.length }));
      }
      onClose();
    } catch {
      setProgress(null);
      setFailed(true);
    }
  }

  const share = progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <Dialog
      title={t(source.of)}
      description={`${t(narrowed ? "narrowed" : "everything")}${source.of === "orders" ? ` ${t("with_products")}` : ""}`}
      className="max-w-md"
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            {common("cancel")}
          </Button>
          <Button type="button" onClick={() => void download()} disabled={progress !== null}>
            <Download size={14} aria-hidden="true" />
            {t("download")}
          </Button>
        </>
      }
    >
      {failed && (
        <Alert role="alert" tone="critical">
          {t("failed")}
        </Alert>
      )}
      {progress && (
        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="font-medium text-foreground">{t("preparing")}</span>
            {progress.total > 0 && <span className="text-xs tabular-nums text-muted-foreground">{t("progress", progress)}</span>}
          </div>
          <div role="progressbar" aria-label={t("preparing")} aria-valuenow={share} className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${share}%` }} />
          </div>
        </div>
      )}
    </Dialog>
  );
}
