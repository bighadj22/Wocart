// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExportPage } from "@/lib/export";
import { button, clear, press, show, words } from "@/test-utils/screen";
import { until } from "@/test-utils/until";

const saved = vi.hoisted(() => ({ saveFile: vi.fn(), workbook: vi.fn(async (..._: unknown[]) => new Blob(["file"])) }));
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/export", async (original) => ({ ...(await original<typeof import("@/lib/export")>()), saveFile: saved.saveFile }));
vi.mock("@/lib/xlsx", () => ({ workbook: saved.workbook }));
vi.mock("@/lib/notify", () => ({ notify }));

import { ExportButton, type ExportSource } from "./ExportButton";

let answers: Array<{ from: string | null; give: (page: ExportPage<string>) => Promise<void>; fail: () => Promise<void> }>;
const source = (of: ExportSource<string>["of"] = "orders"): ExportSource<string> => ({
  of,
  read: (from) => new Promise((resolve, reject) => answers.push({ from, give: (page) => act(async () => resolve(page)), fail: () => act(async () => reject(new Error("offline"))) })),
  sheets: (rows) => [{ name: "S", cells: rows.map((row) => [row]) }],
});
const bar = () => document.querySelector('[role="progressbar"]');
const start = async (narrowed = false) => {
  await show(<ExportButton source={source()} narrowed={narrowed} />);
  await press(button("Export orders"));
  await press(button("Download"));
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T23:30:00.000Z") });
  answers = [];
});
afterEach(() => {
  clear();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("exporting a list", () => {
  it("reads every page, says how far it is, and saves one file named after the store's day", async () => {
    await start();
    expect([words().includes("Preparing your file"), bar()!.getAttribute("aria-valuenow")]).toEqual([true, "0"]);
    expect((await button("Download")).disabled).toBe(true);
    await answers[0]!.give({ rows: ["a", "b"], next: "n", total: 8 });
    expect([words().includes("2 of 8"), bar()!.getAttribute("aria-valuenow")]).toEqual([true, "25"]);
    expect(saved.saveFile).not.toHaveBeenCalled();
    await answers[1]!.give({ rows: ["c"], next: null, total: null });
    await until(() => saved.saveFile.mock.calls.length === 1);
    expect(answers.map(({ from }) => from)).toEqual([null, "n"]);
    expect(saved.workbook.mock.calls).toEqual([[[{ name: "S", cells: [["a"], ["b"], ["c"]] }], { rightToLeft: false }]]);
    expect(saved.saveFile.mock.calls[0]![1]).toBe("orders-2026-12-23.xlsx");
    expect(notify.success).toHaveBeenCalledWith("Your file is downloaded, with 3 lines.");
    await until(() => !document.querySelector('[role="dialog"]'));
  });

  it("says what the file will hold: everything, or what the list is narrowed to", async () => {
    await show(<ExportButton source={source()} narrowed={false} />);
    await press(button("Export orders"));
    expect(words()).toContain("Everything on this list");
    expect(words()).toContain("a line for each product sold");
    clear();
    await show(<ExportButton source={source("customers")} narrowed />);
    await press(button("Export customers"));
    expect(words()).toContain("with your search and filters");
    expect(words()).not.toContain("product sold");
    expect(answers).toEqual([]);
  });

  it("cancelled, it stops asking and saves nothing", async () => {
    await start();
    await press(button("Cancel"));
    await answers[0]!.give({ rows: ["a"], next: "n", total: 2 });
    expect(answers).toHaveLength(1);
    expect([saved.workbook.mock.calls.length, saved.saveFile.mock.calls.length, notify.success.mock.calls.length]).toEqual([0, 0, 0]);
  });

  it("left while the file is being written, it saves nothing either", async () => {
    let write = (_: Blob) => {};
    saved.workbook.mockImplementationOnce(() => new Promise((resolve) => (write = resolve)));
    await start();
    await answers[0]!.give({ rows: ["a"], next: null, total: 1 });
    clear();
    await act(async () => write(new Blob()));
    expect([saved.saveFile.mock.calls.length, notify.success.mock.calls.length]).toEqual([0, 0]);
  });

  it("when a page fails it says so, and can be asked again from the start", async () => {
    await start();
    await answers[0]!.give({ rows: ["a"], next: "n", total: 2 });
    await answers[1]!.fail();
    expect(words()).toContain("The file could not be made");
    expect([bar(), saved.saveFile.mock.calls.length]).toEqual([null, 0]);
    await press(button("Download"));
    expect(words()).not.toContain("The file could not be made");
    expect(answers[2]!.from).toBeNull();
    await answers[2]!.give({ rows: ["a", "b"], next: null, total: 2 });
    await until(() => saved.saveFile.mock.calls.length === 1);
    expect(saved.workbook.mock.calls[0]![0]).toEqual([{ name: "S", cells: [["a"], ["b"]] }]);
  });

  it("a failure after it was closed says nothing", async () => {
    await start();
    await press(button("Cancel"));
    await answers[0]!.fail();
    expect(notify.error).not.toHaveBeenCalled();
  });

  it("makes no file of nothing, and says so", async () => {
    await start();
    await answers[0]!.give({ rows: [], next: null, total: 0 });
    expect(notify.error).toHaveBeenCalledWith("There is nothing to put in the file.");
    expect(saved.saveFile).not.toHaveBeenCalled();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("starts from the right for an Arabic reader", async () => {
    await show(<ExportButton source={source()} narrowed={false} />);
    await act(async () => {
      window.localStorage.setItem("locale", "ar");
      window.dispatchEvent(new Event("codflow:locale"));
    });
    await press(button("تصدير الطلبات"));
    await press(button("تنزيل"));
    await answers[0]!.give({ rows: ["a"], next: null, total: 1 });
    await until(() => saved.saveFile.mock.calls.length === 1);
    expect(saved.workbook.mock.calls[0]![1]).toEqual({ rightToLeft: true });
  });
});
