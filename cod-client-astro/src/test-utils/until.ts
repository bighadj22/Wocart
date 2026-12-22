import { act } from "react";

/** Lets React work until `look` finds something, and returns it: a test never guesses how long that takes. */
export async function until<T>(look: () => T | null | undefined | false | Promise<T | null | undefined | false>, tries = 400): Promise<T> {
  for (let n = 0; n < tries; n += 1) {
    const found = await look();
    if (found) return found;
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 10))));
  }
  throw new Error(`never happened: ${look}\n${document.body.textContent}`);
}

/** Types into a field as a person does: React sees the change. */
export async function typeIn(field: HTMLInputElement, value: string): Promise<void> {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
