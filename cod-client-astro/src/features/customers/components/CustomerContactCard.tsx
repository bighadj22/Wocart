import type { ReactNode } from "react";
import { Mail, MapPin, MessageCircle, Phone } from "lucide-react";
import { Card, IconLink } from "@/components/ui";
import { useT } from "@/i18n/react";
import type { Customer } from "@/features/customers/types";
import { useStoreSummary } from "@/features/settings/useStoreSummary";
import { greetingMessage, whatsAppUrl } from "@/lib/whatsapp";

interface CustomerContactCardProps {
  customer: Pick<Customer, "name" | "phone" | "phone2" | "email" | "wilaya" | "commune" | "address">;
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

/** One of the customer's numbers: pressed it calls, and beside it a WhatsApp chat opens with a greeting in the store's language. */
function PhoneLine({ phone, name, main = false }: { phone: string; name: string; main?: boolean }) {
  const t = useT("customers");
  const store = useStoreSummary();
  const chat = whatsAppUrl(phone, store ? greetingMessage(store.lang, { customer: name, store: store.name }) : undefined);
  return (
    <div className="flex items-center gap-1">
      <a href={`tel:${phone}`} dir="ltr" className={`tabular-nums text-link ${main ? "font-semibold" : ""}`} aria-label={t("profile.call", { phone })}>
        {phone}
      </a>
      {chat && (
        <IconLink size="sm" href={chat} target="_blank" rel="noopener noreferrer" aria-label={t("profile.whatsapp", { phone })}>
          <MessageCircle size={15} aria-hidden="true" />
        </IconLink>
      )}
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
          <PhoneLine phone={customer.phone} name={customer.name} main />
          {customer.phone2 && <PhoneLine phone={customer.phone2} name={customer.name} />}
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
