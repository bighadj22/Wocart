// @vitest-environment happy-dom
import { afterEach, expect, it } from "vitest";
import { clear, show } from "@/test-utils/screen";
import { useLeaveGuard } from "./use-leave-guard";

function Page({ unsaved }: { unsaved: boolean }) {
  useLeaveGuard(unsaved);
  return null;
}

const asks = (where: EventTarget, name: string) => !where.dispatchEvent(new Event(name, { cancelable: true }));
const leaving = () => [asks(window, "beforeunload"), asks(document, "astro:before-preparation")];

afterEach(clear);

it("asks before leaving only while something is unsaved, by any way out", async () => {
  await show(<Page unsaved={false} />);
  expect(leaving()).toEqual([false, false]);
  clear();
  await show(<Page unsaved />);
  expect(leaving()).toEqual([true, true]);
  clear();
  expect(leaving()).toEqual([false, false]);
});
