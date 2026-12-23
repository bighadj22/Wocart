/** At most `max` UTF-16 units, never cutting a character in two; what is cut ends with an ellipsis. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  let out = "";
  for (const character of text) {
    if (out.length + character.length > max - 1) break;
    out += character;
  }
  return `${out}…`;
}

/** The most of one fact a message repeats: a name, an address, a reason. */
const FACT_MAX = 200;

export const fact = (text: string) => clip(text.replace(/\s+/g, " ").trim(), FACT_MAX);

/** A product as sold: its name, and which variant. */
export function itemName({ name, variantLabel }: { name: string; variantLabel: string | null }): string {
  return `${fact(name)}${variantLabel ? ` (${fact(variantLabel)})` : ""}`;
}
