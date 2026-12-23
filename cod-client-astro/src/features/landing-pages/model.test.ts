import { describe, expect, it } from "vitest";
import { landingPageChanges, landingPageForm, landingPageFormProblem, landingPageHref, parseLandingPageRoute, typedSlug } from "./model";
import type { LandingPage } from "./types";

const page = { id: "lp_1", name: "Burnous", slug: "lp-burnous", metaTitle: null, metaDescription: "Doux" } as LandingPage;
const form = landingPageForm(page);

describe("a landing page's address", () => {
  it("opens its own screen, and so does the one earlier versions gave it", () => {
    for (const path of ["/landing-pages/lp_1", "/landing-pages/lp_1/", "/landing-pages/lp_1/studio", "/landing-pages/lp_1/studio/"]) {
      expect(parseLandingPageRoute(path), path).toEqual({ kind: "detail", id: "lp_1" });
    }
    expect(parseLandingPageRoute(landingPageHref("a b"))).toEqual({ kind: "detail", id: "a b" });
  });

  it("is never the list, the page that makes one, or anything else", () => {
    expect(parseLandingPageRoute("/landing-pages/")).toEqual({ kind: "list" });
    expect(parseLandingPageRoute("/landing-pages/new")).toEqual({ kind: "new" });
    for (const path of ["/landing-pages/lp_1/edit", "/orders/lp_1"]) expect(parseLandingPageRoute(path), path).toEqual({ kind: "unknown" });
  });
});

describe("a landing page's name, link and words for Google", () => {
  it("change nothing until something is written", () => {
    expect(landingPageChanges(page, form)).toBeNull();
    expect(landingPageChanges(page, { ...form, name: " Burnous ", metaTitle: "  " })).toBeNull();
  });

  it("send only what changed; emptied words go back to the store's own", () => {
    expect(landingPageChanges(page, { ...form, name: "Burnous d'hiver" })).toEqual({ name: "Burnous d'hiver" });
    expect(landingPageChanges(page, { ...form, slug: "hiver" })).toEqual({ slug: "hiver" });
    expect(landingPageChanges({ ...page, metaTitle: "Promo" }, { ...form, metaTitle: " " })).toEqual({ metaTitle: null });
    expect(landingPageChanges(page, { ...form, metaTitle: " Promo ", metaDescription: "" })).toEqual({ metaTitle: "Promo", metaDescription: null });
  });

  it("are refused before the server would", () => {
    expect(landingPageFormProblem(form)).toBeNull();
    expect(landingPageFormProblem({ ...form, name: " B " })).toBe("name");
    for (const slug of ["ab", "a".repeat(61), "été", "a_b"]) expect(landingPageFormProblem({ ...form, slug }), slug).toBe("slug");
    for (const slug of ["abc", "a".repeat(60), "lp-2"]) expect(landingPageFormProblem({ ...form, slug }), slug).toBeNull();
  });

  it("make a link of what is typed", () => {
    expect(typedSlug("Promo Ramadan 2")).toBe("promo-ramadan-2");
  });
});
