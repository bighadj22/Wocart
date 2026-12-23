import { useRef } from "react";
import { SearchPicker, type PickerOption } from "./search-picker";

/** A `SearchPicker` for a caller that needs the record chosen, not only its id. */
export function RecordPicker<Row>({
  value,
  onChange,
  search,
  option,
  ...rest
}: {
  value: Row | null;
  onChange: (row: Row | null) => void;
  search: (query: string) => Promise<Row[]>;
  /** How a record reads in the list. */
  option: (row: Row) => PickerOption;
  placeholder: string;
  emptyLabel: string;
  "aria-label"?: string;
  disabled?: boolean;
}) {
  const found = useRef<Row[]>([]);
  return (
    <SearchPicker
      {...rest}
      value={value && option(value)}
      onChange={(chosen) => onChange(chosen ? (found.current.find((row) => option(row).id === chosen.id) ?? null) : null)}
      search={async (query) => (found.current = await search(query)).map(option)}
    />
  );
}
