export type GuardSide = "server" | "screen" | "descriptor";
export declare const GUARD_SIDES: readonly GuardSide[];
/** The extension's folder: the nearest one above `file` with a package.json. */
export declare function extensionRoot(file: string): string;
/** Every import of the extension's code that is refused; empty when it imports only what it may. */
export declare function guardExtension(input: { entry: string; side: GuardSide; root?: string; esbuild?: unknown }): Promise<string[]>;
