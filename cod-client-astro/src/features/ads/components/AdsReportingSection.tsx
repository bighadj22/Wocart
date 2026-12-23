import { useEffect, useState } from "react";
import { AlertTriangle, Check, Coins, Copy, KeyRound, Link2, MoreHorizontal, Plus, RefreshCw } from "lucide-react";
import { Alert, Badge, Button, Card, Dialog, DropdownItem, DropdownMenu, DropdownSeparator, Field, IconButton, Input, SearchInput, useConfirmDialog } from "@/components/ui";
import { canScope, useIdentity } from "@/features/auth/components/RequireAuth";
import { useLocale, useT } from "@/i18n/react";
import { notify } from "@/lib/notify";
import { relativeTime } from "@/lib/relative-time";
import { formatStoreDay, storeDay } from "@/lib/store-time";
import { listRates } from "@/features/finance/api";
import { META_URL_TEMPLATE } from "../../../../../cod-shared/marketing/meta/url-template";
import { DEFAULT_BACKFILL_DAYS } from "../../../../../cod-shared/marketing/model";
import { checkAdsConnection, connectAdsToken, followAdAccount, listAdAccounts, listAdsConnections, listRealCosts, removeAdsConnection, syncAdAccount, updateAdsConnection } from "../api";
import { accountStatusKey, adsError, expiryState, rateNeed, realCostOn, refusalKey, syncState, type SyncState } from "../model";
import type { AdAccount, AdAccountRealCost, AdsConnection } from "../types";
import { formatIn, signOf } from "@/lib/money";
import { RealCostSheet } from "./RealCostSheet";

type Sheet = { mode: "new" } | { mode: "replace" | "rename"; connection: AdsConnection };

const OTHERS_PREVIEW = 5;

/**
 * Ads reporting, the Meta App's second tab: a three-step guide until it is
 * set up, then the followed ad accounts and how current each is, the other
 * accounts the tokens open, the URL parameters every ad needs, and the
 * tokens themselves.
 */
