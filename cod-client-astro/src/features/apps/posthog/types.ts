import type { PostHogRecordShare, PostHogRegion, PostHogSetup, StorefrontPostHog } from "../../../../../cod-shared/tags/posthog";

export type { PostHogRecordShare, PostHogRegion, PostHogSetup };

/** The PostHog App as its API answers: the setup (null until set up), what the storefront gets, and the server's choices. */
export interface PostHogApp {
  setup: PostHogSetup | null;
  preview: StorefrontPostHog | null;
  choices: {
    regions: PostHogRegion[];
    recordShares: PostHogRecordShare[];
    defaults: Omit<PostHogSetup, "projectKey" | "region">;
  };
}

export interface PostHogSetupInput extends Omit<PostHogSetup, "region"> {
  region: PostHogRegion | null;
}
