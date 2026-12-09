import { defineComponent } from "@wocart/theme";
import { SCHEME_OF } from "@/theme/appearance";
import { BLOCK, FIELD, GROUP, SECTION } from "../labels";
import { LINK_AI, schemeField } from "../shared";
import AnnouncementBar from "@/theme/components/header/AnnouncementBar.astro";
import Announcement from "@/theme/components/header/Announcement.astro";

/** One line of the bar: a message, and where it leads when it leads somewhere. */
export const announcement = defineComponent({
  type: "announcement",
  ai: { purpose: "One message of the announcement bar, optionally a link.", instructions: "One line under 60 characters: an offer, delivery news or a promise." },
  capabilities: { surfaces: ["area:header"] },
  component: Announcement,
  label: BLOCK.announcement,
  group: GROUP.header,
  placement: "block",
  fields: [
    { key: "text", kind: "text", label: FIELD.text, contentKey: "announcementText" },
    { key: "link", kind: "url", label: FIELD.link, ai: LINK_AI },
  ],
});

/** The band over the header: one message at a time, turning when there are several. */
export const announcementBar = defineComponent({
  type: "announcement-bar",
  ai: { purpose: "The thin band above the header on every page, showing one announcement at a time.", instructions: "One to three announcement blocks; news that matters on every page." },
  component: AnnouncementBar,
  label: SECTION.announcementBar,
  group: GROUP.header,
  placement: "section",
  slots: [{ name: "default", allow: ["announcement"], max: 5 }],
  fields: [
    schemeField(SCHEME_OF.night),
    { key: "autoplay", kind: "boolean", label: FIELD.autoplay, default: true },
  ],
  capabilities: { surfaces: ["area:header"] },
  presets: [{ key: "default", label: SECTION.announcementBar, slots: { default: [{ type: "announcement" }] } }],
});
