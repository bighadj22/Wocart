import type { ReactNode } from "react";
import { Archive, ArchiveRestore, Copy, CopyPlus, ExternalLink, Megaphone, MegaphoneOff, MoreHorizontal, Palette, Trash2 } from "lucide-react";
import { DropdownItem, DropdownMenu } from "@/components/ui";
import { useT } from "@/i18n/react";
import { landingPagePublicUrl } from "../model";
import type { LandingPage, LandingPageStatus } from "../types";
import type { useLandingPageActions } from "../useLandingPageActions";

/** Everything that can be done to a page, one menu for its row and its own screen. */
export function LandingPageMenu({
  page,
  actions,
  canManage,
  designHref,
  onChanged,
  onCopied,
  onDeleted,
}: {
  page: Pick<LandingPage, "id" | "name" | "slug" | "status" | "publicUrl">;
  actions: ReturnType<typeof useLandingPageActions>;
  canManage: boolean;
  /** Where the page is designed, for a member who may. */
  designHref: string | null;
  onChanged: (status: LandingPageStatus) => void;
  onCopied: (copy: LandingPage) => void;
  onDeleted: () => void;
}) {
  const t = useT("landing-pages");
  const common = useT("common");
  const item = (icon: ReactNode, label: string, run: () => void, danger = false) => (
    <DropdownItem onClick={run} danger={danger}>
      {icon}
      {label}
    </DropdownItem>
  );
  const changing = (work: Promise<LandingPageStatus | null>) => void work.then((status) => status && onChanged(status));

  return (
    <DropdownMenu trigger={<MoreHorizontal size={16} />} triggerLabel={`${common("table.actions")}: ${page.name}`}>
      {designHref && item(<Palette size={14} />, t("actions.design"), () => window.location.assign(designHref))}
      {page.status === "published" && item(<ExternalLink size={14} />, t("list.view"), () => window.open(landingPagePublicUrl(page), "_blank", "noopener"))}
      {page.status !== "archived" && item(<Copy size={14} />, t("list.copy_link"), () => void actions.copyLink(page))}
      {canManage && (
        <>
          {page.status === "published" && item(<MegaphoneOff size={14} />, t("actions.unpublish"), () => changing(actions.unpublish(page)))}
          {page.status === "draft" && item(<Megaphone size={14} />, t("actions.publish"), () => changing(actions.publish(page)))}
          {page.status === "archived" && item(<ArchiveRestore size={14} />, t("actions.restore"), () => changing(actions.unpublish(page)))}
          {item(<CopyPlus size={14} />, t("actions.duplicate"), () => void actions.duplicate(page).then((copy) => copy && onCopied(copy)))}
          {page.status !== "archived" && item(<Archive size={14} />, t("actions.archive"), () => changing(actions.archive(page)))}
          {item(<Trash2 size={14} />, common("delete"), () => void actions.remove(page).then((end) => (end === "deleted" ? onDeleted() : end && onChanged(end))), true)}
        </>
      )}
    </DropdownMenu>
  );
}
