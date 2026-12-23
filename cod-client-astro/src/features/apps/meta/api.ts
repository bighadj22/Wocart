import { appRequest } from "../api";
import type { MetaSetup, MetaSetupInput } from "./types";

export const getMetaApp = () => appRequest<MetaSetup | null>("meta", "", "GET");

export const saveMetaApp = (input: MetaSetupInput) => appRequest<MetaSetup>("meta", "", "PUT", input);
