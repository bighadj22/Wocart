import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { useLocale, useT } from "@/i18n/react";
import { Card } from "@/components/ui";
import { callNumbers } from "@/features/orders/model";
import type { StatusHistoryItem } from "@/features/orders/types";

/** The order's processing as it happened: who confirmed, prepared or cancelled it, and when — each call without an answer by its number. */
export function OrderProgressCard({ history, calls, action }: { history: StatusHistoryItem[]; calls: number; action?: ReactNode }) {
  const t = useT("orders");
  const locale = useLocale();
  const steps = [...history].sort((left, right) => right.timestamp.localeCompare(left.timestamp));
  const numbers = callNumbers(history, calls);
  const label = (step: StatusHistoryItem) => {
    const call = numbers.get(step.id);
    return call === undefined ? t(`status.${step.status}`) : t("calls.no_answer", { call });
  };
  return (
    <Card title={t("progress.title")} action={action}>
      {steps.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("progress.none")}</p>
      ) : (
        <ol>
          {steps.map((step, index) => (
            <li key={step.id} className="relative flex items-start gap-3 pb-4 last:pb-0">
              {index < steps.length - 1 && <span className="absolute start-2.5 top-6 bottom-0 w-px -translate-x-1/2 bg-border rtl:translate-x-1/2" aria-hidden="true" />}
              <span className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full ${index === 0 ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>
                <Check size={12} />
              </span>
              <div className="min-w-0">
                <p className={`text-sm ${index === 0 ? "font-semibold" : "font-medium"}`}>{label(step)}</p>
                <p className="text-xs text-muted-foreground">
                  {new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(step.timestamp))}
                  {step.byName ? ` · ${step.byName}` : ""}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
