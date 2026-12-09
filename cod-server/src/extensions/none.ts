import type { ServerExtension } from "./slots";

/** The open-source store's extensions: none. A build adds its own by pointing `#extensions` at another list. */
const extensions: readonly ServerExtension[] = [];

export default extensions;
