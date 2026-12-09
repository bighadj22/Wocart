import { defineComponent } from "@wocart/theme";
import { FIELD, GROUP, HELP, OPTION, SECTION } from "../labels";
import { SCHEME_OF } from "@/theme/appearance";
import { copyOverrides, schemeField, styleField } from "../shared";
import OfferCountdown from "@/theme/components/home/OfferCountdown.astro";

/** A countdown to the end of an offer — every midnight, or a day and time the merchant sets — gone once it ends. */
export const offerCountdown = defineComponent({
  type: "offer-countdown",
  ai: { purpose: "A countdown to the end of an offer, every midnight or at a set day and time, gone once it ends.", instructions: 'Only for an offer the merchant confirmed really ends: countdown "date" with its end in endsOn and endsAt. "midnight" restarts every day, so only for a deal that truly is today only, every day. One already on a page with no such offer behind it: hide it. Never add one to create urgency.' },
  capabilities: { insertable: true, surfaces: ["home", "page", "landing"] },
  component: OfferCountdown,
  label: SECTION.offerCountdown,
  group: GROUP.home,
  placement: "section",
  fields: [
    { key: "productCountdownLabel", kind: "text", label: FIELD.title, contentKey: "productCountdownLabel" },
    {
      key: "countdown",
      kind: "select",
      label: FIELD.countdown,
      options: ["midnight", "date"],
      optionLabels: { midnight: OPTION.midnight, date: OPTION.onDate },
      default: "midnight",
      display: "segmented",
    },
    { key: "endsOn", kind: "text", label: FIELD.endsOn, description: HELP.endsOn, ai: { instructions: "The same date in every language." }, visibleIf: { field: "countdown", equals: "date" } },
    { key: "endsAt", kind: "text", label: FIELD.endsAt, description: HELP.endsAt, ai: { instructions: "The same time in every language." }, visibleIf: { field: "countdown", equals: "date" } },
    schemeField(SCHEME_OF.sand),
    styleField({ spacing: { paddingBlockStart: { base: "s6" }, paddingBlockEnd: { base: "s6" } }, size: { width: { base: "narrow" } } }),
  ],
  load: async ({ context, props }) => ({ content: copyOverrides(context.content, props) }),
  presets: [{ key: "today", label: { ar: "عرض اليوم فقط", fr: "Offre du jour", en: "Today only" }, props: { countdown: "midnight" } }],
});
