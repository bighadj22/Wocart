import { useCallback, useEffect, useState } from "react";
import { BellRing, Smartphone, X } from "lucide-react";
import { useIdentity } from "@/features/auth/components/RequireAuth";
import { Alert, Button, Skeleton } from "@/components/ui";
import { SwitchField } from "@/components/ui/switch";
import { useLocale, useT } from "@/i18n/react";
import { ApiError } from "@/lib/api";
import { notify } from "@/lib/notify";
import { PUSH_DEVICES_MAX, PUSH_EVENTS } from "../../../../cod-shared/push/model";
import { chooseEvents, myDevices, removeDevice, sendTest, type MyDevices, type PushDeviceView, type PushEvent } from "./api";
import { currentSubscription, pushSupport, type PushSupport } from "./browser";
import { receiveTest } from "./notices";
import { deviceRings } from "./sound";
import { SoundChoices } from "./SoundChoices";
import { turnOff, turnOn } from "./this-device";

const EVENT_KEYS = {
  "order.created": "notifications_event_created",
  "order.assigned": "notifications_event_assigned",
  "order.callback_due": "notifications_event_callback",
} as const satisfies Record<PushEvent, string>;

const SUPPORT_KEYS = {
  install_first: "notifications_install_first",
  blocked: "notifications_blocked",
  unsupported: "notifications_unsupported",
} as const satisfies Record<Exclude<PushSupport, "ready">, string>;

interface Loaded extends MyDevices {
  support: PushSupport;
  /** This browser's fingerprint, when it holds a subscription. */
  mine: string | null;
}

export function NotificationsCard() {
  const t = useT("profile");
  const locale = useLocale();
  const userId = useIdentity()?.user.id;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tested, setTested] = useState(false);
  const [asking, setAsking] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const [devices, current] = await Promise.all([myDevices(), currentSubscription().catch(() => null)]);
      setLoaded({ ...devices, support: pushSupport(), mine: current?.fingerprint ?? null });
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => void load(), [load]);

  const held = loaded?.devices.find((device) => device.fingerprint === loaded.mine);
  const thisDevice = held?.enabled ? held : undefined;
  const others = loaded?.devices.filter((device) => device !== held) ?? [];

  async function act(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      const limit = error instanceof ApiError && error.code === "PUSH_DEVICE_LIMIT_REACHED";
      notify.error(limit ? t("notifications_limit", { max: PUSH_DEVICES_MAX }) : t(error instanceof ApiError ? "notifications_failed" : "notifications_browser_failed"));
    } finally {
      setBusy(false);
    }
  }

  const start = () =>
    act(async () => {
      if (!userId || !loaded) return;
      setAsking(Notification.permission === "default");
      const device = await turnOn(userId, locale, loaded.publicKey, held?.id);
      setAsking(Notification.permission === "default");
      if (device) notify.success(t("notifications_on"));
      await load();
    });

  const stop = (device: PushDeviceView) =>
    act(async () => {
      await turnOff(device.id);
      setTested(false);
      notify.success(t("notifications_off"));
      await load();
    });

  const forget = (device: PushDeviceView) =>
    act(async () => {
      await removeDevice(device.id);
      await load();
    });

  const test = (device: PushDeviceView) =>
    act(async () => {
      const { sent, ended, tag } = await sendTest(device.id);
      setTested(sent);
      if (sent && deviceRings()) receiveTest(tag);
      if (sent) notify.success(t("notifications_test_sent"));
      else notify.error(t(ended ? "notifications_test_ended" : "notifications_test_failed"));
    });

  const choose = (device: PushDeviceView, event: PushEvent, on: boolean) =>
    act(async () => {
      const events = PUSH_EVENTS.filter((type) => (type === event ? on : device.events.includes(type)));
      const changed = await chooseEvents(device.id, events);
      setLoaded((now) => now && { ...now, devices: now.devices.map((other) => (other.id === changed.id ? changed : other)) });
    });

  return (
    <section id="notifications" aria-labelledby="notifications-title" className="scroll-mt-6 rounded-xl bg-card shadow-card">
      <div className="flex items-start gap-3 border-b border-border px-5 py-4">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-accent-foreground">
          <BellRing size={18} aria-hidden="true" />
        </span>
        <div>
          <h2 id="notifications-title" className="text-sm font-semibold text-foreground">
            {t("notifications_title")}
          </h2>
          <p className="text-xs text-muted-foreground">{t("notifications_subtitle")}</p>
        </div>
      </div>

      <div className="space-y-5 px-5 py-5" aria-busy={busy}>
        {failed ? (
          <Alert role="alert" tone="critical">
            <span className="flex-1">{t("notifications_load_failed")}</span>
            <Button type="button" variant="ghost" size="sm" onClick={() => void load()}>
              {t("notifications_retry")}
            </Button>
          </Alert>
        ) : !loaded ? (
          <Skeleton className="h-10 w-full" />
        ) : thisDevice ? (
          <>
            <div className="space-y-4">
              {PUSH_EVENTS.map((event) => (
                <SwitchField key={event} label={t(EVENT_KEYS[event])} help={t(`${EVENT_KEYS[event]}_help`)} checked={thisDevice.events.includes(event)} disabled={busy} onChange={(on) => void choose(thisDevice, event, on)} />
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="secondary" disabled={busy} onClick={() => void test(thisDevice)}>
                {t("notifications_test")}
              </Button>
              <Button type="button" variant="ghost" disabled={busy} onClick={() => void stop(thisDevice)}>
                {t("notifications_turn_off")}
              </Button>
            </div>
            {tested && (
              <Alert role="status" tone="info">
                {t("notifications_test_unseen")}
              </Alert>
            )}
          </>
        ) : loaded.support === "ready" ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 flex-1 basis-60 text-sm text-muted-foreground">{t("notifications_pitch")}</p>
            <Button type="button" disabled={busy} onClick={() => void start()}>
              {t(busy ? "notifications_turning_on" : "notifications_turn_on")}
            </Button>
            {asking && (
              <Alert role="status" tone="info">
                {t("notifications_asking")}
              </Alert>
            )}
          </div>
        ) : (
          <Alert tone="info">{t(SUPPORT_KEYS[loaded.support])}</Alert>
        )}

        <SoundChoices />

        {others.length > 0 && (
          <div className="space-y-2 border-t border-border pt-4">
            <h3 className="text-xs font-medium text-muted-foreground">{t("notifications_other_devices")}</h3>
            <ul className="space-y-1">
              {others.map((device) => (
                <li key={device.id} className="flex items-center gap-2 text-sm">
                  <Smartphone size={16} aria-hidden="true" className="shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">
                    <bdi>{device.name}</bdi>
                    {!device.enabled && <span className="text-muted-foreground"> · {t("notifications_device_ended")}</span>}
                  </span>
                  <Button type="button" variant="ghost" size="icon" disabled={busy} aria-label={t("notifications_remove", { device: device.name })} onClick={() => void forget(device)}>
                    <X size={16} aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
