/**
 * The two modules a store's dashboard gives an extension's screens
 * (experimental). The dashboard supplies them when it is built; nothing else
 * of the dashboard's is reached. Add `"types": ["@wocart/extension/client"]`
 * to a screen's tsconfig, or `/// <reference types="@wocart/extension/client" />`.
 */

declare module "wocart:dashboard" {
  /** What the platform gives an extension's screen: the member's language, their permissions and the store's API with their sign-in. */
  export interface ExtensionRuntime {
    /** The extension's key, as its passport names it. */
    readonly key: string;
    readonly locale: "ar" | "fr" | "en";
    readonly dir: "rtl" | "ltr";
    /** Whether the member holds this permission (admins hold every one). */
    can(permission: string): boolean;
    /** One of the extension's own routes, signed in as the member: `path` is `/api/ext/<key>` or under it. A failure throws `ApiError`. The store's data comes from its server code, through `ctx.data`. */
    api<T>(path: string, init?: RequestInit): Promise<T>;
  }

  /** What a panel's component is given: where it stands, and the record its page shows. */
  export interface PanelProps {
    readonly place: "home" | "order" | "product" | "customer";
    /** The order's, product's or customer's id; null on the home page. */
    readonly id: string | null;
  }

  /** A block an extension can show on the storefront, as an editor offers it. */
  export interface StorefrontBlockChoice {
    /** What a theme's `extensionBlock` field keeps: `<extension>/<block>`. */
    readonly block: string;
    /** The extension's name. */
    readonly extension: string;
    readonly label: { ar: string; en: string; fr: string };
    readonly about: { ar: string; en: string; fr: string } | null;
    /** It shows only on a page with a product. */
    readonly needsProduct: boolean;
  }

  /** The storefront blocks of the extensions that are on in this store; null until they are known. */
  export function useStorefrontBlocks(): readonly StorefrontBlockChoice[] | null;

  /** The runtime of the screen being shown; throws outside a screen or panel the dashboard mounts. */
  export function useExtension(): ExtensionRuntime;

  /** What the store's API answered when a call failed: its status, and its error's code and category. */
  export class ApiError extends Error {
    status: number;
    code?: string | undefined;
    category?: string | undefined;
    context?: Record<string, unknown> | undefined;
    constructor(message: string, status: number, code?: string | undefined, category?: string | undefined, context?: Record<string, unknown> | undefined);
  }
}

declare module "wocart:dashboard/ui" {
  import type {
    AnchorHTMLAttributes,
    ButtonHTMLAttributes,
    ChangeEvent,
    Component,
    ErrorInfo,
    ForwardRefExoticComponent,
    HTMLAttributes,
    InputHTMLAttributes,
    JSX,
    ReactNode,
    ReactPortal,
    Ref,
    RefAttributes,
    RefObject,
    SelectHTMLAttributes,
    TdHTMLAttributes,
    TextareaHTMLAttributes,
    ThHTMLAttributes,
  } from "react";
  import type { LucideIcon } from "lucide-react";

  export type AlertTone = "info" | "critical" | "warning" | "success";
  export function Alert(props: { children: ReactNode; tone?: AlertTone; role?: "alert" | "status"; className?: string; onDismiss?: () => void }): JSX.Element;

  export type BadgeTone = "neutral" | "success" | "warning" | "attention" | "critical" | "info" | "brand";
  export type BadgeSize = "default" | "sm";
  export function Badge(props: { children: ReactNode; tone?: BadgeTone; size?: BadgeSize; dot?: boolean; className?: string }): JSX.Element;

