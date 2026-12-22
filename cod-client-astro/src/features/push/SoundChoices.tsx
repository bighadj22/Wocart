import { useRef, useState, type ChangeEvent } from "react";
import { Play } from "lucide-react";
import { Button, Select } from "@/components/ui";
import { SwitchField } from "@/components/ui/switch";
import { useT } from "@/i18n/react";
import { notify } from "@/lib/notify";
import { PUSH_EVENTS, type PushEvent } from "../../../../cod-shared/push/model";
import { OWN_MAX_SECONDS, SOUNDS, choiceOf, chooseSound, keepOwnSound, type Sound } from "./sounds";
import { deviceRings, playSound, setSound, soundIsOn } from "./sound";

const EVENT_KEYS = {
  "order.created": "notifications_event_created",
  "order.assigned": "notifications_event_assigned",
  "order.callback_due": "notifications_event_callback",
} as const satisfies Record<PushEvent, string>;

const SOUND_KEYS = { money: "sounds_money", pop: "sounds_pop", phone: "sounds_phone", bell: "sounds_bell" } as const satisfies Record<(typeof SOUNDS)[number], string>;

const FROM_FILE = "file";

/** The sound of each notification while the dashboard is open, in this browser. */
export function SoundChoices() {
  const t = useT("profile");
  const [on, setOn] = useState(soundIsOn);
  if (deviceRings()) return <p className="border-t border-border pt-5 text-sm text-muted-foreground">{t("sounds_device")}</p>;
  return (
    <div className="space-y-4 border-t border-border pt-5">
      <SwitchField
        label={t("sounds_title")}
        help={t("sounds_help")}
        checked={on}
        onChange={(next) => {
          setSound(next);
          setOn(next);
        }}
      />
      {on && PUSH_EVENTS.map((event) => <SoundChoice key={event} event={event} />)}
    </div>
  );
}

function SoundChoice({ event }: { event: PushEvent }) {
  const t = useT("profile");
  const [choice, setChoice] = useState(() => choiceOf(event));
  const [reading, setReading] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const name = t(EVENT_KEYS[event]);

  async function hear() {
    if (!(await playSound(event))) notify.error(t("sounds_not_played"));
  }

  function choose({ currentTarget: { value } }: ChangeEvent<HTMLSelectElement>) {
    if (value === FROM_FILE) {
      file.current?.click();
      return;
    }
    chooseSound(event, value as Sound);
    setChoice(choiceOf(event));
    if (value !== "none") void hear();
  }

  async function keep({ currentTarget }: ChangeEvent<HTMLInputElement>) {
    const chosen = currentTarget.files?.[0];
    currentTarget.value = "";
    if (!chosen) return;
    setReading(true);
    const outcome = await keepOwnSound(event, chosen).catch(() => "not_kept" as const);
    setReading(false);
    if (outcome === "kept") {
      setChoice(choiceOf(event));
      await hear();
    } else if (outcome === "too_long") notify.error(t("sounds_too_long", { seconds: OWN_MAX_SECONDS }));
    else notify.error(t(outcome === "unreadable" ? "sounds_unreadable" : "sounds_not_kept"));
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <span className="text-sm text-foreground">{name}</span>
      <div className="flex min-w-0 flex-1 basis-56 items-center justify-end gap-2">
        <Select value={choice.sound} disabled={reading} aria-label={t("sounds_of", { notification: name })} wrapperClassName="w-full max-w-56 min-w-0" onChange={choose}>
          {SOUNDS.map((sound) => (
            <option key={sound} value={sound}>
              {t(SOUND_KEYS[sound])}
            </option>
          ))}
          {choice.own && <option value="own">{choice.own.name}</option>}
          <option value={FROM_FILE}>{t("sounds_from_file")}</option>
          <option value="none">{t("sounds_none")}</option>
        </Select>
        <Button type="button" variant="ghost" size="icon" disabled={reading || choice.sound === "none"} aria-label={t("sounds_hear", { notification: name })} onClick={() => void hear()}>
          <Play size={16} aria-hidden="true" />
        </Button>
        <input ref={file} type="file" accept="audio/*" hidden tabIndex={-1} aria-hidden="true" onChange={(changed) => void keep(changed)} />
      </div>
    </div>
  );
}
