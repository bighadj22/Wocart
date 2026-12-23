/**
 * What an extension adds to the store's dashboard (experimental): pages under
 * `/ext/<key>/` that the build makes around each screen, sidebar links shown
 * only to members holding their permission, panels inside the store's own
 * order, product, customer and home pages, and its permissions on the Team page. A screen imports only `wocart:dashboard` and `wocart:dashboard/ui`
 * from the dashboard (typed by `@wocart/extension/client`). This descriptor
 * runs only in the build, in Node: the browser gets its links and
 * permissions as data.
 */
import type { LucideIcon } from "lucide-react";
import { type ExtensionPassport, type Localized } from "./passport.js";
export declare const EXTENSION_FRAMES: readonly ["dashboard", "full"];
/** `dashboard`: inside the sidebar and top bar. `full`: the whole screen. */
export type ExtensionFrame = (typeof EXTENSION_FRAMES)[number];
export interface ExtensionPage {
    /** `/ext/<key>`, or a static path under it: pages are prerendered, so details go in the query string. */
    readonly path: string;
    /** The absolute path of a module whose default export is a React component that takes no props: `.tsx` or `.jsx` source, or `.js`/`.mjs` compiled. */
    readonly component: string;
    readonly frame: ExtensionFrame;
    /** Members without it see the dashboard's "no access" message, and the screen never mounts. */
    readonly permission: string;
}
export interface ExtensionLink {
    /** One of the extension's pages. */
    readonly href: string;
    readonly label: Localized;
    /** One of lucide-react's icons: the dashboard shows its own copy of it, by name. */
    readonly icon: LucideIcon;
    /** Shown only to members holding it (admins see every link). */
    readonly permission: string;
}
/** The dashboard's pages a panel can join. */
export declare const PANEL_PLACES: readonly ["home", "order", "product", "customer"];
export type PanelPlace = (typeof PANEL_PLACES)[number];
/** The most panels one extension puts on one page. */
export declare const PANELS_PER_PLACE = 2;
/** A box of the extension's inside one of the dashboard's pages, among the page's own cards. */
export interface ExtensionPanel {
    readonly place: PanelPlace;
    /** The box's title. */
    readonly title: Localized;
    /** The absolute path of a module whose default export is a React component taking `PanelProps` (`wocart:dashboard`). It is loaded when the page is opened, and one that fails leaves the page as it was. */
    readonly component: string;
    /** Members without it do not see the box, and its code is not loaded. */
    readonly permission: string;
}
export interface DashboardExtension {
    readonly passport: ExtensionPassport;
    readonly pages?: readonly ExtensionPage[];
    readonly links?: readonly ExtensionLink[];
    readonly panels?: readonly ExtensionPanel[];
    /** Absolute folders whose files hold the Tailwind classes its screens use. Without it, the package each screen's and panel's file is in. */
    readonly sources?: readonly string[];
}
export declare const defineDashboardExtension: <const Extension extends DashboardExtension>(extension: Extension) => Extension;
/**
 * Every reason these pages, links and panels are refused, each naming the extension;
 * empty when they are accepted. With the platform's scopes, a permission must
 * be one of them or one the passport declares.
 */
export declare function checkDashboard(extension: DashboardExtension, platformScopes?: readonly string[]): string[];