  export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "dangerOutline" | "outline" | "brand";
  export type ButtonSize = "default" | "sm" | "lg" | "icon";
  export function buttonVariants(options?: { variant?: ButtonVariant; size?: ButtonSize; className?: string }): string;
  export const Button: ForwardRefExoticComponent<ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize } & RefAttributes<HTMLButtonElement>>;

  export function Card(props: { title?: string; subtitle?: string; help?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; flush?: boolean }): JSX.Element;

  /** One line of what an action does: removed (default), kept, or worth a warning. */
  export type Consequence = { text: string; kept?: boolean; warning?: boolean };
  export type ConfirmDialogOptions = {
    title: string;
    description?: string;
    confirmLabel?: string;
    cancelLabel?: string;
    tone?: "default" | "danger";
    consequences?: ReadonlyArray<Consequence>;
    /** For what cannot be undone: the confirm button stays off until this exact text is typed. */
    confirmText?: string;
  };
  export function useConfirmDialog(): (options: ConfirmDialogOptions) => Promise<boolean>;

  export function Dialog(props: {
    open?: boolean;
    onClose: () => void;
    title: ReactNode;
    description?: ReactNode;
    icon?: ReactNode;
    children?: ReactNode;
    footer?: ReactNode;
    className?: string;
    role?: "dialog" | "alertdialog";
    initialFocusRef?: RefObject<HTMLElement | null>;
    preventClose?: boolean;
    showClose?: boolean;
    /** "end": a side panel, one width for every panel in the dashboard. */
    placement?: "center" | "end";
  }): ReactPortal | null;

  export function DropdownMenu(props: { trigger: ReactNode; triggerLabel: string; children: ReactNode; align?: "start" | "end"; triggerClassName?: string; menuClassName?: string }): JSX.Element;
  export function DropdownItem(props: { children: ReactNode; onClick?: () => void; disabled?: boolean; danger?: boolean; checked?: boolean }): JSX.Element;
  export function DropdownSeparator(): JSX.Element;
  export function DropdownLink(props: AnchorHTMLAttributes<HTMLAnchorElement>): JSX.Element;

  export function EmptyState(props: { icon: ReactNode; title: string; description?: string; action?: ReactNode; compact?: boolean }): JSX.Element;

  /** Contains a render failure to the part of the page that failed: `fallback` renders instead of `children` once they throw. */
  export class ErrorBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
    state: { failed: boolean };
    static getDerivedStateFromError(): { failed: boolean };
    componentDidCatch(error: unknown, info: ErrorInfo): void;
    render(): ReactNode;
  }

  export function Field(props: { label: ReactNode; error?: string; hint?: ReactNode; help?: ReactNode; children: ReactNode; className?: string; as?: "label" | "div" }): JSX.Element;

  export const inputClass: string;
  export function Input(props: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }): JSX.Element;
  export const textareaClass: string;
  export function Textarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>): JSX.Element;

  export function LinkButton(props: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; variant?: ButtonVariant; size?: ButtonSize }): JSX.Element;
  export function IconButton(props: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "ghost" | "solid" | "secondary" | "danger"; size?: "default" | "sm" }): JSX.Element;

  export function ListToolbar(props: { children: ReactNode; count?: ReactNode }): JSX.Element;
  export function FilterPill(props: { label: string; value: string; onChange: (value: string) => void; children: ReactNode; active?: boolean } & Pick<SelectHTMLAttributes<HTMLSelectElement>, "disabled">): JSX.Element;
  export function RowActions(props: { children: ReactNode }): JSX.Element;
  export function TableSkeleton(props: { rows?: number; columns?: number }): JSX.Element;
  export interface TabItem<K extends string> {
    key: K;
    label: ReactNode;
    count?: number;
    icon?: LucideIcon;
  }
  export function Tabs<K extends string>(props: { items: TabItem<K>[]; value: K; onChange: (key: K) => void; label: string; className?: string }): JSX.Element;
  export interface StatItem {
    label: string;
    value: ReactNode;
    hint?: ReactNode;
    icon?: LucideIcon;
    href?: string;
    tone?: "neutral" | "critical" | "success" | "warning";
  }
  export function StatStrip(props: { items: StatItem[]; className?: string }): JSX.Element;

  export function PageHeader(props: { title: ReactNode; badges?: ReactNode; media?: ReactNode; subtitle?: ReactNode; backHref?: string; backLabel?: string; actions?: ReactNode; className?: string }): JSX.Element;

  export type SelectVariant = "default" | "bare" | "inverted" | "pill";
  export type SelectSize = "default" | "sm";
  export function Select(
    props: Omit<SelectHTMLAttributes<HTMLSelectElement>, "children" | "className" | "size" | "value" | "onChange" | "prefix"> & {
      children?: ReactNode;
      className?: string;
      wrapperClassName?: string;
      triggerClassName?: string;
      variant?: SelectVariant;
      size?: SelectSize;
      prefix?: ReactNode;
      value?: string | number;
      onChange?: (event: ChangeEvent<HTMLSelectElement>) => void;
    },
  ): JSX.Element;

  export function Skeleton(props: { className?: string }): JSX.Element;

  export type StatCardTone = "neutral" | "success" | "warning" | "critical" | "brand";
  export function StatCard(props: { label: string; value: ReactNode; icon?: ReactNode; hint?: ReactNode; tone?: StatCardTone }): JSX.Element;
  export function StatGroup(props: { columns: 1 | 2 | 3 | 4; compact?: boolean; children: ReactNode; className?: string }): JSX.Element;

  export function StickyFormActions(props: { children: ReactNode; info?: ReactNode; className?: string }): JSX.Element;

  export function Table(props: HTMLAttributes<HTMLTableElement>): JSX.Element;
  export function TableHeader(props: HTMLAttributes<HTMLTableSectionElement>): JSX.Element;
  export function TableBody(props: HTMLAttributes<HTMLTableSectionElement>): JSX.Element;
  export function TableRow(props: HTMLAttributes<HTMLTableRowElement>): JSX.Element;
  export function TableHead(props: ThHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean; wrap?: boolean }): JSX.Element;
  export function TableCell(props: TdHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }): JSX.Element;
  export function CellEmpty(): JSX.Element;
  export function RowTitle(props: { href?: string; media?: ReactNode; children: ReactNode }): JSX.Element;
  export function Initial(props: { name: string; className?: string }): JSX.Element;
  type RowClick = { target: EventTarget; currentTarget: EventTarget; metaKey: boolean; ctrlKey: boolean };
  /** Lets a whole row open its record, while the row's own links and controls keep their click. */
  export function openRowOnClick(href: string): (event: RowClick) => void;
  /** Lets a whole row open what it shows in place, such as a sheet, while its own links and controls keep their click. */
  export function showRowOnClick(show: () => void): (event: RowClick) => void;

  export function InfoTip(props: { children: ReactNode; label?: string }): JSX.Element;

  /** How long a message with a button stays: long enough to read it and press. */
  export const ACTION_TOAST_MS: number;
  export interface ToastAction {
    label: string;
    run: () => void;
  }
  /** Messages shown by the dashboard's one toast host. */
  export const notify: {
    success(message: string): void;
    error(message: string): void;
    /** A message with one button, such as Undo after a removal. Returns a way to take it down. */
    action(message: string, action: ToastAction): () => void;
    /** Shown on the next page, after a navigation. */
    flashSuccess(message: string): void;
    flashError(message: string): void;
  };

  export type MessageValues = Readonly<Record<string, string | number>>;
  /** A translator: `t(key)`, or `t(key, values)` for placeholders and plurals. */
  export type Translate = (key: string, values?: MessageValues) => string;
  /** A translator over a screen's own messages, falling back to English, then to the key itself. With values, `count` picks the plural form. */
  export function makeT(localeDict: Record<string, unknown>, englishDict: Record<string, unknown>, locale?: string): Translate;
}
