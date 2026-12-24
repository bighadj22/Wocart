import { useEffect, useMemo, useState, type FormEvent } from "react";
import { ApiError, useExtension, type PanelProps } from "wocart:dashboard";
import { Alert, Badge, Button, Field, Input, Skeleton, makeT, notify } from "wocart:dashboard/ui";
import { messages } from "./messages";
import type { Entry } from "./passport";

interface Points {
  points: number;
  earlier: number;
  entries: Entry[];
}
interface Shown extends Points {
  reward: string;
  rewardPoints: number;
}

const signed = (points: number) => (points > 0 ? `+${points}` : String(points));

/** A customer's points on their own page: how many, what changed them, and giving or using some. */
export default function CustomerPoints({ id }: PanelProps) {
  const { api, can, locale } = useExtension();
  const t = useMemo(() => makeT(messages[locale], messages.en, locale), [locale]);
  const [shown, setShown] = useState<Shown | null>(null);
  const [failed, setFailed] = useState(false);
  const [entry, setEntry] = useState<{ id: string; kind: "given" | "used"; points: string; note: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const path = `/api/ext/loyalty/customers/${encodeURIComponent(id ?? "")}`;

  useEffect(() => {
    let alive = true;
    api<Shown>(path).then((points) => alive && setShown(points), () => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [api, path]);

  if (failed) return <Alert tone="critical">{t("failed")}</Alert>;
  if (!shown) return <Skeleton className="h-16 w-full" />;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!entry) return;
    setBusy(true);
    setProblem(null);
    try {
      const points = await api<Points>(`${path}/entries`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...entry, points: Number(entry.points) }) });
      setShown({ ...shown, ...points });
      notify.success(t(entry.kind));
      setEntry(null);
    } catch (error) {
      setProblem(error instanceof ApiError && error.code && error.code in messages.en ? error.code : "failed");
    } finally {
      setBusy(false);
    }
  };
  const start = (kind: "given" | "used") => () => {
    setProblem(null);
    setEntry({ id: crypto.randomUUID(), kind, points: kind === "used" && shown.points >= shown.rewardPoints ? String(shown.rewardPoints) : "", note: "" });
  };

  return (
    <div className="space-y-3" data-loyalty-points={shown.points}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xl font-semibold text-foreground tabular-nums">{t("count", { count: shown.points })}</p>
        {shown.reward && shown.points >= shown.rewardPoints && <Badge tone="success">{t("ready", { reward: shown.reward })}</Badge>}
      </div>
      {can("loyalty:manage") &&
        (entry ? (
          <form onSubmit={save} className="space-y-3 rounded-lg border border-border p-3">
            {problem && <Alert tone="critical" role="alert">{t(problem)}</Alert>}
            <Field label={t("how_many")}>
              <Input type="number" inputMode="numeric" min={1} step={1} required autoFocus value={entry.points} onChange={(event) => setEntry({ ...entry, points: event.target.value })} />
            </Field>
            <Field label={t("note")}>
              <Input value={entry.note} maxLength={200} onChange={(event) => setEntry({ ...entry, note: event.target.value })} />
            </Field>
            <div className="flex gap-2">
              <Button type="submit" size="sm" disabled={busy}>{t(entry.kind === "used" ? "use" : "give")}</Button>
              <Button variant="ghost" size="sm" onClick={() => setEntry(null)}>{t("cancel")}</Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={start("given")}>{t("give")}</Button>
            {shown.points > 0 && <Button variant="secondary" size="sm" onClick={start("used")}>{t("use")}</Button>}
          </div>
        ))}
      {shown.entries.length > 0 && (
        <ul className="divide-y divide-border text-sm">
          {shown.entries.slice(0, 8).map((line) => (
            <li key={line.id} className="flex items-start justify-between gap-3 py-2">
              <span className="min-w-0">
                <span className="block text-foreground">{t(`kind_${line.kind}`, { order: line.order ?? "", by: line.by ?? "" })}</span>
                {line.note && <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">{line.note}</span>}
              </span>
              <span dir="ltr" className="shrink-0 font-medium tabular-nums text-foreground">{signed(line.points)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
