/**
 * Versions and the ranges an extension declares, kept deliberately narrow:
 * a version is semver; a range is `^x.y.z`, or comparators (`>=`, `>`, `<=`,
 * `<`, `=`) joined by spaces, all of which must hold.
 */
export declare const isVersion: (text: string) => boolean;
export declare const isRange: (range: string) => boolean;
/** Whether a plain `x.y.z` version is inside the range; `false` for anything this platform cannot read. */
export declare function satisfies(version: string, range: string): boolean;
