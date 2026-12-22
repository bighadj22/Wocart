import {
  useEffect,
  useId,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useT } from "@/i18n/react";

/** The dialogs on screen, the last one on top: only that one answers the keyboard. */
const layers: symbol[] = [];

export function Dialog({
  open = true,
  onClose,
  title,
  description,
  icon,
  children,
  footer,
  className = "",
  role = "dialog",
  initialFocusRef,
  preventClose = false,
  showClose = true,
  placement = "center",
}: {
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
}) {
  const common = useT("common");
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const layer = useRef(Symbol("dialog"));

  useEffect(() => {
    if (!open) return;
    const mine = layer.current;
    layers.push(mine);
    return () => void layers.splice(layers.indexOf(mine), 1);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusable = () =>
      Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      );
    (initialFocusRef?.current ?? focusable()[0] ?? dialogRef.current)?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (layers.at(-1) !== layer.current || event.defaultPrevented) return;
      if (event.key === "Escape") {
        event.preventDefault();
        if (!preventClose) onCloseRef.current();
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      if (items.length === 0) {
        event.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
      previousFocus?.focus();
    };
  }, [initialFocusRef, open, preventClose]);

  if (!open) return null;
  return createPortal(
    <div
      className={`fixed inset-0 z-[70] flex animate-fade bg-[var(--overlay)] ${
        placement === "end"
          ? "items-end justify-center sm:items-stretch sm:justify-end"
          : "items-end justify-center p-3 sm:items-center sm:p-4"
      }`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !preventClose) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className={`relative w-full overflow-y-auto bg-card shadow-2xl ${
          placement === "end"
            ? "flex max-h-[85dvh] animate-sheet flex-col rounded-t-[28px] p-5 sm:m-3 sm:h-[calc(100%-1.5rem)] sm:max-h-full sm:w-[480px] sm:animate-drawer sm:rounded-[28px] sm:p-6 sm:[--drawer-from:1] rtl:sm:[--drawer-from:-1]"
            : `max-h-[calc(100dvh-1.5rem)] animate-sheet rounded-[24px] p-5 sm:max-h-[calc(100dvh-2rem)] sm:p-6 ${/(^|\s)max-w-/.test(className) ? "" : "max-w-lg"}`
        } ${className}`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3.5">
            {icon && (
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent text-accent-foreground">
                {icon}
              </span>
            )}
            <div className="min-w-0 pt-0.5">
              <h2
                id={titleId}
                className="text-base font-semibold text-foreground"
              >
                {title}
              </h2>
              {description && (
                <p
                  id={descriptionId}
                  className="mt-1 text-sm text-muted-foreground"
                >
                  {description}
                </p>
              )}
            </div>
          </div>
          {showClose && (
            <button
              type="button"
              onClick={onClose}
              disabled={preventClose}
              className="grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40"
              aria-label={common("close")}
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>
        {children && <div className="mt-4">{children}</div>}
        {footer && (
          <div
            className={`mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end ${
              placement === "end"
                ? "sticky -bottom-5 -mx-5 -mb-5 border-t border-border bg-card px-5 py-3 sm:-bottom-6 sm:-mx-6 sm:-mb-6 sm:mt-auto sm:px-6"
                : ""
            }`}
          >
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
