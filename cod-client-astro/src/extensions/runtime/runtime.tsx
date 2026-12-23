/**
 * What the platform gives an extension's screen (experimental): the member's
 * language, their permissions and the extension's own routes with their
 * sign-in. The page the build makes mounts the screen inside `ExtensionRoot`,
 * after sign-in, the page's permission and the owner's switch.
 */
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { PowerOff } from "lucide-react";
import { Alert, ConfirmDialogProvider, EmptyState, LinkButton } from "@/components/ui";
import { canScope, RequireAuth, useIdentity } from "@/features/auth/components/RequireAuth";
import type { Locale } from "@/i18n/config";
import { useLocale, useT } from "@/i18n/react";
import { apiFetch } from "@/lib/api";
import { useActiveExtensions } from "../active";
import type { ExtensionFrame } from "../slots";

export interface ExtensionRuntime {
  /** The extension's key, as its passport names it. */
  readonly key: string;
  readonly locale: Locale;
  readonly dir: "rtl" | "ltr";
  /** Whether the member holds this permission (admins hold every one). */
  can(permission: string): boolean;
  /** One of the extension's own routes, signed in as the member: `path` is `/api/ext/<key>` or under it. A failure throws `ApiError`. */
  api<T>(path: string, init?: RequestInit): Promise<T>;
}

const ExtensionContext = createContext<ExtensionRuntime | null>(null);

export function useExtension(): ExtensionRuntime {
  const runtime = useContext(ExtensionContext);
  if (!runtime) throw new Error("useExtension() works only in a screen or panel the dashboard mounts");
  return runtime;
}

const STORE = "https://store.invalid";

/** The path as the browser would send it, when it stays under the extension's own routes; null otherwise. */
function ownPath(key: string, path: string): string | null {
  if (!path.startsWith("/") || !URL.canParse(path, STORE)) return null;
  const { origin, pathname, search } = new URL(path, STORE);
  const own = `/api/ext/${key}`;
  return origin === STORE && (pathname === own || pathname.startsWith(`${own}/`)) ? pathname + search : null;
}

/** An extension's calls: its own routes and nothing else of the store's API, whatever the member may do. */
export const extensionApi = (key: string) => <T,>(path: string, init?: RequestInit): Promise<T> => {
  const own = ownPath(key, path);
  if (own === null) return Promise.reject(new TypeError(`An extension's screen calls only its own routes: "${path}" must be /api/ext/${key} or under it`));
  return apiFetch<T>(own, init);
};

/** The runtime of a screen or panel, for whoever is signed in. */
export function ExtensionProvider({ extension, children }: { extension: string; children: ReactNode }) {
  const identity = useIdentity();
  const locale = useLocale();
  const runtime = useMemo<ExtensionRuntime>(
    () => ({ key: extension, locale, dir: locale === "ar" ? "rtl" : "ltr", can: (wanted) => canScope(identity, wanted), api: extensionApi(extension) }),
    [extension, locale, identity],
  );
  return (
    <ExtensionContext.Provider value={runtime}>
      <ConfirmDialogProvider>{children}</ConfirmDialogProvider>
    </ExtensionContext.Provider>
  );
}

interface PageProps {
  extension: string;
  permission: string;
  frame: ExtensionFrame;
  children: ReactNode;
}

function Permitted({ extension, permission, frame, children }: PageProps) {
  const identity = useIdentity();
  const auth = useT("auth");
  const apps = useT("apps");
  const active = useActiveExtensions();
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
  if (active === null) return <div role="status" aria-busy="true" className="min-h-40" />;
  if (!active.has(extension))
    return (
      <div className="mx-auto max-w-[1144px] px-4 pt-5 sm:px-8 sm:pt-8" data-extension-off={extension}>
        <EmptyState
          icon={<PowerOff size={20} aria-hidden="true" />}
          title={apps("built_in.page_off")}
          description={apps(identity?.role === "admin" ? "built_in.page_off_admin" : "built_in.page_off_member")}
          action={
            <LinkButton href={identity?.role === "admin" ? `/apps/extensions/${encodeURIComponent(extension)}` : "/"} variant="secondary">
              {identity?.role === "admin" ? apps("built_in.page_off_open") : auth("back_to_dashboard")}
            </LinkButton>
          }
        />
      </div>
    );
  return <ExtensionProvider extension={extension}>{children}</ExtensionProvider>;
}

/** Sign-in, then the page's permission, then the owner's switch, then the screen. */
export function ExtensionRoot({ extension, permission, frame, children }: PageProps) {
  return (
    <RequireAuth>
      <Permitted extension={extension} permission={permission} frame={frame}>
        {children}
      </Permitted>
    </RequireAuth>
  );
}
