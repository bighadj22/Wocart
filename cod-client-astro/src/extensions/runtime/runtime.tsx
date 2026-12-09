/**
 * What the platform gives an extension's screen (experimental): the member's
 * language, their permissions and the store's API with their sign-in. The
 * page the build makes mounts the screen inside `ExtensionRoot`, after sign-in
 * and the page's permission.
 */
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { Alert, ConfirmDialogProvider, LinkButton } from "@/components/ui";
import { canScope, RequireAuth, useIdentity } from "@/features/auth/components/RequireAuth";
import type { Locale } from "@/i18n/config";
import { useLocale, useT } from "@/i18n/react";
import { apiFetch } from "@/lib/api";
import type { ExtensionFrame } from "../slots";

export interface ExtensionRuntime {
  /** The extension's key, as its passport names it. */
  readonly key: string;
  readonly locale: Locale;
  readonly dir: "rtl" | "ltr";
  /** Whether the member holds this permission (admins hold every one). */
  can(permission: string): boolean;
  /** The store's API, signed in as the member. `path` starts with `/api/`; a failure throws `ApiError`. */
  api<T>(path: string, init?: RequestInit): Promise<T>;
}

const ExtensionContext = createContext<ExtensionRuntime | null>(null);

export function useExtension(): ExtensionRuntime {
  const runtime = useContext(ExtensionContext);
  if (!runtime) throw new Error("useExtension() works only in a screen the dashboard mounts on an extension page");
  return runtime;
}

export function extensionApi<T>(path: string, init?: RequestInit): Promise<T> {
  if (!path.startsWith("/api/")) return Promise.reject(new TypeError(`An extension calls only the store's API: "${path}" must start with /api/`));
  return apiFetch<T>(path, init);
}

interface PageProps {
  extension: string;
  permission: string;
  frame: ExtensionFrame;
  children: ReactNode;
}

function Permitted({ extension, permission, frame, children }: PageProps) {
  const identity = useIdentity();
  const locale = useLocale();
  const auth = useT("auth");
  const runtime = useMemo<ExtensionRuntime>(
    () => ({ key: extension, locale, dir: locale === "ar" ? "rtl" : "ltr", can: (wanted) => canScope(identity, wanted), api: extensionApi }),
    [extension, locale, identity],
  );
  if (!canScope(identity, permission))
    return (
      <div className="mx-auto max-w-[1144px] px-4 pt-5 sm:px-8 sm:pt-8">
        <Alert role="alert" tone="critical">
          {auth("no_access")}
        </Alert>
        {frame === "full" && (
          <LinkButton href="/" variant="secondary" className="mt-4" data-extension-back="">
            {auth("back_to_dashboard")}
          </LinkButton>
        )}
      </div>
    );
  return (
    <ExtensionContext.Provider value={runtime}>
      <ConfirmDialogProvider>{children}</ConfirmDialogProvider>
    </ExtensionContext.Provider>
  );
}

/** Sign-in, then the page's permission, then the screen. */
export function ExtensionRoot({ extension, permission, frame, children }: PageProps) {
  return (
    <RequireAuth>
      <Permitted extension={extension} permission={permission} frame={frame}>
        {children}
      </Permitted>
    </RequireAuth>
  );
}
