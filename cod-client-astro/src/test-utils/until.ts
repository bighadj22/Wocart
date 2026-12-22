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

/** Types into several fields at once, as a person does one by one: React sees each change, and draws the screen once. */
export async function typeInAll(fields: Iterable<HTMLInputElement>, value: string): Promise<void> {
  await act(async () => {
    for (const field of fields) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
}

/** Types into a field as a person does: React sees the change. */
export const typeIn = (field: HTMLInputElement, value: string): Promise<void> => typeInAll([field], value);
