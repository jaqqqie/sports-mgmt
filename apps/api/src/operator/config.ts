/**
 * Operator CLI configuration (plan "Configuration and secrets"). Separate from the API's config on purpose:
 * the API never reads OPERATOR_DATABASE_URL and the CLI never needs the API's DATABASE_URL.
 * A missing or invalid variable is reported by NAME only; no value is ever put in a message.
 */
import type { LinksConfig } from "@sm/contracts";

export class OperatorConfigError extends Error {
  constructor(problems: string[]) {
    super(`Configuration problem: ${problems.join("; ")}`);
    this.name = "OperatorConfigError";
  }
}

export interface OperatorConfig {
  /** Connection string for the `sm_operator` login role. Never printed. */
  operatorDatabaseUrl: string;
  links: LinksConfig;
}

export interface AuthAdminConfig {
  supabaseUrl: string;
  /** Used only for the Auth Admin API (gotrue factor deletes). Never printed. */
  secretKey: string;
}

type Env = Record<string, string | undefined>;

const get = (env: Env, name: string): string | undefined => {
  const v = env[name];
  return v === undefined || v === "" ? undefined : v;
};

function missing(env: Env, names: string[]): string[] {
  return names.filter((n) => get(env, n) === undefined).map((n) => `${n} is missing`);
}

/** Database and link settings; needed by every command that talks to Postgres. */
export function loadOperatorConfig(env: Env): OperatorConfig {
  const problems = missing(env, ["OPERATOR_DATABASE_URL"]);
  const url = get(env, "OPERATOR_DATABASE_URL");
  if (url !== undefined && !URL.canParse(url)) problems.push("OPERATOR_DATABASE_URL is invalid");
  const form = get(env, "LINKS_FORM") ?? "scheme";
  if (form !== "scheme" && form !== "https") problems.push("LINKS_FORM is invalid");
  // Link settings are only needed to print an invite link; checked by `loadLinksConfig`.
  if (problems.length > 0) throw new OperatorConfigError(problems);
  return {
    operatorDatabaseUrl: url as string,
    links: {
      linksHost: get(env, "LINKS_HOST") ?? "",
      appScheme: get(env, "APP_SCHEME") ?? "",
      form: form as "scheme" | "https",
    },
  };
}

/** For `admin:invite`: the link we print needs the host (https form) or the scheme. */
export function requireLinks(cfg: OperatorConfig): LinksConfig {
  const need = cfg.links.form === "https" ? "LINKS_HOST" : "APP_SCHEME";
  const have = cfg.links.form === "https" ? cfg.links.linksHost : cfg.links.appScheme;
  if (have === "") throw new OperatorConfigError([`${need} is missing`]);
  return cfg.links;
}

/** For `mfa:reset`: the Auth Admin API settings. */
export function loadAuthAdminConfig(env: Env): AuthAdminConfig {
  const problems = missing(env, ["SUPABASE_URL", "SUPABASE_SECRET_KEY"]);
  const url = get(env, "SUPABASE_URL");
  if (url !== undefined && !URL.canParse(url)) problems.push("SUPABASE_URL is invalid");
  if (problems.length > 0) throw new OperatorConfigError(problems);
  return { supabaseUrl: url as string, secretKey: get(env, "SUPABASE_SECRET_KEY") as string };
}
