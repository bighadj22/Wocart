import { appRequest } from "../api";
import type { ChargilyKeyCheck, ChargilySetup, ChargilySetupInput } from "./types";

export const getChargilyApp = () => appRequest<ChargilySetup | null>("chargily", "", "GET");

export const saveChargilyApp = (input: ChargilySetupInput) => appRequest<ChargilySetup>("chargily", "", "PUT", input);

/** Try a key at Chargily: the one typed, or the stored one when none is given. */
export const testChargilyKey = (secretKey?: string) => appRequest<ChargilyKeyCheck>("chargily", "/test", "POST", secretKey ? { secretKey } : {});
