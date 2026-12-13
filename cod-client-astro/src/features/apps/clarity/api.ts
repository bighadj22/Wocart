import { appRequest } from "../api";
import type { ClarityApp, ClaritySetupInput } from "./types";

export const getClarityApp = () => appRequest<ClarityApp>("clarity", "", "GET");

export const saveClarityApp = (input: ClaritySetupInput) => appRequest<ClarityApp>("clarity", "", "PUT", input);
