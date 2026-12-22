import { useEffect } from "react";
import { useIdentity } from "@/features/auth/components/RequireAuth";
import { useLocale } from "@/i18n/react";

/** Loaded only in a browser that takes notifications: nobody else pays for it. */
const inThisBrowser = async () => {
  try {
    return localStorage.getItem("push-device") ? await import("./this-device") : null;
  } catch {
    return null;
  }
};

/** Keeps this browser and the store agreed on its notifications while the member works. Shows nothing. */
export function PushKeeper() {
  const userId = useIdentity()?.user.id;
  const locale = useLocale();
  useEffect(() => {
    if (!userId) return;
    inThisBrowser()
      .then((device) => device?.keepAgreed(userId, locale))
      .catch(() => undefined);
  }, [userId, locale]);
  return null;
}

export async function leaveThisBrowser(): Promise<void> {
  await (await inThisBrowser())?.forgetOnSignOut();
}
