// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { Initial } from "./table";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("shows the photo, the initial when it can't load, and the next photo all the same", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const show = (photo: string | null) => act(async () => root.render(<Initial name="lina" photo={photo} />));
  await show("https://media.shop.dz/a.webp");
  expect(host.querySelector("img")!.getAttribute("alt")).toBe("");
  await act(async () => host.querySelector("img")!.dispatchEvent(new Event("error")));
  expect(host.querySelector("img")).toBeNull();
  expect(host.textContent!.toUpperCase()).toBe("L");
  await show("https://media.shop.dz/b.webp");
  expect(host.querySelector("img")!.getAttribute("src")).toBe("https://media.shop.dz/b.webp");
  act(() => root.unmount());
});

it("is drawn at the size asked for, smaller ones too, and at its own otherwise", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const sizes = async (photo: string | null, className?: string) => {
    await act(async () => root.render(<Initial name="lina" photo={photo} className={className} />));
    return [...host.firstElementChild!.classList].filter((name) => name.startsWith("size-"));
  };
  for (const photo of [null, "https://media.shop.dz/a.webp"]) {
    expect(await sizes(photo)).toEqual(["size-7"]);
    expect(await sizes(photo, "mt-0.5 size-5")).toEqual(["size-5"]);
  }
  act(() => root.unmount());
});
