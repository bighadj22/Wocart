import type { ClaritySetup, StorefrontClarity } from "../../../../../cod-shared/tags/clarity";

export type { ClaritySetup };

/** The Clarity App as its API answers: the setup (null until set up) and what the storefront gets from it. */
export interface ClarityApp {
  setup: ClaritySetup | null;
  preview: StorefrontClarity | null;
}

export interface ClaritySetupInput {
  projectId: string;
  enabled: boolean;
}
