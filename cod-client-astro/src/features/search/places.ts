import { BellRing, KeyRound, Palette, Plus, UserRound, type LucideIcon } from "lucide-react";
import { canScope, useIdentity } from "@/features/auth/components/RequireAuth";
import { SETTINGS_CATEGORIES } from "@/features/settings/model";
import { useNavSections } from "@/components/layout/nav";
import { useT } from "@/i18n/react";

/** Somewhere in the dashboard a member can go, or start something new. */
export interface Place {
  href: string;
  label: string;
  /** The page it is part of: "Settings" for its Languages section. */
  within?: string;
  icon: LucideIcon;
}

const PLACES_SHOWN = 4;

/** Words as they are compared: no capitals, no accents, no Arabic vowel marks, one form of alef (its hamza is a mark too), ya and ta marbuta. */
export function plain(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f\u064b-\u065f\u0670]/g, "")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .toLowerCase();
}

/** The Arabic article left out, so "طلبات" finds "الطلبات". */
const wordsOf = (text: string) =>
  plain(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .flatMap((word) => (word.startsWith("ال") && word.length > 4 ? [word, word.slice(2)] : [word]));

/** The places whose name has a word starting with each word typed, their own name before the page they are part of. */
export function findPlaces(places: readonly Place[], typed: string): Place[] {
  const asked = plain(typed).split(/\s+/).filter(Boolean);
  if (asked.length === 0) return [];
  const names = (text: string) => {
    const words = wordsOf(text);
    return asked.every((one) => words.some((word) => word.startsWith(one)));
  };
  const own = places.filter((place) => names(place.label));
  const within = places.filter((place) => !own.includes(place) && place.within && names(`${place.within} ${place.label}`));
  return [...own, ...within].slice(0, PLACES_SHOWN);
}

/** Every page of the navigation the member may open, what they may create, and the sections of their profile and the settings. */
export function usePlaces(): Place[] {
  const identity = useIdentity();
  const tN = useT("navigation");
  const tS = useT("settings");
  const tP = useT("profile");
  const pages = useNavSections().flatMap((section) =>
    section.items.flatMap((item): Place[] =>
      item.kind === "leaf"
        ? [{ href: item.href, label: item.label, icon: item.icon }]
        : [...(item.href ? [{ href: item.href, label: item.label, icon: item.icon }] : []), ...item.children.map((child) => ({ href: child.href, label: child.label, within: item.label, icon: child.icon }))],
    ),
  );
  const create = (
    [
      ["orders:create", "/orders/new", "search.new_order"],
      ["products:create", "/products/new", "search.new_product"],
      ["customers:create", "/customers/new", "search.new_customer"],
    ] as const
  ).flatMap(([scope, href, label]): Place[] => (canScope(identity, scope) ? [{ href, label: tN(label), icon: Plus }] : []));
  const settings =
    identity?.role === "admin" ? SETTINGS_CATEGORIES.map((category): Place => ({ href: `/settings?section=${category.id}`, label: tS(`store.${category.labelKey}`), within: tN("sidebar.settings"), icon: category.icon })) : [];
  const profile: Place[] = [
    { href: "/profile", label: tN("account.profile"), icon: UserRound },
    { href: "/profile?section=notifications", label: tP("notifications_title"), within: tN("account.profile"), icon: BellRing },
    { href: "/profile?section=password", label: tP("security_title"), within: tN("account.profile"), icon: KeyRound },
    { href: "/profile?section=appearance", label: tN("theme.label"), within: tN("account.profile"), icon: Palette },
  ];
  return [...pages, ...create, ...settings, ...profile];
}
