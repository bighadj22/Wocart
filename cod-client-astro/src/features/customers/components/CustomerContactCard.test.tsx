// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({ now: null as null | { name: string; lang: string } }));
vi.mock("@/features/settings/useStoreSummary", () => ({ useStoreSummary: () => store.now }));

import { CustomerContactCard } from "./CustomerContactCard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const CUSTOMER = { name: "Amel", phone: "0551112233", phone2: "0661112233", email: null, wilaya: "Oran", commune: null, address: null };
const links = () => [...host.querySelectorAll("a")].map((a) => a.getAttribute("href"));
const show = (customer: object) => act(() => root.render(<CustomerContactCard customer={{ ...CUSTOMER, ...customer } as never} />));

beforeEach(() => {
  window.localStorage.setItem("locale", "en");
  store.now = { name: "Maysa", lang: "fr" };
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

it("calls or writes to each number, greeting in the store's language", () => {
  const hello = `?text=${encodeURIComponent("Bonjour Amel, ici Maysa.")}`;
  show({});
  expect(links()).toEqual(["tel:0551112233", `https://wa.me/213551112233${hello}`, "tel:0661112233", `https://wa.me/213661112233${hello}`]);
});

it("only calls a number that is on no mobile, and opens an empty chat until the store is known", () => {
  store.now = null;
  show({ phone: "041234567" });
  expect(links()).toEqual(["tel:041234567", "tel:0661112233", "https://wa.me/213661112233"]);
});
