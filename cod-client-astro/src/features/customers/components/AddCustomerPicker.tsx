import { SearchPicker, type PickerOption } from "@/components/ui";
import { listCustomers, type CustomerListParams } from "@/features/customers/api";

const SHOWN = 20;

/** Finds a customer by name, phone or email among those still outside a group or a tag, and adds the one pressed. */
export function AddCustomerPicker({ outside, onAdd, label, emptyLabel, disabled }: { outside: Pick<CustomerListParams, "exceptGroupId" | "exceptTagId">; onAdd: (customerId: string) => void; label: string; emptyLabel: string; disabled?: boolean }) {
  async function search(query: string): Promise<PickerOption[]> {
    const { data } = await listCustomers({ ...outside, search: query, limit: SHOWN });
    return data.map(({ id, name, phone }) => ({ id, label: name, detail: phone }));
  }
  return <SearchPicker value={null} onChange={(customer) => customer && onAdd(customer.id)} search={search} placeholder={label} emptyLabel={emptyLabel} disabled={disabled} />;
}
