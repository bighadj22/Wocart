import { describe, expect, it, vi } from "vitest";
import { Home } from "lucide-react";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));

import { findPlaces, plain, type Place } from "./places";

const place = (label: string, within?: string): Place => ({ href: `/${label}`, label, within, icon: Home });
const names = (typed: string, places: Place[]) => findPlaces(places, typed).map((found) => found.label);

describe("finding a page by what is typed", () => {
  const english = [place("Orders"), place("Abandoned", "Orders"), place("Spam", "Orders"), place("Confirmation team", "Orders"), place("Team"), place("Settings"), place("Languages", "Settings"), place("New order")];

  it("by the start of any of its words, its own name before the page it is part of", () => {
    expect(names("team", english)).toEqual(["Confirmation team", "Team"]);
    expect(names("ORD", english)).toEqual(["Orders", "New order", "Abandoned", "Spam"]);
    expect(names("set lang", english)).toEqual(["Languages"]);
    expect(names("settings", english)).toEqual(["Settings", "Languages"]);
    expect(names("new ord", english)).toEqual(["New order"]);
  });

  it("never by the middle of a word, by a word it lacks, or by nothing", () => {
    expect(names("rders", english)).toEqual([]);
    expect(names("new team", english)).toEqual([]);
    expect(names("  ", english)).toEqual([]);
  });

  it("without minding accents, and in Arabic without the article or the marks", () => {
    expect(names("parametres", [place("Paramètres")])).toEqual(["Paramètres"]);
    expect(names("étiq", [place("Étiquettes")])).toEqual(["Étiquettes"]);
    const arabic = [place("الطلبات"), place("الإعدادات"), place("المكتبة"), place("مستوى")];
    expect(names("طلب", arabic)).toEqual(["الطلبات"]);
    expect(names("الطلب", arabic)).toEqual(["الطلبات"]);
    expect(names("اعداد", arabic)).toEqual(["الإعدادات"]);
    expect(names("مكتبه", arabic)).toEqual(["المكتبة"]);
    expect(names("مستوي", arabic)).toEqual(["مستوى"]);
    expect(plain("مُنتَج")).toBe("منتج");
  });
});
