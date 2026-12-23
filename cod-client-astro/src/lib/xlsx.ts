/**
 * An Excel file made in the browser: what a merchant's Excel, Google Sheets
 * or Numbers opens as it is. A phone keeps its first 0 (it is text), an
 * amount can be summed (it is a number) and a date can be sorted (it is a
 * date, in the store's time). The first row stays in view and filters.
 */
import { STORE_UTC_OFFSET_HOURS } from "../../../cod-shared/time/store-day";

export type Cell = string | number | Date | null;

export interface Column<Row> {
  title: string;
  value: (row: Row) => Cell;
}

export interface Sheet {
  /** At most 31 characters, none of `[ ] : * ? / \`. */
  name: string;
  /** The titles, then the rows. */
  cells: Cell[][];
}

export const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export const sheetOf = <Row>(name: string, columns: ReadonlyArray<Column<Row>>, rows: readonly Row[]): Sheet => ({
  name,
  cells: [columns.map((column) => column.title), ...rows.map((row) => columns.map((column) => column.value(row)))],
});

/** The most text one cell holds in Excel. */
const CELL_LIMIT = 32_767;
const DAY_MS = 86_400_000;
/** The days between Excel's day 0 and 1970. */
const EPOCH_DAYS = 25_569;
/** What a character XML 1.0 has no place for looks like: a file with one does not open. */
const UNWRITABLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|\p{Surrogate}/gu;
const ESCAPED: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };

const xml = (text: string) => text.replace(UNWRITABLE, "").replace(/[&<>"]/g, (mark) => ESCAPED[mark]!);

/** The styles below, by their place in `cellXfs`. */
const STYLE = { title: 1, whole: 2, decimals: 3, date: 4 } as const;
const STYLES = `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd\\ hh:mm"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEFEFEF"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

/** A column's letters: A, B … Z, AA. */
export function columnName(index: number): string {
  const letter = String.fromCharCode(65 + (index % 26));
  return index < 26 ? letter : columnName(Math.floor(index / 26) - 1) + letter;
}

function cellXml(value: Cell, at: string, title: boolean): string {
  if (value instanceof Date) {
    const day = (value.getTime() + STORE_UTC_OFFSET_HOURS * 3_600_000) / DAY_MS + EPOCH_DAYS;
    return Number.isFinite(day) ? `<c r="${at}" s="${STYLE.date}"><v>${day}</v></c>` : "";
  }
  if (typeof value === "number") return Number.isFinite(value) ? `<c r="${at}" s="${Number.isInteger(value) ? STYLE.whole : STYLE.decimals}"><v>${value}</v></c>` : "";
  if (!value) return "";
  return `<c r="${at}" t="inlineStr"${title ? ` s="${STYLE.title}"` : ""}><is><t xml:space="preserve">${xml(value.slice(0, CELL_LIMIT))}</t></is></c>`;
}

const [NARROWEST, WIDEST] = [9, 48];
/** What a cell takes in width, in characters. */
const widthOf = (value: Cell) => (value instanceof Date ? 16 : typeof value === "number" ? String(Math.round(value)).length + 3 : (value?.length ?? 0) + 2);

function sheetXml({ cells }: Sheet, rightToLeft: boolean, first: boolean): string {
  const across = cells[0]!.length;
  const widths = Array.from({ length: across }, (_, column) => cells.reduce((widest, row) => Math.max(widest, widthOf(row[column]!)), NARROWEST));
  const rows = cells.map((row, r) => `<row r="${r + 1}">${row.map((value, c) => cellXml(value, `${columnName(c)}${r + 1}`, r === 0)).join("")}</row>`);
  return [
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"${rightToLeft ? ' rightToLeft="1"' : ""}${first ? ' tabSelected="1"' : ""}><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`,
    `<cols>${widths.map((width, c) => `<col min="${c + 1}" max="${c + 1}" width="${Math.min(width, WIDEST)}" customWidth="1"/>`).join("")}</cols>`,
    `<sheetData>${rows.join("")}</sheetData><autoFilter ref="A1:${columnName(across - 1)}${cells.length}"/></worksheet>`,
  ].join("");
}

/** The whole file; `rightToLeft` starts each sheet from the right, as an Arabic reader does. */
export async function workbook(sheets: readonly Sheet[], { rightToLeft = false } = {}): Promise<Blob> {
  const RELATIONS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const TYPES = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  const numbered = sheets.map((sheet, index) => ({ sheet, n: index + 1 }));
  return zip({
    "[Content_Types].xml": `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TYPES}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${TYPES}.styles+xml"/>${numbered.map(({ n }) => `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="${TYPES}.worksheet+xml"/>`).join("")}</Types>`,
    "_rels/.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${RELATIONS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${RELATIONS}"><bookViews><workbookView/></bookViews><sheets>${numbered.map(({ sheet, n }) => `<sheet name="${xml(sheet.name)}" sheetId="${n}" r:id="rId${n}"/>`).join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${numbered.map(({ n }) => `<Relationship Id="rId${n}" Type="${RELATIONS}/worksheet" Target="worksheets/sheet${n}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="${RELATIONS}/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": STYLES,
    ...Object.fromEntries(numbered.map(({ sheet, n }) => [`xl/worksheets/sheet${n}.xml`, sheetXml(sheet, rightToLeft, n === 1)])),
  });
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let value = n;
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value;
});

function crc32(bytes: Uint8Array): number {
  let value = 0xffffffff;
  for (const byte of bytes) value = CRC_TABLE[(value ^ byte) & 0xff]! ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}

const deflate = async (bytes: Uint8Array<ArrayBuffer>) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());

/** Numbers one after the other, least byte first: [value, bytes]. */
function record(...fields: Array<[value: number, bytes: 2 | 4]>): Uint8Array<ArrayBuffer> {
  const view = new DataView(new ArrayBuffer(fields.reduce((length, [, bytes]) => length + bytes, 0)));
  let at = 0;
  for (const [value, bytes] of fields) {
    if (bytes === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
    at += bytes;
  }
  return new Uint8Array(view.buffer);
}

const [ZIP_VERSION, DEFLATED, YEAR_1980] = [20, 8, 0x21];

async function zip(files: Record<string, string>): Promise<Blob> {
  const encoder = new TextEncoder();
  const [entries, directory]: [Uint8Array<ArrayBuffer>[], Uint8Array<ArrayBuffer>[]] = [[], []];
  const length = (parts: Uint8Array[]) => parts.reduce((sum, part) => sum + part.length, 0);
  let offset = 0;
  for (const [path, content] of Object.entries(files)) {
    const [name, bytes] = [encoder.encode(path), encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${content}`)];
    const packed = await deflate(bytes);
    const about: Parameters<typeof record> = [[ZIP_VERSION, 2], [0, 2], [DEFLATED, 2], [0, 2], [YEAR_1980, 2], [crc32(bytes), 4], [packed.length, 4], [bytes.length, 4], [name.length, 2], [0, 2]];
    const entry = [record([0x04034b50, 4], ...about), name, packed];
    entries.push(...entry);
    directory.push(record([0x02014b50, 4], [ZIP_VERSION, 2], ...about, [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]), name);
    offset += length(entry);
  }
  const count = directory.length / 2;
  const end = record([0x06054b50, 4], [0, 2], [0, 2], [count, 2], [count, 2], [length(directory), 4], [offset, 4], [0, 2]);
  return new Blob([...entries, ...directory, end], { type: XLSX_TYPE });
}
