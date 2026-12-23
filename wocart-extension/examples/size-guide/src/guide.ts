/** What a size table is, wherever it comes from: the member's screen, or the storage. */
import { EVERY_PRODUCT, type Guide, type Words } from "./passport";

export const GUIDE_LIMITS = { columns: 8, rows: 40, cell: 40, title: 80, tip: 300, tag: 64 } as const;

/** Tags are matched as shoppers and merchants read them: "Robe" and "robe " are one. */
export const tagKey = (tag: string): string => tag.trim().toLowerCase();

export type GuideProblem = "tag" | "title" | "tip" | "columns" | "rows" | "cells";

const LANGUAGES = ["ar", "fr", "en"] as const;
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

function wordsOf(value: unknown, max: number): Words | null {
  if (!isRecord(value)) return null;
  const words: Words = {};
  for (const language of LANGUAGES) {
    const text = value[language] ?? "";
    if (typeof text !== "string" || text.trim().length > max) return null;
    if (text.trim()) words[language] = text.trim();
  }
  return words;
}

const cells = (row: unknown): string[] | null => (Array.isArray(row) && row.every((cell) => typeof cell === "string" && cell.trim().length <= GUIDE_LIMITS.cell) ? row.map((cell: string) => cell.trim()) : null);

/** The guide a member sent, or the first thing wrong with it. */
export function readGuide(tag: unknown, body: unknown): { tag: string; guide: Guide } | GuideProblem {
  const key = typeof tag === "string" ? tagKey(tag) : "";
  if (key === "" || key.length > GUIDE_LIMITS.tag || /[\u0000-\u001f\u007f]/.test(key)) return "tag";
  const given = isRecord(body) ? body : {};
  const title = wordsOf(given["title"], GUIDE_LIMITS.title);
  if (!title || Object.keys(title).length === 0) return "title";
  const tip = wordsOf(given["tip"] ?? {}, GUIDE_LIMITS.tip);
  if (!tip) return "tip";
  const head = cells(given["head"]);
  if (!head || head.length < 2 || head.length > GUIDE_LIMITS.columns) return "columns";
  const rows = Array.isArray(given["rows"]) ? given["rows"].map(cells) : [];
  if (rows.length < 1 || rows.length > GUIDE_LIMITS.rows) return "rows";
  if (rows.some((row) => row === null || row.length !== head.length)) return "cells";
  return { tag: key, guide: { title, tip, head, rows: rows as string[][] } };
}

/** The words in this language, or in the first one the merchant wrote. */
export const say = (words: Words, language: string): string => words[language as "ar"] ?? LANGUAGES.map((other) => words[other]).find(Boolean) ?? "";

/** The guides that could be this product's, the closest first: its tags in the merchant's order, then the one for every product. */
export const guidesFor = (tags: readonly string[]): string[] => [...new Set([...tags.map(tagKey).filter((tag) => tag !== "" && tag !== EVERY_PRODUCT && tag.length <= GUIDE_LIMITS.tag).slice(0, 50), EVERY_PRODUCT])];

/** A table as a merchant pastes it from a spreadsheet, or types it: a line for each row, a tab, "|" or ";" between cells. */
export function tableFromText(text: string): { head: string[]; rows: string[][] } {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "");
  const [head = [], ...rows] = lines.map((line) => line.split(/[\t|;]/).map((cell) => cell.trim()));
  return { head, rows: rows.map((row) => head.map((_, column) => row[column] ?? "")) };
}

export const textFromTable = ({ head, rows }: Pick<Guide, "head" | "rows">): string => [head, ...rows].map((row) => row.join(" | ")).join("\n");
