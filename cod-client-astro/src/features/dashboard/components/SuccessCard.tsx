import { ArrowRight } from "lucide-react";
import { InfoTip } from "@/components/ui";
import { useId } from "react";
import { useT } from "@/i18n/react";
import { stageCount } from "@/features/dashboard/model";
import type { OrderStageCounts } from "@/features/orders/types";

const TICKS = 31;
const MIDDLE = { x: 120, y: 125 };
const at = (share: number, radius: number) => ({ x: MIDDLE.x - radius * Math.cos(share * Math.PI), y: MIDDLE.y - radius * Math.sin(share * Math.PI) });
const TRACK = "M30 125A90 90 0 0 1 210 125";

function Gauge({ percent }: { percent: number | null }) {
  const id = useId();
  const share = (percent ?? 0) / 100;
  const knob = at(share, 90);
  return (
    <svg viewBox="0 0 240 138" aria-hidden="true" className="block h-auto w-full overflow-visible">
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="30" x2="210" y1="0" y2="0">
          <stop offset="0" stopColor="var(--tile-4)" />
          <stop offset="0.5" stopColor="var(--tile-3)" />
          <stop offset="1" stopColor="var(--tile-2)" />
        </linearGradient>
      </defs>
      {Array.from({ length: TICKS }, (_, index) => {
        const part = index / (TICKS - 1);
        const [from, to] = [at(part, 104), at(part, index % 5 === 0 ? 114 : 109)];
        return <line key={index} x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="var(--foreground)" strokeOpacity={percent !== null && part <= share ? 0.9 : 0.24} strokeWidth="2" strokeLinecap="round" />;
      })}
      <path d={TRACK} fill="none" stroke="var(--subtle)" strokeWidth="16" strokeLinecap="round" />
      {share > 0 && <path d={TRACK} pathLength={1} strokeDasharray={`${share} 1`} fill="none" stroke={`url(#${id})`} strokeWidth="16" strokeLinecap="round" className="cf-graph-line" />}
      {percent !== null && (
        <>
          <circle cx={knob.x} cy={knob.y} r="10" fill="var(--dock)" stroke="var(--foreground)" strokeWidth="3" />
          <circle cx={knob.x} cy={knob.y} r="4" fill="var(--foreground)" />
        </>
      )}
    </svg>
  );
}

/** Of every parcel whose delivery ended, the share delivered. */
export function SuccessCard({ counts, href }: { counts: OrderStageCounts; href?: string }) {
  const t = useT("dashboard");
  const { deliveryRate } = counts;
  return (
    <section className="cf-dock cf-dock-fixed flex h-full flex-col rounded-xl p-5">
      <h2 className="flex items-center justify-center gap-1.5 text-[15px] font-semibold">
        <span>{t("stats.delivery_success")}</span>
        <InfoTip>{t("stats.help")}</InfoTip>
      </h2>
      <div className="grid flex-1 content-center py-5">
        <div dir="ltr" className="relative mx-auto w-full max-w-[280px]">
          <Gauge percent={deliveryRate} />
          <p className="absolute inset-x-0 bottom-0 text-center text-[36px] font-semibold leading-none tabular-nums tracking-[-0.035em]">{deliveryRate === null ? "—" : `${deliveryRate}%`}</p>
        </div>
        <p className="mt-4 text-center text-sm text-muted-foreground">
          {deliveryRate === null ? t("stats.none") : `${t("stats.delivered_count", { count: stageCount(counts, "delivered") })} · ${t("stats.returned_count", { count: stageCount(counts, "returned") })}`}
        </p>
      </div>
      {href && (
        <a href={href} className="inline-flex min-h-6 items-center gap-1.5 self-center text-[13px] font-medium underline decoration-dashed decoration-[color-mix(in_srgb,currentColor_45%,transparent)] underline-offset-[5px] transition-colors hover:decoration-current">
          {t("stats.see")}
          <ArrowRight size={14} aria-hidden="true" className="rtl:rotate-180" />
        </a>
      )}
    </section>
  );
}
