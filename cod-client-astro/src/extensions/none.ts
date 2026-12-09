import type { DashboardExtension } from "./slots";

/** The open-source dashboard's extensions: none. A build adds its own with `WOCART_EXTENSIONS=<module>`. */
const extensions: readonly DashboardExtension[] = [];

export default extensions;
