import { useEffect, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { Button, Input } from "@/components/ui";
import { useT } from "@/i18n/react";
import { MAX_LINE_UNITS } from "../../../../../cod-shared/orders/line-edit";

/** How many of a line's product: one less, one more, or typed freely. A whole number of at least one takes effect; leaving the box empty or invalid puts the quantity back. */
export function LineQuantity({ quantity, product, onChange, className = "" }: { quantity: number; product: string; onChange: (quantity: number) => void; className?: string }) {
  const t = useT("orders");
  const [text, setText] = useState(String(quantity));
  useEffect(() => setText(String(quantity)), [quantity]);
  return (
    <div className={`flex shrink-0 items-center gap-1 [&_input]:w-16 ${className}`}>
      <Button type="button" size="sm" variant="ghost" className="size-8 px-0" aria-label={t("lines_edit.less")} disabled={quantity <= 1} onClick={() => onChange(quantity - 1)}>
        <Minus size={14} />
      </Button>
      <Input
        type="number"
        min="1"
        max={MAX_LINE_UNITS}
        step="1"
        inputMode="numeric"
        aria-label={t("lines_edit.quantity", { product })}
        value={text}
        onChange={(event) => {
          const typed = event.currentTarget.value;
          setText(typed);
          const next = Number(typed);
          if (typed.trim() !== "" && Number.isInteger(next) && next >= 1 && next <= MAX_LINE_UNITS) onChange(next);
        }}
        onBlur={() => setText(String(quantity))}
        className="h-8 text-center"
      />
      <Button type="button" size="sm" variant="ghost" className="size-8 px-0" aria-label={t("lines_edit.more")} disabled={quantity >= MAX_LINE_UNITS} onClick={() => onChange(quantity + 1)}>
        <Plus size={14} />
      </Button>
    </div>
  );
}