export function AdsReportingSection({ canManage }: { canManage: boolean }) {
  const t = useT("ads");
  const identity = useIdentity();
  const mayReadRates = canScope(identity, "finance:read");
  const mayManageMoney = canScope(identity, "finance:manage");
  const [costs, setCosts] = useState<AdAccountRealCost[] | null>(null);
  const [costSheet, setCostSheet] = useState<AdAccount | null>(null);
  const [connections, setConnections] = useState<AdsConnection[] | null>(null);
  const [accounts, setAccounts] = useState<AdAccount[]>([]);
  const [rated, setRated] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [sheet, setSheet] = useState<Sheet | null>(null);

  async function load() {
    try {
      const [nextConnections, nextAccounts] = await Promise.all([listAdsConnections(), listAdAccounts()]);
      setConnections(nextConnections);
      setAccounts(nextAccounts);
      setFailed(false);
    } catch {
      setFailed(true);
    }
    if (mayReadRates) {
      listRates()
        .then((rates) => setRated([...new Set(rates.map((rate) => rate.currency))]))
        .catch(() => setRated(null));
      listRealCosts()
        .then(setCosts)
        .catch(() => setCosts(null));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  if (failed) return <Alert tone="critical" role="alert">{t("errors.generic")}</Alert>;
  if (connections === null) {
    return (
      <div role="status" aria-busy="true" className="space-y-4">
        <div className="h-24 shimmer rounded-xl" />
        <div className="h-40 shimmer rounded-xl" />
      </div>
    );
  }

  const followed = accounts.filter((a) => a.followed);
  const others = accounts.filter((a) => !a.followed);
  const hasToken = connections.length > 0;
  const setUp = hasToken && followed.length > 0;
  const connect = () => setSheet({ mode: "new" });

  return (
    <div className="space-y-4">
      {!setUp && <SetupSteps hasToken={hasToken} hasFollowed={followed.length > 0} canManage={canManage} onConnect={connect} />}

      {hasToken && (
        <Card title={t("accounts.followed_title")} subtitle={t("accounts.followed_subtitle", { days: DEFAULT_BACKFILL_DAYS })} flush>
          {followed.length === 0 ? (
            <p className="border-t border-border px-4 py-4 text-sm text-muted-foreground">{t("accounts.followed_empty")}</p>
          ) : (
            <ul className="divide-y divide-border border-t border-border">
              {followed.map((account) => (
                <FollowedRow key={account.accountId} account={account} rated={rated} costs={costs} canManage={canManage} onRealCost={() => setCostSheet(account)} onChanged={() => void load()} />
              ))}
            </ul>
          )}
        </Card>
      )}

      {hasToken && others.length > 0 && <OtherAccounts accounts={others} canManage={canManage} onChanged={() => void load()} />}

      {setUp && <TemplateCard />}

      <Card
        title={t("connections.title")}
        flush
        action={
          canManage ? (
            <Button type="button" size="sm" variant={hasToken ? "secondary" : "primary"} onClick={connect}>
              <Plus size={15} aria-hidden="true" />
              {t("connections.connect")}
            </Button>
          ) : undefined
        }
      >
        {connections.length === 0 ? (
          <p className="border-t border-border px-4 py-4 text-sm text-muted-foreground">{t("connections.empty")}</p>
        ) : (
          <ul className="divide-y divide-border border-t border-border">
            {connections.map((connection) => (
              <ConnectionRow key={connection.id} connection={connection} accounts={accounts.filter((a) => a.connectionId === connection.id).length} canManage={canManage} onSheet={setSheet} onChanged={() => void load()} />
            ))}
          </ul>
        )}
      </Card>

      {sheet && <TokenSheet sheet={sheet} onClose={() => setSheet(null)} onDone={() => void load()} />}
      {costSheet && costs !== null && <RealCostSheet account={costSheet} costs={costs} canManage={mayManageMoney} onClose={() => setCostSheet(null)} onChanged={() => void load()} />}
    </div>
  );
}

/** The three steps to a working report, each ticked when done. */
function SetupSteps({ hasToken, hasFollowed, canManage, onConnect }: { hasToken: boolean; hasFollowed: boolean; canManage: boolean; onConnect: () => void }) {
  const t = useT("ads");
  const steps = [
    { key: "token", done: hasToken, action: !hasToken && canManage ? <Button type="button" size="sm" onClick={onConnect}><Plus size={15} aria-hidden="true" />{t("connections.connect")}</Button> : null },
    { key: "follow", done: hasFollowed, action: null },
    { key: "template", done: false, action: hasToken ? <CopyButton /> : null },
  ];
  const current = steps.findIndex((step) => !step.done);
  return (
    <Card title={t("setup.title")} subtitle={t("setup.subtitle")}>
      <ol className="space-y-1">
        {steps.map((step, index) => (
          <li key={step.key} className={`flex flex-wrap items-start gap-3 rounded-lg p-3 sm:flex-nowrap ${index === current ? "bg-subtle" : ""}`}>
            <span
              aria-hidden="true"
              className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold ${step.done ? "bg-[var(--tone-success-text)] text-background" : index === current ? "bg-foreground text-background" : "border border-border text-muted-foreground"}`}
            >
              {step.done ? <Check size={13} /> : index + 1}
            </span>
            <span className="min-w-0 flex-1">
              <span className={`block text-sm font-medium ${step.done ? "text-muted-foreground line-through decoration-muted-foreground/40" : "text-foreground"}`}>{t(`setup.step_${step.key}`)}</span>
              <span className="mt-0.5 block text-sm text-muted-foreground">{t(`setup.step_${step.key}_body`)}</span>
            </span>
            {step.done ? <span className="ms-9 text-xs font-medium text-tone-success-text sm:ms-0">{t("setup.done")}</span> : step.action && <span className="ms-9 sm:ms-0">{step.action}</span>}
          </li>
        ))}
      </ol>
    </Card>
  );
}

function ConnectionRow({ connection, accounts, canManage, onSheet, onChanged }: { connection: AdsConnection; accounts: number; canManage: boolean; onSheet: (sheet: Sheet) => void; onChanged: () => void }) {
  const t = useT("ads");
  const common = useT("common");
  const locale = useLocale();
  const confirm = useConfirmDialog();
  const expiry = expiryState(connection);
  const date = connection.expiresAt ? formatStoreDay(connection.expiresAt.slice(0, 10), locale) : "";
  const type = connection.tokenType === "SYSTEM_USER" || connection.tokenType === "USER" ? connection.tokenType : "unknown";

  async function check() {
    try {
      await checkAdsConnection(connection.id);
      notify.success(t("feedback.checked"));
    } catch (cause) {
      notify.error(adsError(cause, t));
    }
    onChanged();
  }

  async function remove() {
    const ok = await confirm({ title: t("connections.remove_title"), description: t("connections.remove_body"), confirmLabel: t("connections.remove"), tone: "danger" });
    if (!ok) return;
    try {
      await removeAdsConnection(connection.id);
      notify.success(t("feedback.removed"));
    } catch (cause) {
      notify.error(adsError(cause, t));
    }
    onChanged();
  }

  return (
    <li className="flex items-start gap-3 px-4 py-3.5">
      <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-accent-foreground">
        <KeyRound size={16} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-foreground">
            <bdi>{connection.label}</bdi>
          </span>
          <Badge tone={connection.status === "ok" ? "success" : "critical"} size="sm">{t(`connections.status_${connection.status}`)}</Badge>
        </div>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {[t(`connections.type_${type}`), t("accounts.count", { count: accounts }), t(`connections.expiry_${expiry}`, { date })].join(" · ")}
        </p>
        {connection.status === "broken" && connection.errorMessage && <p className="mt-1 text-sm text-destructive" dir="auto">{connection.errorMessage}</p>}
        {(expiry === "soon" || expiry === "later") && connection.tokenType === "USER" && <p className="mt-1 text-xs text-muted-foreground">{t("connections.personal_hint")}</p>}
      </div>
      {canManage && (
        <DropdownMenu trigger={<MoreHorizontal size={16} aria-hidden="true" />} triggerLabel={`${common("table.actions")}: ${connection.label}`} align="end">
          <DropdownItem onClick={() => void check()}>{t("connections.check")}</DropdownItem>
          <DropdownItem onClick={() => onSheet({ mode: "replace", connection })}>{t("connections.replace")}</DropdownItem>
          <DropdownItem onClick={() => onSheet({ mode: "rename", connection })}>{t("connections.rename")}</DropdownItem>
          <DropdownSeparator />
          <DropdownItem danger onClick={() => void remove()}>{t("connections.remove")}</DropdownItem>
        </DropdownMenu>
      )}
    </li>
  );
}

const STATE_DOT: Record<SyncState, string> = {
  up_to_date: "bg-[var(--tone-success-text)]",
  first_sync: "bg-[var(--tone-warning-text)]",
  reading_history: "bg-[var(--tone-warning-text)]",
  waiting: "bg-[var(--tone-warning-text)]",
  retrying: "bg-[var(--tone-warning-text)]",
  refused: "bg-[var(--tone-critical-text)]",
  no_token: "bg-[var(--tone-critical-text)]",
  not_followed: "bg-muted-foreground/50",
};

/** Follows or stops following an account, then reloads. */
function useFollow(account: AdAccount, onChanged: () => void) {
  const t = useT("ads");
  const [busy, setBusy] = useState(false);
  async function run(task: () => Promise<unknown>, success: string) {
    setBusy(true);
    try {
      await task();
      notify.success(success);
    } catch (cause) {
      notify.error(adsError(cause, t));
    } finally {
      setBusy(false);
    }
    onChanged();
  }
  return {
    busy,
    follow: (next: boolean) => run(() => followAdAccount(account.accountId, next), t(next ? "feedback.followed" : "feedback.unfollowed", { name: account.name })),
    sync: () => run(() => syncAdAccount(account.accountId), t("feedback.sync_started")),
  };
}

function FollowedRow({ account, rated, costs, canManage, onRealCost, onChanged }: { account: AdAccount; rated: string[] | null; costs: AdAccountRealCost[] | null; canManage: boolean; onRealCost: () => void; onChanged: () => void }) {
  const t = useT("ads");
  const common = useT("common");
  const locale = useLocale();
  const { busy, follow, sync } = useFollow(account, onChanged);
  const state = syncState(account);
  const realCost = costs === null ? null : realCostOn(costs, account.accountId, storeDay());
  const need = rateNeed(account.currency, rated, realCost !== null);
  const stateText =
    state === "up_to_date"
      ? t("state.up_to_date", { time: relativeTime(account.recentSyncedAt!, locale) })
      : state === "reading_history"
        ? t("state.reading_history", { date: formatStoreDay(account.backfilledFrom ?? account.backfillFrom!, locale) })
        : state === "waiting"
          ? t(account.errorKind === "transient" ? "state.no_answer" : "state.waiting", { time: relativeTime(account.retryAfter!, locale) })
          : t(`state.${state}`);

  return (
    <li className="flex items-start gap-3 px-4 py-3.5">
      <span aria-hidden="true" className={`mt-1.5 size-2 shrink-0 rounded-full ${STATE_DOT[state]}`} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-medium text-foreground">
            <bdi>{account.name}</bdi>
          </span>
          <Badge tone="neutral" size="sm">{account.currency}</Badge>
          {account.accountStatus !== 1 && account.accountStatus !== null && <Badge tone="warning" size="sm">{t(accountStatusKey(account.accountStatus))}</Badge>}
        </div>
        <p className="mt-0.5 text-sm text-muted-foreground">{stateText}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          <span dir="ltr">{account.accountId}</span>
          {account.timezoneName !== "Africa/Algiers" && ` · ${t("accounts.time_zone", { zone: account.timezoneName })}`}
        </p>
        {state === "refused" && (
          <p className="mt-1.5 text-sm text-destructive" dir="auto">
            {t(refusalKey(account.errorKind), { message: account.errorMessage ?? "" })}
          </p>
        )}
        {need !== "none" ? (
          <p className="mt-1.5 flex items-start gap-2 text-sm text-tone-warning-text">
            <AlertTriangle size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
            <span>
              {t(`rate.${need}`, { currency: account.currency })}
              {costs !== null && (
                <button type="button" className="ms-2 font-medium underline underline-offset-2" onClick={onRealCost}>
                  {t("real_cost.set")}
                </button>
              )}
              {need === "set_rate" && (
                <a className="ms-2 font-medium underline underline-offset-2" href="/finance/costs">
                  {t("rate.open")}
                </a>
              )}
            </span>
          </p>
        ) : (
          costs !== null && (
            <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              <Coins size={14} aria-hidden="true" className="shrink-0 text-muted-foreground" />
              <span className={realCost ? "text-foreground" : "text-muted-foreground"}>
                {realCost
                  ? t("real_cost.row", { unit: formatIn(1, account.currency, locale), value: formatIn(realCost.dinarsPerUnit, "DZD", locale, 3), date: formatStoreDay(realCost.validFrom, locale) })
                  : account.currency === "DZD"
                    ? t("real_cost.row_meta_price")
                    : t("real_cost.row_exchange_rate", { currency: signOf(account.currency) })}
              </span>
              <button type="button" className="font-medium text-foreground underline-offset-4 hover:underline" onClick={onRealCost}>
                {realCost ? t("real_cost.change") : t("real_cost.set")}
              </button>
            </p>
          )
        )}
      </div>
      {canManage && (
        <div className="flex shrink-0 items-center gap-1">
          <IconButton type="button" disabled={busy} onClick={() => void sync()} aria-label={`${t("accounts.sync_now")}: ${account.name}`} title={t("accounts.sync_now")}>
            <RefreshCw size={15} aria-hidden="true" className={busy ? "animate-spin" : undefined} />
          </IconButton>
          <DropdownMenu trigger={<MoreHorizontal size={16} aria-hidden="true" />} triggerLabel={`${common("table.actions")}: ${account.name}`} align="end">
            <DropdownItem onClick={() => void sync()}>{t("accounts.sync_now")}</DropdownItem>
            <DropdownSeparator />
            <DropdownItem onClick={() => void follow(false)}>{t("accounts.unfollow")}</DropdownItem>
          </DropdownMenu>
        </div>
      )}
    </li>
  );
}

/** The accounts the tokens open that Wocart does not read: a few, then all, with a search when there are many. */
function OtherAccounts({ accounts, canManage, onChanged }: { accounts: AdAccount[]; canManage: boolean; onChanged: () => void }) {
  const t = useT("ads");
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const needle = query.trim().toLowerCase();
  const matching = needle ? accounts.filter((a) => a.name.toLowerCase().includes(needle) || a.accountId.includes(needle)) : accounts;
  const shown = all || needle ? matching : matching.slice(0, OTHERS_PREVIEW);
  return (
    <Card title={`${t("accounts.others")} · ${accounts.length}`} subtitle={t("accounts.others_subtitle")} flush>
      {accounts.length > OTHERS_PREVIEW && (
        <div className="border-t border-border px-4 py-2.5">
          <SearchInput value={query} onChange={setQuery} placeholder={t("accounts.search")} />
        </div>
      )}
      {shown.length === 0 ? (
        <p className="border-t border-border px-4 py-4 text-sm text-muted-foreground">{t("accounts.no_match")}</p>
      ) : (
        <ul className="divide-y divide-border border-t border-border">
          {shown.map((account) => (
            <OtherRow key={account.accountId} account={account} canManage={canManage} onChanged={onChanged} />
          ))}
        </ul>
      )}
      {!needle && matching.length > OTHERS_PREVIEW && (
        <div className="border-t border-border px-4 py-2">
          <button type="button" onClick={() => setAll((v) => !v)} className="text-sm font-medium text-foreground underline-offset-4 hover:underline">
            {all ? t("accounts.show_less") : `${t("accounts.show_all")} (${matching.length})`}
          </button>
        </div>
      )}
    </Card>
  );
}

function OtherRow({ account, canManage, onChanged }: { account: AdAccount; canManage: boolean; onChanged: () => void }) {
  const t = useT("ads");
  const { busy, follow } = useFollow(account, onChanged);
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="truncate text-sm font-medium text-foreground">
            <bdi>{account.name}</bdi>
          </span>
          <Badge tone="neutral" size="sm">{account.currency}</Badge>
          {account.accountStatus !== 1 && account.accountStatus !== null && <Badge tone="warning" size="sm">{t(accountStatusKey(account.accountStatus))}</Badge>}
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {account.connectionId ? <span dir="ltr">{account.accountId}</span> : t("state.no_token")}
        </p>
      </div>
      {canManage && (
        <Button type="button" size="sm" variant="secondary" disabled={busy || !account.connectionId} onClick={() => void follow(true)} aria-label={t("accounts.follow", { name: account.name })}>
          {t("accounts.follow_button")}
        </Button>
      )}
    </li>
  );
}

function TokenSheet({ sheet, onClose, onDone }: { sheet: Sheet; onClose: () => void; onDone: () => void }) {
  const t = useT("ads");
  const common = useT("common");
  const [label, setLabel] = useState(sheet.mode === "new" ? "" : sheet.connection.label);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needsToken = sheet.mode !== "rename";
  const needsLabel = sheet.mode !== "replace";
  const ready = (!needsToken || token.trim().length > 0) && (!needsLabel || label.trim().length > 0);

  async function save() {
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      if (sheet.mode === "new") {
        const result = await connectAdsToken(label.trim(), token.trim());
        notify.success(t("feedback.connected", { count: result.accounts.filter((a) => a.connectionId === result.connection.id).length }));
      } else if (sheet.mode === "replace") {
        await updateAdsConnection(sheet.connection.id, { token: token.trim() });
        notify.success(t("feedback.replaced"));
      } else {
        await updateAdsConnection(sheet.connection.id, { label: label.trim() });
        notify.success(t("feedback.renamed"));
      }
      onDone();
      onClose();
    } catch (cause) {
      setError(adsError(cause, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={() => !busy && onClose()}
      placement="end"
      title={t(`sheet.title_${sheet.mode}`)}
      icon={<KeyRound size={17} aria-hidden="true" />}
      footer={
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
            {common("cancel")}
          </Button>
          <Button type="button" disabled={busy || !ready} onClick={() => void save()}>
            <Check size={15} aria-hidden="true" />
            {busy ? t("sheet.checking") : t(sheet.mode === "new" ? "sheet.save" : `sheet.save_${sheet.mode}`)}
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        {error && (
          <Alert tone="critical" role="alert">
            {error}
          </Alert>
        )}
        {needsLabel && (
          <Field label={t("sheet.label")} hint={t("sheet.label_hint")}>
            <Input value={label} maxLength={80} onChange={(event) => setLabel(event.currentTarget.value)} placeholder={t("sheet.label_placeholder")} autoFocus={sheet.mode !== "replace"} />
          </Field>
        )}
        {needsToken && (
          <Field label={t("sheet.token")} hint={t("sheet.token_hint")}>
            <Input type="password" value={token} onChange={(event) => setToken(event.currentTarget.value)} dir="ltr" autoComplete="off" spellCheck={false} autoFocus={sheet.mode === "replace"} />
          </Field>
        )}
        {needsToken && (
          <section aria-labelledby="ads-token-how" className="rounded-lg border border-border bg-muted/40 p-3">
            <h3 id="ads-token-how" className="text-sm font-semibold text-foreground">{t("sheet.how_title")}</h3>
            <ol className="mt-2 list-decimal space-y-1 ps-5 text-sm text-muted-foreground">
              {["how_1", "how_2", "how_3", "how_4"].map((key) => (
                <li key={key}>{t(`sheet.${key}`)}</li>
              ))}
            </ol>
          </section>
        )}
      </div>
    </Dialog>
  );
}

function CopyButton() {
  const t = useT("ads");
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(META_URL_TEMPLATE);
      setCopied(true);
      setTimeout(() => setCopied(false), 2_000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Button type="button" variant="secondary" size="sm" onClick={() => void copy()}>
      {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
      {copied ? t("template.copied") : t("template.copy")}
    </Button>
  );
}

function TemplateCard() {
  const t = useT("ads");
  return (
    <Card title={t("template.title")} subtitle={t("template.body")}>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground" dir="ltr" title={META_URL_TEMPLATE}>
          <Link2 size={13} aria-hidden="true" className="me-1.5 inline text-muted-foreground" />
          {META_URL_TEMPLATE}
        </code>
        <CopyButton />
      </div>
    </Card>
  );
}
