import { useConfirmDialog } from "@/components/ui";
import { useT } from "@/i18n/react";
import { notify } from "@/lib/notify";
import { archiveLandingPage, deleteLandingPage, duplicateLandingPage, publishLandingPage, unpublishLandingPage } from "./api";
import { landingPageErrorMessage, landingPagePublicUrl } from "./model";
import type { LandingPage, LandingPageStatus } from "./types";

type Page = Pick<LandingPage, "id" | "name" | "slug" | "publicUrl">;

/**
 * What a merchant does to a landing page, from the list and from its own
 * screen. Each says how it went, and answers what became of the page: null
 * when nothing did.
 */
export function useLandingPageActions() {
  const t = useT("landing-pages");
  const common = useT("common");
  const confirm = useConfirmDialog();

  async function doing<T>(work: () => Promise<T>, done: string): Promise<T | null> {
    try {
      const answer = await work();
      notify.success(done);
      return answer;
    } catch (cause) {
      notify.error(landingPageErrorMessage(cause, t));
      return null;
    }
  }

  async function archive(page: Page, question = t("actions.confirm_archive")): Promise<LandingPageStatus | null> {
    if (!(await confirm({ title: t("actions.archive_title", { name: page.name }), description: question, confirmLabel: t("actions.archive") }))) return null;
    return (await doing(() => archiveLandingPage(page.id), t("actions.archived"))) && "archived";
  }

  return {
    archive,
    publish: async (page: Page): Promise<LandingPageStatus | null> => (await doing(() => publishLandingPage(page.id), t("actions.published"))) && "published",
    /** Back to a draft, from published or archived. */
    unpublish: async (page: Page): Promise<LandingPageStatus | null> => (await doing(() => unpublishLandingPage(page.id), t("actions.made_draft"))) && "draft",
    duplicate: async (page: Page) => (await doing(() => duplicateLandingPage(page.id), t("actions.duplicated")))?.data ?? null,
    /** Deletes the page for good; one that has orders can only be put away, and is offered that. */
    remove: async (page: Page): Promise<"deleted" | LandingPageStatus | null> => {
      const sure = await confirm({ title: common("confirm_delete_title", { name: page.name }), description: t("actions.confirm_delete"), confirmLabel: common("delete"), tone: "danger" });
      if (!sure) return null;
      try {
        await deleteLandingPage(page.id);
        notify.success(common("feedback.deleted"));
        return "deleted";
      } catch (cause) {
        if ((cause as { code?: string }).code === "LANDING_PAGE_HAS_ORDERS") return archive(page, t("actions.has_orders"));
        notify.error(landingPageErrorMessage(cause, t));
        return null;
      }
    },
    copyLink: async (page: Page) => {
      try {
        await navigator.clipboard.writeText(landingPagePublicUrl(page));
        notify.success(t("list.link_copied"));
      } catch {
        notify.error(common("feedback.copy_failed"));
      }
    },
  };
}
