/**
 * Verified extensions (experimental). An extension is verified when it was
 * installed from the npm registry under the npm scope of a publisher the
 * platform lists here: only that publisher can publish under its scope, so
 * neither a passport's own words nor a package's name in a folder can claim it.
 */

/** Publishers whose extensions the platform calls verified: the npm scope only they publish under, and the name shown. */
export const VERIFIED_PUBLISHERS: readonly { readonly scope: `@${string}`; readonly name: string }[] = [{ scope: "@wocart", name: "Wocart" }];

/** Where an extension's package was installed from: the npm registry, a local folder, or anything else (a tarball, git, another registry). */
export type PackageSource = "registry" | "folder" | "other";

export interface ExtensionPackage {
  readonly name: string;
  readonly version: string;
  readonly source: PackageSource;
  /** Whoever builds this store gave it the whole database by name: `npm run extensions -- trust <package>`. */
  readonly trusted?: boolean;
}

/** The publisher that verified an extension's package, or null. */
export function verifiedBy(pkg: ExtensionPackage | null | undefined): string | null {
  if (!pkg || pkg.source !== "registry") return null;
  return VERIFIED_PUBLISHERS.find((publisher) => pkg.name.startsWith(`${publisher.scope}/`))?.name ?? null;
}

/** Whether an extension may hold the whole store database: a verified one, or one whoever builds the store trusted by name. */
export const mayHoldDatabase = (pkg: ExtensionPackage | null | undefined): boolean => verifiedBy(pkg) !== null || pkg?.trusted === true;
