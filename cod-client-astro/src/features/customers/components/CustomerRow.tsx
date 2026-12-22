import { Pencil, Trash2 } from "lucide-react";
import { CellEmpty, IconButton, Initial, RowActions, RowTitle, TableCell, TableRow, openRowOnClick } from "@/components/ui";
import { useLocale, useT } from "@/i18n/react";
import { customerCanDelete } from "@/features/customers/model";
import { OftenReturns } from "@/features/customers/components/OftenReturns";
import { wilayaLabel } from "@/lib/places";
import { returnedRateOf } from "../../../../../cod-shared/orders/delivery-record";
import { formatMoney } from "@/features/orders/model";
import type { Customer } from "@/features/customers/types";

interface RowProps {
  customer: Customer;
  canEdit: boolean;
  canDelete: boolean;
  onDelete: (customer: Customer) => void;
}

function profileHref(customer: Customer) {
  return `/customers/${encodeURIComponent(customer.id)}`;
}

/** How many of the customer's finished parcels came back; a dash before one finished. */
function ReturnRate({ customer: { deliveryRecord } }: Pick<RowProps, "customer">) {
  const t = useT("customers");
  const rate = deliveryRecord ? returnedRateOf(deliveryRecord) : null;
  if (!deliveryRecord || rate === null) return <CellEmpty />;
  return <span title={t("returns.record", { returned: deliveryRecord.returned, delivered: deliveryRecord.delivered })}>{rate}%</span>;
}

export function CustomerDesktopRow({ customer, canEdit, canDelete, onDelete }: RowProps) {
  const t = useT("customers");
  const locale = useLocale();
  return (
    <TableRow onClick={openRowOnClick(profileHref(customer))} className="cursor-pointer">
      <TableCell className="max-w-72">
        <div className="flex items-center gap-2">
          <RowTitle href={profileHref(customer)} media={<Initial name={customer.name} />}>
            {customer.name}
          </RowTitle>
          <OftenReturns record={customer.deliveryRecord} />
        </div>
      </TableCell>
      <TableCell className="tabular-nums whitespace-nowrap text-muted-foreground">
        <span dir="ltr">{customer.phone}</span>
      </TableCell>
      <TableCell className="max-w-40 truncate text-muted-foreground">{wilayaLabel(customer.wilayaId, customer.wilaya, locale) || <CellEmpty />}</TableCell>
      <TableCell numeric>{customer.totalOrders}</TableCell>
      <TableCell numeric>{formatMoney(customer.totalSpent, locale)}</TableCell>
      <TableCell numeric>
        <ReturnRate customer={customer} />
      </TableCell>
      <TableCell className="w-px">
        <RowActions>
          {canEdit && (
            <a
              href={`${profileHref(customer)}/edit`}
              aria-label={t("actions.edit")}
              title={t("actions.edit")}
              className="grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
            >
              <Pencil size={15} aria-hidden="true" />
            </a>
          )}
          {canDelete && (
            <IconButton
              type="button"
              aria-label={t("actions.delete")}
              title={t("actions.delete")}
              variant="danger"
              disabled={!customerCanDelete(customer)}
              onClick={() => onDelete(customer)}
            >
              <Trash2 size={15} aria-hidden="true" />
            </IconButton>
          )}
        </RowActions>
      </TableCell>
    </TableRow>
  );
}

export function CustomerMobileCard({ customer }: Pick<RowProps, "customer">) {
  const t = useT("customers");
  const locale = useLocale();
  return (
    <a href={profileHref(customer)} className="flex items-center gap-3 px-4 py-3 transition-colors active:bg-subtle">
      <Initial name={customer.name} className="size-9" />
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-medium text-foreground">{customer.name}</span>
          <OftenReturns record={customer.deliveryRecord} />
        </span>
        <span className="block truncate text-xs tabular-nums text-muted-foreground">
          <span dir="ltr">{customer.phone}</span>
        </span>
      </span>
      <span className="shrink-0 text-end">
        <span className="block text-sm font-medium tabular-nums text-foreground">{formatMoney(customer.totalSpent, locale)}</span>
        <span className="block text-xs text-muted-foreground">{t("orders_count", { count: customer.totalOrders })}</span>
      </span>
    </a>
  );
}
