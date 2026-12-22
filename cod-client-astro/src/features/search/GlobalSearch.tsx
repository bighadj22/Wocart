import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useHotkeys } from "react-hotkeys-hook";
import { ArrowRight, Inbox, Loader2, Search } from "lucide-react";
import { Badge, Initial } from "@/components/ui";
import { canScope, useIdentity } from "@/features/auth/components/RequireAuth";
import { StageBadge } from "@/features/orders/components/StageBadge";
import { ProductThumbnail } from "@/features/products/components/ProductThumbnail";
import { useSettled } from "@/hooks/use-settled";
import { useLocale, useT } from "@/i18n/react";
import { wilayaLabel } from "@/lib/places";
import { quickSearch, type QuickSearchAnswer } from "./api";
import { findPlaces, usePlaces } from "./places";

/** Below this a search would match nearly everything, and the server refuses it. */
const MIN_TYPED = 2;

interface Line {
  href: string;
  picture: ReactNode;
  title: string;
  detail?: ReactNode;
  mark?: ReactNode;
}

interface Kind {
  key: string;
  label: string;
  lines: Line[];
}

type Answer = { typed: string; found: QuickSearchAnswer | null };

function useIsMac(): boolean {
  const [mac, setMac] = useState(false);
  useEffect(() => setMac(/Mac|iPhone|iPad/.test(navigator.userAgent)), []);
  return mac;
}

const IconBox = ({ children }: { children: ReactNode }) => <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">{children}</span>;

/** What the server found, as lines grouped by kind, each kind ending with the way to all of them when there are more. */
function useFoundKinds(answer: Answer | null): Kind[] {
  const tN = useT("navigation");
  const tP = useT("products");
  const locale = useLocale();
  if (!answer?.found) return [];
  const { orders, customers, products } = answer.found;
  const all = (more: boolean | undefined, page: string): Line[] =>
    more ? [{ href: `${page}?search=${encodeURIComponent(answer.typed)}`, picture: <IconBox><ArrowRight size={15} className="rtl:rotate-180" /></IconBox>, title: tN("search.see_all") }] : [];
  return [
    {
      key: "orders",
      label: tN("sidebar.orders"),
      lines: [
        ...(orders?.items ?? []).map((order): Line => ({
          href: `/orders/${encodeURIComponent(order.id)}`,
          picture: <IconBox><Inbox size={15} /></IconBox>,
          title: order.orderNumber,
          detail: <><bdi>{order.customerName}</bdi> · <bdi dir="ltr">{order.phone}</bdi></>,
          mark: <StageBadge stage={order.stage} calls={order.unansweredCalls} />,
        })),
        ...all(orders?.more, "/orders"),
      ],
    },
    {
      key: "customers",
      label: tN("sidebar.customers"),
      lines: [
        ...(customers?.items ?? []).map((customer): Line => ({
          href: `/customers/${encodeURIComponent(customer.id)}`,
          picture: <Initial name={customer.name} className="size-8" />,
          title: customer.name,
          detail: <><bdi dir="ltr">{customer.phone}</bdi> · {wilayaLabel(customer.wilayaId, customer.wilaya, locale)}</>,
        })),
        ...all(customers?.more, "/customers"),
      ],
    },
    {
      key: "products",
      label: tN("sidebar.products"),
      lines: [
        ...(products?.items ?? []).map((product): Line => ({
          href: `/products/${encodeURIComponent(product.id)}`,
          picture: <ProductThumbnail image={product.image} size="sm" />,
          title: product.name,
          detail: product.sku && <bdi dir="ltr">{product.sku}</bdi>,
          mark: product.status !== "ACTIVE" && <Badge size="sm">{tP(`status_options.${product.status.toLowerCase()}`)}</Badge>,
        })),
        ...all(products?.more, "/products"),
      ],
    },
  ];
}

/**
 * The dashboard's search bar. As a member types it lists the pages that match,
 * then orders, customers and products from the whole store; the arrows move
 * through them and Enter opens the one lit. Enter before the store answered
 * opens the list of orders, searched.
 */
