import { useState, type ReactNode } from "react";
import { BellRing, ChevronDown, LogOut, Menu, Search, UserRound, X } from "lucide-react";
import { useIdentity } from "@/features/auth/components/RequireAuth";
import { NotificationBell } from "@/features/push/NotificationBell";
import { leaveThisBrowser } from "@/features/push/PushKeeper";
import { GlobalSearch } from "@/features/search/GlobalSearch";
import { authClient } from "@/lib/auth/client";
import { notify } from "@/lib/notify";
import { LOCALES, type Locale } from "@/i18n/config";
import { switchLocale, useLocale, useT } from "@/i18n/react";
import { AppearancePicker } from "@/components/layout/AppearancePicker";
import {
  DropdownItem,
  DropdownLink,
  DropdownMenu,
  DropdownSeparator,
  Initial,
} from "@/components/ui";

/** Who is signed in, and everything about their session: profile, language, appearance, sign-out. */
export function AccountMenu({ align = "end" }: { align?: "start" | "end" }) {
  const identity = useIdentity();
  const tA = useT("auth");
  const tN = useT("navigation");
  const locale = useLocale();
  const [signingOut, setSigningOut] = useState(false);
  const name = identity?.user.name || identity?.user.email || "";
  const languages: Record<Locale, string> = {
    ar: tN("language.arabic"),
    en: tN("language.english"),
    fr: tN("language.french"),
  };

  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await leaveThisBrowser().catch(() => undefined);
      const { error } = await authClient.signOut();
      if (error) {
        notify.error(tA("unexpected_error"));
        return;
      }
      notify.flashSuccess(tA("sign_out_success"));
      window.location.replace("/sign-in");
    } catch {
      notify.error(tA("unexpected_error"));
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <DropdownMenu
      align={align}
      triggerLabel={tN("account.label")}
      triggerClassName="flex h-9 max-w-56 items-center gap-1.5 rounded-full bg-card ps-1 pe-2 text-foreground shadow-card transition-colors hover:bg-subtle aria-expanded:bg-subtle"
      menuClassName="w-72 max-h-[calc(100dvh-5rem)]!"
      trigger={
        <>
          <Initial name={name} photo={identity?.user.image} className="bg-brand text-brand-foreground" />
          <ChevronDown size={14} aria-hidden="true" className="text-muted-foreground" />
        </>
      }
    >
      <div className="px-2 pb-2 pt-1">
        <p className="truncate text-sm font-semibold text-foreground">{identity?.user.name}</p>
        <p className="truncate text-xs text-muted-foreground">{identity?.user.email}</p>
      </div>
      <DropdownSeparator />
      <DropdownLink href="/profile">
        <UserRound aria-hidden="true" />
        {tN("account.profile")}
      </DropdownLink>
      <DropdownLink href="/profile?section=notifications">
        <BellRing aria-hidden="true" />
        {tN("account.notifications")}
      </DropdownLink>
      <DropdownSeparator />
      <p className="px-2 pb-1 pt-0.5 text-xs font-medium text-muted-foreground">{tN("language.label")}</p>
      {LOCALES.map((code) => (
        <DropdownItem key={code} checked={code === locale} onClick={() => switchLocale(code)}>
          <span lang={code}>{languages[code]}</span>
        </DropdownItem>
      ))}
      <DropdownSeparator />
      <p className="px-2 pb-1.5 pt-0.5 text-xs font-medium text-muted-foreground">{tN("theme.label")}</p>
      <div className="px-1 pb-1.5">
        <AppearancePicker />
      </div>
      <DropdownSeparator />
      <DropdownItem onClick={() => void signOut()} disabled={signingOut}>
        <LogOut aria-hidden="true" />
        {tN("account.sign_out")}
      </DropdownItem>
    </DropdownMenu>
  );
}

/** The bar over every page. With `onMenu`, a phone's: the menu, and a search that takes the bar's whole width while it is used. */
export function DashboardTopbar({ onMenu }: { onMenu?: () => void }) {
  const tN = useT("navigation");
  const [searching, setSearching] = useState(false);

  if (searching)
    return (
      <header className="flex h-14 shrink-0 items-center gap-1 px-3">
        <GlobalSearch large onLeave={() => setSearching(false)} />
        <BarButton label={tN("search.close")} onClick={() => setSearching(false)}>
          <X size={20} aria-hidden="true" />
        </BarButton>
      </header>
    );

  return (
    <header className="flex h-14 shrink-0 items-center gap-3 px-3 md:px-4">
      {onMenu ? (
        <>
          <BarButton label={tN("menu.open")} onClick={onMenu}>
            <Menu size={20} aria-hidden="true" />
          </BarButton>
          <BarButton label={tN("search.open")} onClick={() => setSearching(true)}>
            <Search size={19} aria-hidden="true" />
          </BarButton>
        </>
      ) : (
        <div className="flex min-w-0 flex-1 justify-center">
          <div className="w-full max-w-md">
            <GlobalSearch />
          </div>
        </div>
      )}
      <div className={`flex shrink-0 items-center gap-2 ${onMenu ? "ms-auto" : ""}`}>
        <NotificationBell />
        <AccountMenu />
      </div>
    </header>
  );
}

function BarButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} className="grid size-10 shrink-0 place-items-center rounded-full text-foreground transition-colors hover:bg-foreground/[0.06]">
      {children}
    </button>
  );
}
