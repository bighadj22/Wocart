/**
 * Versions and the ranges an extension declares, kept deliberately narrow:
 * a version is semver; a range is `^x.y.z`, or comparators (`>=`, `>`, `<=`,
 * `<`, `=`) joined by spaces, all of which must hold.
 */

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;
const PLAIN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const COMPARATOR = /^(>=|<=|>|<|=)(.+)$/;

type Triple = readonly [number, number, number];
type Test = (version: Triple) => boolean;

export const isVersion = (text: string): boolean => SEMVER.test(text);

function plain(text: string): Triple | null {
  const match = PLAIN.exec(text);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

function compare(a: Triple, b: Triple): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

function caret(base: Triple): Test {
  const upper: Triple = base[0] > 0 ? [base[0] + 1, 0, 0] : base[1] > 0 ? [0, base[1] + 1, 0] : [0, 0, base[2] + 1];
  return (version) => compare(version, base) >= 0 && compare(version, upper) < 0;
}

function comparator(operator: string, base: Triple): Test {
  switch (operator) {
    case ">=": return (version) => compare(version, base) >= 0;
    case ">": return (version) => compare(version, base) > 0;
    case "<=": return (version) => compare(version, base) <= 0;
    case "<": return (version) => compare(version, base) < 0;
    default: return (version) => compare(version, base) === 0;
  }
}

/** The test a range stands for, or `null` when it is not one this platform reads. */
function parseRange(range: string): Test | null {
  const parts = range.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return null;
  if (parts.length === 1 && parts[0]!.startsWith("^")) {
    const base = plain(parts[0]!.slice(1));
    return base ? caret(base) : null;
  }
  const tests: Test[] = [];
  for (const part of parts) {
    const match = COMPARATOR.exec(part);
    if (!match) return null;
    const base = plain(match[2]!);
    if (!base) return null;
    tests.push(comparator(match[1]!, base));
  }
  return (version) => tests.every((test) => test(version));
}

export const isRange = (range: string): boolean => parseRange(range) !== null;

/** Whether a plain `x.y.z` version is inside the range; `false` for anything this platform cannot read. */
export function satisfies(version: string, range: string): boolean {
  const triple = plain(version);
  const test = parseRange(range);
  return triple !== null && test !== null && test(triple);
}
