import { useEffect, useMemo, useState } from "react";
import { ApiError, useExtension } from "wocart:dashboard";
import { Alert, Button, Card, LinkButton, PageHeader, Skeleton, makeT } from "wocart:dashboard/ui";
import { messages } from "./messages";

type Outcome = { lines: number } | { problem: string };

export default function SheetsScreen() {
  const { api, locale } = useExtension();
  const t = useMemo(() => makeT(messages[locale], messages.en, locale), [locale]);
  const [status, setStatus] = useState<{ waiting: number; link: string | null } | null>(null);
  const [failed, setFailed] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    api<{ waiting: number; link: string | null }>("/api/ext/sheets-orders/status").then(setStatus, () => setFailed(true));
  }, [api]);

  const check = async () => {
    setChecking(true);
    try {
      setOutcome(await api<{ lines: number }>("/api/ext/sheets-orders/check", { method: "POST" }));
    } catch (error) {
      setOutcome({ problem: error instanceof ApiError && error.code && error.code in messages.en ? error.code : "failed" });
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1144px] space-y-5 px-4 pt-5 pb-10 sm:px-8 sm:pt-8" data-extension-sheets-orders="">
      <PageHeader title={t("title")} subtitle={t("subtitle")} actions={<LinkButton href="/apps/extensions/sheets-orders" variant="secondary">{t("settings")}</LinkButton>} />
      {failed && <Alert tone="critical" role="alert">{t("failed")}</Alert>}
      {status === null ? (
        !failed && <Skeleton className="h-32 w-full" />
      ) : (
        <Card>
          <dl className="grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-sm text-muted-foreground">{t("waiting")}</dt>
              <dd className="mt-1 text-2xl font-semibold text-foreground tabular-nums">{status.waiting}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">{t("file")}</dt>
              <dd className="mt-1 text-sm text-foreground">
                {status.link ? <a href={status.link} target="_blank" rel="noopener noreferrer" className="font-medium text-link underline underline-offset-4">{t("open")}</a> : t("none")}
              </dd>
            </div>
          </dl>
          <div className="mt-5 space-y-3 border-t border-border pt-4">
            {outcome && ("problem" in outcome ? <Alert tone="warning" role="alert">{t(outcome.problem)}</Alert> : <Alert tone="success" role="status">{`${t("works")} ${t("works_note", { count: outcome.lines })}`}</Alert>)}
            <Button variant="secondary" disabled={checking} onClick={() => void check()}>{t("check")}</Button>
            <p className="text-xs text-muted-foreground">{t("keep")}</p>
          </div>
        </Card>
      )}
    </div>
  );
}
