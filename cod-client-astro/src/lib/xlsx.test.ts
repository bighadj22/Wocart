import { crc32, inflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { columnName, sheetOf, workbook, XLSX_TYPE, type Cell, type Column, type Sheet } from "./xlsx";

/** The files inside a zip, read through its directory as any program does, each checked against what the zip says of it. */
async function unzip(file: Blob): Promise<Record<string, string>> {
  const bytes = Buffer.from(await file.arrayBuffer());
  const end = bytes.length - 22;
  expect(bytes.readUInt32LE(end)).toBe(0x06054b50);
  const [count, size, start] = [bytes.readUInt16LE(end + 10), bytes.readUInt32LE(end + 12), bytes.readUInt32LE(end + 16)];
  expect(start + size).toBe(end);
  const files: Record<string, string> = {};
  let at = start;
  for (let n = 0; n < count; n += 1) {
    expect(bytes.readUInt32LE(at)).toBe(0x02014b50);
    const [method, crc, packed, whole, named, local] = [bytes.readUInt16LE(at + 10), bytes.readUInt32LE(at + 16), bytes.readUInt32LE(at + 20), bytes.readUInt32LE(at + 24), bytes.readUInt16LE(at + 28), bytes.readUInt32LE(at + 42)];
    const name = bytes.toString("utf8", at + 46, at + 46 + named);
    expect(bytes.readUInt32LE(local)).toBe(0x04034b50);
    expect(bytes.subarray(local + 6, local + 28)).toEqual(bytes.subarray(at + 8, at + 30));
    expect(bytes.toString("utf8", local + 30, local + 30 + named)).toBe(name);
    const content = inflateRawSync(bytes.subarray(local + 30 + named, local + 30 + named + packed));
    expect([method, content.length, crc32(content)]).toEqual([8, whole, crc]);
    files[name] = content.toString("utf8");
    at += 46 + named;
  }
  expect(at).toBe(end);
  return files;
}
const sheet = async (cells: Cell[][], options?: Parameters<typeof workbook>[1]) => (await unzip(await workbook([{ name: "S", cells }], options)))["xl/worksheets/sheet1.xml"]!;
/** The one cell under a title. */
const cell = async (value: Cell) => /<row r="2">(.*?)<\/row>/s.exec(await sheet([["T"], [value]]))![1];

describe("a cell", () => {
  it.each<[string, Cell, string]>([
    ["a phone keeps its first 0", "0555123456", '<c r="A2" t="inlineStr"><is><t xml:space="preserve">0555123456</t></is></c>'],
    ["a formula someone typed stays words", "=1+1", '<c r="A2" t="inlineStr"><is><t xml:space="preserve">=1+1</t></is></c>'],
    ["marks of the format are written as words", `<b>"A" & B</b>`, '<c r="A2" t="inlineStr"><is><t xml:space="preserve">&lt;b&gt;&quot;A&quot; &amp; B&lt;/b&gt;</t></is></c>'],
    ["what no such file can hold is left out", "a\u0000b\u001Bc\uD800d\uFFFFe\nf 🎁", '<c r="A2" t="inlineStr"><is><t xml:space="preserve">abcde\nf 🎁</t></is></c>'],
    ["an amount is a number", 4500, '<c r="A2" s="2"><v>4500</v></c>'],
    ["nothing left is a number too", 0, '<c r="A2" s="2"><v>0</v></c>'],
    ["centimes show", 12.5, '<c r="A2" s="3"><v>12.5</v></c>'],
    ["no number, no cell", Number.NaN, ""],
    ["nothing", null, ""],
    ["no words", "", ""],
    ["a date, at the store's time: 1 January 2027, 00:30", new Date("2026-12-31T23:30:00.000Z"), '<c r="A2" s="4"><v>46388.02083333333</v></c>'],
    ["no date, no cell", new Date("soon"), ""],
  ])("%s", async (_, value, written) => expect(await cell(value)).toBe(written));

  it("holds what Excel holds, never half a character", async () => {
    const text = /preserve">(.*?)<\/t>/s.exec((await cell(`${"a".repeat(32_766)}🎁🎁`))!)![1]!;
    expect(text).toBe("a".repeat(32_766));
  });
});

describe("a sheet", () => {
  const columns: Array<Column<{ name: string; spent: number }>> = [
    { title: "Name", value: (row) => row.name },
    { title: "Spent", value: (row) => row.spent },
  ];

  it("is its titles, then a row each, the titles kept in view and filtering", async () => {
    const { cells, name } = sheetOf("Customers", columns, [{ name: "Lina", spent: 900 }, { name: "Karim", spent: 0 }]);
    expect([name, cells]).toEqual(["Customers", [["Name", "Spent"], ["Lina", 900], ["Karim", 0]]]);
    const xml = await sheet(cells);
    expect(xml.match(/<row r="1">(.*?)<\/row>/)![1]).toBe('<c r="A1" t="inlineStr" s="1"><is><t xml:space="preserve">Name</t></is></c><c r="B1" t="inlineStr" s="1"><is><t xml:space="preserve">Spent</t></is></c>');
    expect(xml.match(/<row /g)).toHaveLength(3);
    expect(xml).toContain('<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>');
    expect(xml).toContain('<autoFilter ref="A1:B3"/>');
  });

  it("gives each column the room its longest cell takes, within reason", async () => {
    const xml = await sheet([["A", "B", "C", "D", "E"], ["x", "y".repeat(20), "z".repeat(300), new Date(0), 1_234_567_890]]);
    expect([...xml.matchAll(/<col min="(\d)" max="\1" width="(\d+)"/g)].map(([, , width]) => Number(width))).toEqual([9, 22, 48, 16, 13]);
  });

  it("starts from the right for an Arabic reader only", async () => {
    expect(await sheet([["ا"]], { rightToLeft: true })).toContain('<sheetView workbookViewId="0" rightToLeft="1" tabSelected="1">');
    expect(await sheet([["A"]])).not.toContain("rightToLeft");
  });

  it("names its columns past Z", () => {
    expect([0, 25, 26, 51, 52, 701, 702].map(columnName)).toEqual(["A", "Z", "AA", "AZ", "BA", "ZZ", "AAA"]);
  });
});

it("a file holds every sheet, by name, the first one open", async () => {
  const sheets: Sheet[] = [{ name: "Orders & more", cells: [["A"]] }, { name: "المنتجات", cells: [["B"]] }];
  const file = await workbook(sheets);
  expect(file.type).toBe(XLSX_TYPE);
  const parts = await unzip(file);
  expect(Object.keys(parts)).toEqual(["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml"]);
  for (const part of Object.values(parts)) expect(part.startsWith('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<')).toBe(true);
  expect(parts["xl/workbook.xml"]).toContain('<sheet name="Orders &amp; more" sheetId="1" r:id="rId1"/><sheet name="المنتجات" sheetId="2" r:id="rId2"/>');
  expect(parts["xl/_rels/workbook.xml.rels"]).toContain('Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"');
  expect(parts["xl/_rels/workbook.xml.rels"]).toContain('Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles"');
  expect(parts["[Content_Types].xml"]).toContain('PartName="/xl/worksheets/sheet2.xml"');
  expect([parts["xl/worksheets/sheet1.xml"]!.includes("tabSelected"), parts["xl/worksheets/sheet2.xml"]!.includes("tabSelected")]).toEqual([true, false]);
});
