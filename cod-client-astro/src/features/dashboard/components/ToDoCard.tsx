import type { LucideIcon } from "lucide-react";
import { AlertTriangle, Boxes, CheckCircle2, ChevronRight, PackageCheck, PackageX, PhoneCall, PhoneOutgoing, ShoppingCart, Star, Truck } from "lucide-react";
import { Card } from "@/components/ui";
import { useT } from "@/i18n/react";
import type { Task, TaskKey } from "@/features/dashboard/model";

const CRITICAL = "bg-[var(--tone-critical-bg)] text-[var(--tone-critical-text)]";
const WARNING = "bg-[var(--tone-warning-bg)] text-[var(--tone-warning-text)]";
const PLAIN = "bg-muted text-foreground";

const LOOKS: Record<TaskKey, { icon: LucideIcon; tone: string }> = {
  attention: { icon: AlertTriangle, tone: CRITICAL },
  callbacks: { icon: PhoneOutgoing, tone: WARNING },
  to_confirm: { icon: PhoneCall, tone: PLAIN },
  to_prepare: { icon: PackageCheck, tone: PLAIN },
  to_ship: { icon: Truck, tone: PLAIN },
  stock_out: { icon: PackageX, tone: CRITICAL },
  stock_low: { icon: Boxes, tone: WARNING },
  checkouts: { icon: ShoppingCart, tone: PLAIN },
  reviews: { icon: Star, tone: PLAIN },
};

/** What waits for the member today, each leading to the list that holds it. */
export function ToDoCard({ tasks }: { tasks: Task[] }) {
  const t = useT("dashboard");
  return (
    <Card title={t("to_do.title")}>
      {tasks.length === 0 ? (
        <p className="flex items-center gap-2.5 text-sm text-muted-foreground">
          <CheckCircle2 size={18} aria-hidden="true" className="shrink-0 text-[var(--tone-success-text)]" />
          {t("to_do.clear")}
        </p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {tasks.map(({ key, count, href }) => {
            const { icon: Icon, tone } = LOOKS[key];
            return (
              <li key={key}>
                <a href={href} className="flex min-h-14 items-center gap-3 rounded-full bg-subtle py-1.5 pe-4 ps-2 text-sm shadow-[inset_0_0_0_1px_var(--border)] transition-colors hover:bg-muted">
                  <span aria-hidden="true" className={`grid size-10 shrink-0 place-items-center rounded-full ${tone}`}>
                    <Icon size={17} />
                  </span>
                  <span className="min-w-0 flex-1 font-medium text-foreground">{t(`to_do.${key}`, { count })}</span>
                  <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-muted-foreground rtl:rotate-180" />
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
