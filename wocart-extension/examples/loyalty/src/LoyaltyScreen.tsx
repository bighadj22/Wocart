import { useEffect, useMemo, useState } from "react";
import { Gift } from "lucide-react";
import { useExtension } from "wocart:dashboard";
import { Alert, Button, CellEmpty, Card, EmptyState, PageHeader, RowTitle, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableSkeleton, makeT } from "wocart:dashboard/ui";
import { messages } from "./messages";

interface Customer {
  id: string;
  points: number;
  name: string | null;
  phone: string | null;
}

export default function LoyaltyScreen() {
  const { api, locale } = useExtension();
  const t = useMemo(() => makeT(messages[locale], messages.en, locale), [locale]);
  const [customers, setCustomers] = useState<Customer[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const load = async (after: string | null) => {
    try {
      const page = await api<{ customers: Customer[]; cursor: string | null }>(`/api/ext/loyalty/customers${after ? `?cursor=${encodeURIComponent(after)}` : ""}`);
      setCustomers((shown) => [...(after && shown ? shown : []), ...page.customers]);
      setCursor(page.cursor);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };
  useEffect(() => void load(null), []);

  return (
    <div className="mx-auto max-w-[1144px] space-y-5 px-4 pt-5 pb-10 sm:px-8 sm:pt-8" data-extension-loyalty="">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      {failed && <Alert tone="critical" role="alert">{t("failed")}</Alert>}
      <Card flush>
        {customers === null ? (
          !failed && <TableSkeleton rows={6} columns={3} />
        ) : customers.length === 0 ? (
          <EmptyState icon={<Gift size={20} aria-hidden="true" />} title={t("empty")} description={t("empty_hint")} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("customer")}</TableHead>
                <TableHead>{t("phone")}</TableHead>
                <TableHead numeric>{t("points")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {customers.map((customer) => (
                <TableRow key={customer.id}>
                  <TableCell>
                    <RowTitle href={customer.name ? `/customers/${encodeURIComponent(customer.id)}` : undefined}>{customer.name ?? t("gone")}</RowTitle>
                  </TableCell>
                  <TableCell>{customer.phone ? <span dir="ltr">{customer.phone}</span> : <CellEmpty />}</TableCell>
                  <TableCell numeric>{customer.points}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
      {cursor && <Button variant="secondary" onClick={() => void load(cursor)}>{t("more")}</Button>}
    </div>
  );
}
