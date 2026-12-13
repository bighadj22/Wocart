import { appRequest } from "../api";
import type { PostHogApp, PostHogSetupInput } from "./types";

export const getPostHogApp = () => appRequest<PostHogApp>("posthog", "", "GET");

export const savePostHogApp = (input: PostHogSetupInput) => appRequest<PostHogApp>("posthog", "", "PUT", input);
