/// <reference path="../../../wocart-extension/client.d.ts" />
/**
 * The dashboard gives an extension's screens what `@wocart/extension/client`
 * declares, exactly: every module export it names exists here, nothing here
 * is left undeclared, and whatever a screen writes against the declarations,
 * the dashboard's real components accept. A change to either side fails here
 * (and in `astro check`) until the other follows.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type * as DeclaredDashboard from "wocart:dashboard";
import type * as DeclaredUi from "wocart:dashboard/ui";
import type * as RealDashboard from "./runtime/index";
import type * as RealUi from "./runtime/ui";

vi.mock("astro:env/client", () => ({ PUBLIC_API_URL: "https://api.example.test" }));

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Fits<Real, Declared> = { [K in keyof Declared]: K extends keyof Real ? (Real[K] extends Declared[K] ? true : false) : false };
type AllTrue<T> = false extends T[keyof T] ? false : true;
const holds = <T extends true>(value: T) => value;

holds<Equal<keyof typeof RealUi, keyof typeof DeclaredUi>>(true);
holds<AllTrue<Fits<typeof RealUi, typeof DeclaredUi>>>(true);
holds<Equal<keyof typeof RealDashboard, keyof typeof DeclaredDashboard>>(true);
holds<AllTrue<Fits<typeof RealDashboard, typeof DeclaredDashboard>>>(true);
holds<Equal<RealDashboard.ExtensionRuntime, DeclaredDashboard.ExtensionRuntime>>(true);
holds<Equal<RealDashboard.PanelProps, DeclaredDashboard.PanelProps>>(true);
holds<Equal<RealUi.AlertTone, DeclaredUi.AlertTone>>(true);
holds<Equal<RealUi.BadgeTone, DeclaredUi.BadgeTone>>(true);
holds<Equal<RealUi.BadgeSize, DeclaredUi.BadgeSize>>(true);
holds<Equal<RealUi.ButtonVariant, DeclaredUi.ButtonVariant>>(true);
holds<Equal<RealUi.ButtonSize, DeclaredUi.ButtonSize>>(true);
holds<Equal<RealUi.Consequence, DeclaredUi.Consequence>>(true);
holds<Equal<RealUi.ConfirmDialogOptions, DeclaredUi.ConfirmDialogOptions>>(true);
holds<Equal<RealUi.TabItem<"a" | "b">, DeclaredUi.TabItem<"a" | "b">>>(true);
holds<Equal<RealUi.StatItem, DeclaredUi.StatItem>>(true);
holds<Equal<RealUi.SelectVariant, DeclaredUi.SelectVariant>>(true);
holds<Equal<RealUi.SelectSize, DeclaredUi.SelectSize>>(true);
holds<Equal<RealUi.StatCardTone, DeclaredUi.StatCardTone>>(true);
holds<Equal<RealUi.ToastAction, DeclaredUi.ToastAction>>(true);
holds<Equal<RealUi.MessageValues, DeclaredUi.MessageValues>>(true);
holds<Equal<RealUi.Translate, DeclaredUi.Translate>>(true);

const CLIENT = readFileSync(new URL("../../../wocart-extension/client.d.ts", import.meta.url), "utf8");

/** The values a `declare module` block of client.d.ts exports. */
function declaredValues(module: string): string[] {
  const start = CLIENT.indexOf(`declare module "${module}" {`);
  const end = CLIENT.indexOf("\ndeclare module ", start + 1);
  const block = CLIENT.slice(start, end === -1 ? undefined : end);
  return [...block.matchAll(/^ {2}export (?:function|const|class) ([A-Za-z_]+)/gm)].map((match) => match[1]!);
}

describe("what the dashboard gives an extension's screens", () => {
  it("is every value wocart:dashboard/ui declares, and no other", async () => {
    const real = Object.keys(await import("./runtime/ui")).sort();
    expect(real).toEqual([...new Set(declaredValues("wocart:dashboard/ui"))].sort());
  });

  it("is every value wocart:dashboard declares, and no other", async () => {
    const real = Object.keys(await import("./runtime/index")).sort();
    expect(real).toEqual([...new Set(declaredValues("wocart:dashboard"))].sort());
  });
});
