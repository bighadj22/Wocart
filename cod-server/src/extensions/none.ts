import type { ExtensionPackage } from "../../../cod-shared/extensions/verified";
import type { ServerExtension } from "./slots";

/** The open-source store's extensions: none. A build adds its own by pointing `#extensions` at another list. */
const extensions: readonly ServerExtension[] = [];

export default extensions;

/** Where each was installed from, in the same order. */
export const packages: readonly ExtensionPackage[] = [];
