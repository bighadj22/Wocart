import { X } from "lucide-react";
import { useLocale, useT } from "@/i18n/react";
import { showCard, type Card } from "@/lib/notify";
import { relativeTime } from "@/lib/relative-time";
import { noticeLook, type Notice } from "./notice-look";

const SHOWN_MS = 7000;

/** Shows a notification over the page, the way a computer shows its own; returns how to take it down. */
export function popUp(notice: Notice): () => void {
  return showCard(notice.id, (card) => <NotificationPopup notice={notice} card={card} />, SHOWN_MS);
}

function NotificationPopup({ notice, card: { leaving, close } }: { notice: Notice; card: Card }) {
  const t = useT("navigation");
  const locale = useLocale();
  const { title, detail, href } = noticeLook(notice, t, locale);
  return (
    <div
      role="status"
      className={`group relative w-[min(22.5rem,calc(100vw-2rem))] rounded-[20px] bg-card shadow-xl ring-1 ring-foreground/10 transition-[opacity,transform] duration-200 motion-reduce:transition-none ${leaving ? "translate-x-6 opacity-0 rtl:-translate-x-6" : "animate-notice motion-reduce:animate-fade"}`}
    >
      <a href={href} onClick={close} className="flex items-center gap-3 rounded-[20px] p-3 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <img src="/icons/icon-192.png" alt="" width="40" height="40" className="size-10 shrink-0 rounded-[10px]" />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate text-sm font-semibold text-foreground">{title}</span>
            <span className="shrink-0 text-xs text-muted-foreground">{relativeTime(notice.occurredAt, locale)}</span>
          </span>
          <span className="line-clamp-2 text-sm text-muted-foreground">{detail}</span>
        </span>
      </a>
      <button
        type="button"
        aria-label={t("bell.close")}
        onClick={close}
        className="absolute -start-2 -top-2 grid size-6 place-items-center rounded-full bg-card text-muted-foreground opacity-0 shadow-md ring-1 ring-foreground/10 transition-opacity hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring group-hover:opacity-100 pointer-coarse:size-8 pointer-coarse:opacity-100"
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}
