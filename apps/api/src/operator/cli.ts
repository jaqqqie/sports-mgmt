/**
 * Operator CLI: `pnpm --filter @sm/api operator <command> [options]` (= `tsx src/operator/cli.ts`).
 *
 * Environment (secrets only from here, never printed):
 *   OPERATOR_DATABASE_URL   connection string for the `sm_operator` login role (never the API's role)
 *   LINKS_HOST, APP_SCHEME, LINKS_FORM   how the first-admin invite link is built (admin:invite)
 *   SUPABASE_URL, SUPABASE_SECRET_KEY    Auth Admin API, used only by mfa:reset to delete the gotrue factor
 *
 * Commands: league:create, league:rename, org:create, org:rename, org:join-league,
 * org:leave-league, org:move-league, orgs:list, org:show, admin:invite,
 * admin:revoke-invite, league:invite-admin, league:show, league:revoke-invite, adult:find, mfa:reset, admin:remove, admin:restore. Run with no command for usage.
 * mfa:reset, admin:remove and admin:restore need --identity-checked (FR-004).
 * Output is plain, one fact per line. Exit code 0 on success, 1 on a refusal or failure.
 */
import { parseArgs } from "node:util";
import postgres from "postgres";
import { createAuthAdmin } from "../admin/auth-admin.js";
import { type Args, COMMANDS, CommandError } from "./commands.js";
import { loadAuthAdminConfig, loadOperatorConfig, OperatorConfigError } from "./config.js";

/** Fixed, plain wording per SM code: never the database's own message. */
const SM_TEXT: Record<string, string> = {
  SM001: "Not found, or not allowed in the current state.",
  SM007: "That invite is not valid.",
  SM009: "Refused: the organization already has an admin, or the input is not valid.",
  SM015: "Not allowed for that person.",
  SM017: "An organization can have at most 10 admins and open invites.",
  SM018: "An organization needs at least one admin.",
};

function usage(): string[] {
  return [
    "Usage: operator <command> [options]",
    ...Object.values(COMMANDS).map((c) => `  ${c.usage}`),
  ];
}

function describe(e: unknown): string {
  if (e instanceof CommandError || e instanceof OperatorConfigError) return e.message;
  const code = (e as { code?: unknown } | null)?.code;
  if (typeof code === "string") {
    if (SM_TEXT[code]) return SM_TEXT[code];
    if (code === "42501") return "The operator role is not allowed to do that.";
    if (code === "23503") return "Not found.";
    if (/^(28|08|ECONN|ENOTFOUND|CONNECT)/.test(code))
      return "Could not connect to the database as the operator role.";
    return `The database refused the request (code ${code}).`;
  }
  return "Something went wrong.";
}

async function main(argv: string[], env: NodeJS.ProcessEnv): Promise<number> {
  const [name, ...rest] = argv;
  const command = name === undefined ? undefined : COMMANDS[name];
  if (command === undefined) {
    if (name !== undefined) console.error(`Unknown command: ${name}`);
    for (const l of usage()) console.error(l);
    return 1;
  }
  let args: Args;
  try {
    args = parseArgs({
      args: rest,
      options: Object.fromEntries(
        Object.entries(command.options).map(([k, type]) => [k, { type }]),
      ),
      strict: true,
      allowPositionals: false,
    }).values;
  } catch {
    console.error(`Usage: ${command.usage}`);
    return 1;
  }

  let sql: postgres.Sql | undefined;
  try {
    // Cheap argument checks happen inside run() before any query; connect lazily (postgres connects on first use).
    const config = loadOperatorConfig(env);
    sql = postgres(config.operatorDatabaseUrl, {
      max: 1,
      prepare: false,
      onnotice: () => {},
      connection: { application_name: "sm-operator" },
    });
    const lines = await command.run(args, {
      sql,
      config,
      now: () => new Date(),
      authAdmin: () => {
        const c = loadAuthAdminConfig(env);
        return createAuthAdmin({ supabaseUrl: c.supabaseUrl, secretKey: c.secretKey });
      },
    });
    for (const l of lines) console.log(l);
    return 0;
  } catch (e) {
    console.error(describe(e));
    return 1;
  } finally {
    await sql?.end({ timeout: 5 });
  }
}

process.exitCode = await main(process.argv.slice(2), process.env);
