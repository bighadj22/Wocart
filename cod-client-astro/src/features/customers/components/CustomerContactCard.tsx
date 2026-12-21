import type { ReactNode } from "react";
import { Mail, MapPin, Phone } from "lucide-react";
import { Card } from "@/components/ui";
import { useT } from "@/i18n/react";
import type { Customer } from "@/features/customers/types";

interface CustomerContactCardProps {
  customer: Pick<Customer, "phone" | "phone2" | "email" | "wilaya" | "commune" | "address">;
}

function Line({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-accent text-accent-foreground" aria-hidden="true">
        {icon}
      </span>
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <div className="mt-0.5 text-sm">{children}</div>
      </div>
    </div>
  );
}

/** How to reach the customer and where their parcels go, one line each. */
export function CustomerContactCard({ customer }: CustomerContactCardProps) {
  const t = useT("customers");

  return (
    <Card title={t("profile.contact_info")}>
      <div className="divide-y divide-border">
        <Line icon={<Phone size={15} />} label={t("profile.phone")}>
          <a href={`tel:${customer.phone}`} dir="ltr" className="block font-semibold tabular-nums text-link">
            {customer.phone}
          </a>
          {customer.phone2 && (
            <a href={`tel:${customer.phone2}`} dir="ltr" className="mt-0.5 block tabular-nums text-link">
              {customer.phone2}
            </a>
          )}
        </Line>
        {customer.email && (
          <Line icon={<Mail size={15} />} label={t("profile.email")}>
            <a href={`mailto:${customer.email}`} dir="ltr" className="block break-all text-link">
              {customer.email}
            </a>
          </Line>
        )}
        <Line icon={<MapPin size={15} />} label={t("profile.address")}>
          <p className="font-semibold">
            <bdi>{customer.wilaya || "—"}</bdi>
            {customer.commune && (
              <span className="font-normal text-muted-foreground">
                {" · "}
                <bdi>{customer.commune}</bdi>
              </span>
            )}
          </p>
          {customer.address && (
            <p className="mt-0.5 text-muted-foreground">
              <bdi>{customer.address}</bdi>
            </p>
          )}
        </Line>
      </div>
    </Card>
  );
}
