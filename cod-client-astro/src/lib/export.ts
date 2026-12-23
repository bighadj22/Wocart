/** Files made from a list: every row the server has for it, read page by page, saved on the merchant's device. */

export interface ExportPage<Row> {
  rows: Row[];
  /** Where the next page starts; null after the last one. */
  next: string | null;
  /** Rows on every page together: told with the first page only. */
  total: number | null;
}

export const exportPage = <Row>(page: { data: Row[]; nextCursor: string | null; total: number | null }): ExportPage<Row> => ({ rows: page.data, next: page.nextCursor, total: page.total });

/** Every row, telling how far it is after each page; null when it was stopped before the end. */
export async function readEvery<Row>(read: (from: string | null) => Promise<ExportPage<Row>>, onPage: (done: number, total: number) => void, stop: AbortSignal): Promise<Row[] | null> {
  const rows: Row[] = [];
  let total = 0;
  for (let from: string | null = null; ; ) {
    const page: ExportPage<Row> = await read(from);
    if (stop.aborted) return null;
    rows.push(...page.rows);
    total = page.total ?? total;
    onPage(rows.length, Math.max(total, rows.length));
    if (page.next === null) return rows;
    from = page.next;
  }
}

/** How long a saved file's address lives: some browsers read it after the click returns. */
const SAVING_MS = 60_000;

export function saveFile(file: Blob, name: string): void {
  const address = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = address;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(address), SAVING_MS);
}