export function GlobalSearch({ large = false, onLeave }: { large?: boolean; /** Escape on a closed list, or another page opened. */ onLeave?: () => void }) {
  const tN = useT("navigation");
  const identity = useIdentity();
  const listId = useId();
  const mac = useIsMac();
  const places = usePlaces();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [lit, setLit] = useState(0);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const typed = query.trim();
  const settled = useSettled(typed);
  const asks = typed.length >= MIN_TYPED;
  const current = answer?.typed === typed;

  useHotkeys(
    "mod+k",
    (event) => {
      event.preventDefault();
      inputRef.current?.focus();
      inputRef.current?.select();
    },
    { enableOnFormTags: true },
  );

  useEffect(() => {
    if (large) inputRef.current?.focus();
  }, [large]);

  /* The bar outlives the page it was used on: another page starts with it empty and closed. */
  useEffect(() => {
    const leave = () => {
      setQuery("");
      onLeave?.();
    };
    document.addEventListener("astro:after-swap", leave);
    return () => document.removeEventListener("astro:after-swap", leave);
  }, [onLeave]);

  useEffect(() => {
    if (settled.length < MIN_TYPED) return;
    let shown = true;
    quickSearch(settled)
      .then((found) => shown && setAnswer({ typed: settled, found }))
      .catch(() => shown && setAnswer({ typed: settled, found: null }));
    return () => {
      shown = false;
    };
  }, [settled]);

  const pages: Kind = {
    key: "pages",
    label: tN("search.pages"),
    lines: findPlaces(places, typed).map((place) => ({
      href: place.href,
      picture: <IconBox><place.icon size={15} /></IconBox>,
      title: place.label,
      detail: place.within,
    })),
  };
  const found = useFoundKinds(answer);
  const kinds = asks ? [pages, ...found].filter((kind) => kind.lines.length > 0) : [];
  const lines = kinds.flatMap((kind) => kind.lines);
  /* What the store answered for an earlier word stays in sight, but only what matches now can be opened with a key. */
  const openable = current ? lines : asks ? pages.lines : [];
  const showing = open && asks;
  const active = showing ? openable[Math.min(lit, openable.length - 1)] : undefined;
  const lineId = (line: Line) => `${listId}-${lines.indexOf(line)}`;

  useEffect(() => {
    if (active) document.getElementById(lineId(active))?.scrollIntoView({ block: "nearest" });
  }, [active?.href]);

  function openLit() {
    if (active) return document.getElementById(lineId(active))?.click();
    const list = canScope(identity, "orders:read") || canScope(identity, "orders:read_assigned") ? "/orders" : canScope(identity, "customers:read") ? "/customers" : null;
    if (list && typed && !current) window.location.assign(`${list}?search=${encodeURIComponent(typed)}`);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (step && asks) {
      event.preventDefault();
      if (!open) return setOpen(true);
      if (openable.length > 0) setLit((Math.min(lit, openable.length - 1) + step + openable.length) % openable.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      openLit();
    } else if (event.key === "Escape") {
      event.preventDefault();
      if (showing) setOpen(false);
      else onLeave?.();
    }
  }

  return (
    <div
      role="search"
      className="relative w-full"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <Search size={15} aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
      <input
        ref={inputRef}
        type="search"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showing}
        aria-controls={listId}
        aria-activedescendant={active && lineId(active)}
        aria-label={tN("navbar.search_placeholder")}
        placeholder={tN("navbar.search_placeholder")}
        autoComplete="off"
        value={query}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(event) => {
          setQuery(event.currentTarget.value);
          setLit(0);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
        className={`peer w-full rounded-full bg-card ps-9 text-foreground shadow-card outline-none transition-shadow duration-150 placeholder:text-subtle-foreground focus:shadow-[0_0_0_1px_var(--ring),0_0_0_4px_color-mix(in_srgb,var(--ring)_15%,transparent)] ${large ? "h-10 pe-3 text-base" : "h-9 pe-14 text-sm"}`}
      />
      {!large && (
        <kbd
          aria-hidden="true"
          className="pointer-events-none absolute end-2.5 top-1/2 -translate-y-1/2 rounded-md bg-muted px-1.5 py-px font-sans text-[11px] font-medium text-muted-foreground peer-focus:hidden"
        >
          {mac ? "⌘K" : "Ctrl K"}
        </kbd>
      )}
      {showing && (
        <div
          id={listId}
          role="listbox"
          aria-label={tN("search.results")}
          aria-busy={!current}
          onMouseDown={(event) => event.preventDefault()}
          className="absolute inset-x-0 top-full z-50 mt-2 max-h-[min(70dvh,34rem)] overflow-y-auto overscroll-contain rounded-2xl bg-card p-1.5 text-start shadow-popover"
        >
          {kinds.map((kind) => (
            <div key={kind.key} role="group" aria-label={kind.label} className={`pb-1 transition-opacity ${current || kind === pages ? "" : "opacity-50"}`}>
              <p aria-hidden="true" className="px-2.5 pb-1 pt-2 text-xs font-medium text-muted-foreground">
                {kind.label}
              </p>
              {kind.lines.map((line) => (
                <a
                  key={line.href}
                  id={lineId(line)}
                  role="option"
                  aria-selected={line === active}
                  tabIndex={-1}
                  href={line.href}
                  onMouseMove={() => openable.includes(line) && setLit(openable.indexOf(line))}
                  className={`flex min-h-11 items-center gap-3 rounded-xl px-2.5 py-1.5 ${line === active ? "bg-foreground/[0.06]" : ""}`}
                >
                  {line.picture}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-foreground">
                      <bdi>{line.title}</bdi>
                    </span>
                    {line.detail && <span className="block truncate text-xs text-muted-foreground">{line.detail}</span>}
                  </span>
                  {line.mark}
                </a>
              ))}
            </div>
          ))}
          <p role="status" className={`flex items-center gap-2 px-2.5 text-sm text-muted-foreground ${current && answer.found && lines.length > 0 ? "sr-only" : "py-2.5"}`}>
            {!current ? (
              <>
                <Loader2 size={14} aria-hidden="true" className="animate-spin" />
                {tN("search.searching")}
              </>
            ) : !answer.found ? (
              tN("search.failed")
            ) : lines.length === 0 ? (
              tN("search.nothing", { typed })
            ) : (
              tN("search.count", { count: lines.length })
            )}
          </p>
        </div>
      )}
    </div>
  );
}
