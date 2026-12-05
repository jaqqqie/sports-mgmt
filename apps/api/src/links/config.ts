import type { LinksConfig } from "@sm/contracts";
import type { AppDeps } from "../deps.js";

/** The links config the API builds share URLs with (invites, registration links). */
export function linksOf(deps: AppDeps): LinksConfig {
  const { config } = deps;
  return { linksHost: config.linksHost, appScheme: config.appScheme, form: config.linksForm };
}
