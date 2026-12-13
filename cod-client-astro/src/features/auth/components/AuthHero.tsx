import { useT } from "@/i18n/react";

export function AuthHero() {
  const t = useT("auth");
  return (
    <>
      <p className="max-w-xs text-2xl font-semibold leading-tight text-white">{t("hero_title")}</p>
      <p className="mt-3 max-w-xs text-sm leading-6 text-white/60">{t("hero_lead")}</p>
    </>
  );
}
