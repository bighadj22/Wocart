import type { ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { Alert } from "@/components/ui";
import type { Loaded } from "@/hooks/use-loaded";
import { useT } from "@/i18n/react";

/** One part of a page: its place while it loads, what it says, or why it cannot with a way to ask again. */
export function LoadedPart<T>({ of: { data, loading, failed, reload }, height, children }: { of: Loaded<T>; height: string; children: (data: T) => ReactNode }) {
  const common = useT("common");
  if (failed) {
    return (
      <Alert role="alert" tone="critical">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <span>{common("error_occurred")}</span>
          <button type="button" onClick={reload} className="inline-flex items-center gap-1 text-xs font-semibold underline underline-offset-4">
            <RefreshCw size={12} aria-hidden="true" />
            {common("retry")}
          </button>
        </div>
      </Alert>
    );
  }
  if (data === null) {
    return (
      <div role="status" aria-busy="true" className={`space-y-4 rounded-xl bg-card p-5 shadow-card ${height}`}>
        <div className="h-4 w-32 shimmer rounded" />
        <div className="h-7 w-48 shimmer rounded" />
      </div>
    );
  }
  return (
    <div aria-busy={loading} className={`transition-opacity ${loading ? "opacity-60" : ""}`}>
      {children(data)}
    </div>
  );
}
