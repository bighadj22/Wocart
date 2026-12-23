/**
 * `wocart:dashboard`, an extension screen's whole view of the dashboard
 * (experimental). Everything else in the dashboard is internal.
 */
export { useExtension, type ExtensionRuntime } from "./runtime";
export type { PanelProps } from "../slots";
export { useStorefrontBlocks, type StorefrontBlockChoice } from "../blocks";
export { ApiError } from "@/lib/api";
