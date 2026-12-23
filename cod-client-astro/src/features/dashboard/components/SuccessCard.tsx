import { ArrowRight } from "lucide-react";
import { InfoTip } from "@/components/ui";
import { Gauge } from "@/components/graphs/Gauge";
import { useT } from "@/i18n/react";
import { stageCount } from "@/features/dashboard/model";
import type { OrderStageCounts } from "@/features/orders/types";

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
        <Gauge percent={deliveryRate} />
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
