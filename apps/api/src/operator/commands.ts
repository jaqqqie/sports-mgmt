/**
 * The operator commands (FR-003, FR-004, FR-017; quickstart §4). Each calls exactly one `ops.*` function
 * (plus the Auth Admin API for gotrue factor deletes) and returns the lines to print: one fact per line.
 * Nothing here prints a secret; the only token that ever appears is the invite link `admin:invite` creates.
 */
import { buildAdminInviteUrl } from "@sm/contracts";
import type { AuthAdmin } from "../admin/auth-admin.js";
import type { Sql } from "../db/pool.js";
import { hashToken, newInviteToken } from "../db/queries/invites.js";
import { type OperatorConfig, requireLinks } from "./config.js";

/** A refusal the operator should read: printed plainly, exit code 1. */
export class CommandError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CommandError";
  }
}

export interface Deps {
  sql: Sql;
  config: OperatorConfig;
  /** Created lazily: only `mfa:reset` needs the service key. */
  authAdmin: () => AuthAdmin;
  now: () => Date;
}

export type Args = Record<string, string | boolean | undefined>;

export interface Command {
  usage: string;
  options: Record<string, "string" | "boolean">;
  run(args: Args, deps: Deps): Promise<string[]>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SEVEN_DAYS_MS = 7 * 86_400_000;

function text(args: Args, name: string): string {
  const v = args[name];
  const s = typeof v === "string" ? v.trim() : "";
  if (s === "") throw new CommandError(`--${name} is required.`);
  return s;
}

function uuid(args: Args, name: string): string {
  const v = text(args, name);
  if (!UUID.test(v)) throw new CommandError(`--${name} must be an id (a UUID).`);
  return v.toLowerCase();
}

function identityChecked(args: Args): void {
  if (args["identity-checked"] !== true)
    throw new CommandError(
      "Refused: confirm the person's identity outside the app first, then add --identity-checked.",
    );
}

const cell = (v: unknown): string => (v === null || v === undefined ? "-" : String(v));
const when = (v: unknown): string => (v instanceof Date ? v.toISOString() : cell(v));

interface LeagueRow {
  league_id: string;
  league_name: string;
}
interface OrgRow {
  org_id: string;
  org_name: string;
  league_id: string | null;
  league_name: string | null;
}

/**
 * `ops.set_org_league(org, from, to)` (008): null `from`/`to` means "no league". On `SM001` (the function hides why)
 * the org's current league is read and the precise reason printed; nothing was changed. `sm_operator` reads nothing
 * but `ops.*`, so the names come from `ops.list_orgs()` and `ops.list_leagues()`.
 */
async function setOrgLeague(
  sql: Sql,
  org: string,
  from: string | null,
  to: string | null,
): Promise<{ from: string; to: string }> {
  const leagues = await sql<LeagueRow[]>`select * from ops.list_leagues()`;
  const nameOf = (id: string | null): string =>
    id === null ? "no league" : (leagues.find((l) => l.league_id === id)?.league_name ?? "");
  try {
    await sql`select ops.set_org_league(${org}::uuid, ${from}::uuid, ${to}::uuid)`;
  } catch (e) {
    if ((e as { code?: unknown } | null)?.code !== "SM001") throw e;
    throw new CommandError(await refusal(sql, leagues, org, from, to));
  }
  return { from: nameOf(from), to: nameOf(to) };
}

async function refusal(
  sql: Sql,
  leagues: readonly LeagueRow[],
  org: string,
  from: string | null,
  to: string | null,
): Promise<string> {
  const known = (id: string | null) => id === null || leagues.some((l) => l.league_id === id);
  const nameOf = (id: string) => leagues.find((l) => l.league_id === id)?.league_name ?? "";
  const rows = await sql<OrgRow[]>`select * from ops.list_orgs()`;
  const o = rows.find((r) => r.org_id === org);
  if (o === undefined || !known(from) || !known(to)) return "Not found.";
  const current = o.league_id;
  // Say "already in" only about the league the org is really in (review 008a: a no-op move of a standalone org printed "already in .").
  if (current !== null && current === to && (from === null || from === to))
    return `${o.org_name} is already in ${o.league_name}.`;
  if (current === null) return `${o.org_name} has no league.`;
  if (from === null) return `${o.org_name} is already in ${o.league_name}.`;
  return `${o.org_name} is in ${o.league_name}, not ${nameOf(from)}.`;
}

export const COMMANDS: Record<string, Command> = {
  "league:create": {
    usage: 'league:create --name "<name>"',
    options: { name: "string" },
    async run(a, { sql }) {
      const name = text(a, "name");
      const [r] = await sql<{ id: string }[]>`select ops.create_league(${name}::text) as id`;
      return [`league ${r?.id}`];
    },
  },
  "league:rename": {
    usage: 'league:rename --league <id> --name "<new>"',
    options: { league: "string", name: "string" },
    async run(a, { sql }) {
      const league = uuid(a, "league");
      const name = text(a, "name");
      await sql`select ops.rename_league(${league}::uuid, ${name}::text)`;
      return [`league ${league} renamed`];
    },
  },
  "org:create": {
    usage: 'org:create [--league <id>] --name "<name>"',
    options: { league: "string", name: "string" },
    async run(a, { sql }) {
      // 008: an org may stand alone; --league is optional (null to ops.create_org).
      const league = a.league === undefined ? null : uuid(a, "league");
      const name = text(a, "name");
      const [r] = await sql<{ id: string }[]>`
        select ops.create_org(${league}::uuid, ${name}::text) as id`;
      return [`org ${r?.id}`];
    },
  },
  "org:rename": {
    usage: 'org:rename --org <id> --name "<new>"',
    options: { org: "string", name: "string" },
    async run(a, { sql }) {
      const org = uuid(a, "org");
      const name = text(a, "name");
      await sql`select ops.rename_org(${org}::uuid, ${name}::text)`;
      return [`org ${org} renamed`];
    },
  },
  "orgs:list": {
    usage: "orgs:list",
    options: {},
    async run(_a, { sql }) {
      const rows = await sql<
        {
          league_id: string | null;
          league_name: string | null;
          org_id: string;
          org_name: string;
          active_admins: number;
          open_invites: number;
        }[]
      >`select * from ops.list_orgs()`;
      if (rows.length === 0) return ["No organizations."];
      return rows.map(
        (r) =>
          `${r.org_id}  ${r.org_name}  ${r.league_id === null ? "league: No league" : `league: ${r.league_name} (${r.league_id})`}  admins: ${r.active_admins}  open invites: ${r.open_invites}`,
      );
    },
  },
  "org:join-league": {
    usage: "org:join-league --org <id> --league <id>",
    options: { org: "string", league: "string" },
    async run(a, { sql }) {
      const org = uuid(a, "org");
      const league = uuid(a, "league");
      const names = await setOrgLeague(sql, org, null, league);
      return [`org ${org} added to ${names.to}`];
    },
  },
  "org:leave-league": {
    usage: "org:leave-league --org <id> --league <id>",
    options: { org: "string", league: "string" },
    async run(a, { sql }) {
      const org = uuid(a, "org");
      const league = uuid(a, "league");
      const names = await setOrgLeague(sql, org, league, null);
      return [`org ${org} taken out of ${names.from}`];
    },
  },
  "org:move-league": {
    usage: "org:move-league --org <id> --from <id> --to <id>",
    options: { org: "string", from: "string", to: "string" },
    async run(a, { sql }) {
      const org = uuid(a, "org");
      const from = uuid(a, "from");
      const to = uuid(a, "to");
      const names = await setOrgLeague(sql, org, from, to);
      return [`org ${org} moved from ${names.from} to ${names.to}`];
    },
  },
  "org:show": {
    usage: "org:show --org <id>",
    options: { org: "string" },
    async run(a, { sql }) {
      const org = uuid(a, "org");
      const rows = await sql<
        {
          kind: string;
          id: string;
          name: string;
          status: string;
          since: Date | null;
          mfa: string | null;
        }[]
      >`select * from ops.org_overview(${org}::uuid)`;
      if (rows.length === 0) return ["Nothing on file for that organization."];
      return rows.map(
        (r) =>
          `${r.kind}  ${r.id}  ${r.name}  ${r.status}  since ${when(r.since)}  second step: ${cell(r.mfa)}`,
      );
    },
  },
  "admin:invite": {
    usage: 'admin:invite --org <id> --name "<name>" (--email <address> | --phone <+number>)',
    options: { org: "string", name: "string", email: "string", phone: "string" },
    async run(a, { sql, config, now }) {
      const org = uuid(a, "org");
      const name = text(a, "name");
      const email = typeof a.email === "string" ? a.email.trim() : "";
      const phone = typeof a.phone === "string" ? a.phone.trim() : "";
      if ((email === "") === (phone === ""))
        throw new CommandError("Give exactly one contact: --email or --phone.");
      const links = requireLinks(config);
      const kind = email !== "" ? "email" : "phone";
      const token = newInviteToken();
      // `kind` stays untyped: sm_operator has no usage on schema app, so it cannot even name `app.contact_kind`.
      const [r] = await sql<{ id: string }[]>`
        select ops.create_admin_invite(${org}::uuid, ${name}::text, ${kind},
                                       ${email || phone}::text, ${hashToken(token)}::bytea) as id`;
      return [
        `invite ${r?.id}`,
        `expires ${new Date(now().getTime() + SEVEN_DAYS_MS).toISOString()}`,
        `link ${buildAdminInviteUrl(token, links)}`,
        "Send the link yourself. It is shown only now.",
      ];
    },
  },
  "admin:revoke-invite": {
    usage: "admin:revoke-invite --invite <id>",
    options: { invite: "string" },
    async run(a, { sql }) {
      const invite = uuid(a, "invite");
      await sql`select ops.revoke_admin_invite(${invite}::uuid)`;
      return [`invite ${invite} revoked`];
    },
  },
  "league:invite-admin": {
    usage:
      'league:invite-admin --league <id> --name "<name>" (--email <address> | --phone <+number>)',
    options: { league: "string", name: "string", email: "string", phone: "string" },
    async run(a, { sql, config, now }) {
      const league = uuid(a, "league");
      const name = text(a, "name");
      const email = typeof a.email === "string" ? a.email.trim() : "";
      const phone = typeof a.phone === "string" ? a.phone.trim() : "";
      if ((email === "") === (phone === ""))
        throw new CommandError("Give exactly one contact: --email or --phone.");
      const links = requireLinks(config);
      // `ops.list_leagues()` is the pre-check and the source of the league's name for the limit refusal.
      const leagues = await sql<LeagueRow[]>`select * from ops.list_leagues()`;
      const known = leagues.find((l) => l.league_id === league);
      if (known === undefined) throw new CommandError("Not found.");
      const kind = email !== "" ? "email" : "phone";
      const token = newInviteToken();
      let id: string | undefined;
      try {
        const [r] = await sql<{ id: string }[]>`
          select ops.create_league_admin_invite(${league}::uuid, ${name}::text, ${kind},
                                                ${email || phone}::text, ${hashToken(token)}::bytea) as id`;
        id = r?.id;
      } catch (e) {
        const err = e as { code?: unknown; detail?: unknown } | null;
        if (err?.code === "SM017")
          throw new CommandError(
            `${known.league_name} already has 10 league admins and open invites.`,
          );
        if (err?.code === "SM009")
          throw new CommandError(
            err.detail === "no_default_role"
              ? "Refused: no league role can be invited."
              : "Refused: the input is not valid.",
          );
        if (err?.code === "SM001") throw new CommandError("Not found.");
        throw e;
      }
      return [
        `invite ${id}`,
        `expires ${new Date(now().getTime() + SEVEN_DAYS_MS).toISOString()}`,
        `link ${buildAdminInviteUrl(token, links)}`,
        "Send the link yourself. It is shown only now.",
      ];
    },
  },
  "league:show": {
    usage: "league:show --league <id>",
    options: { league: "string" },
    async run(a, { sql }) {
      const league = uuid(a, "league");
      const leagues = await sql<LeagueRow[]>`select * from ops.list_leagues()`;
      const known = leagues.find((l) => l.league_id === league);
      if (known === undefined) throw new CommandError("Not found.");
      const rows = await sql<
        { kind: string; id: string; name: string; at: Date | null; mfa: string | null }[]
      >`select * from ops.league_overview(${league}::uuid)`;
      const of = (kind: string) => rows.filter((r) => r.kind === kind);
      const admins = of("admin");
      const invites = of("invite");
      const members = of("member");
      return [
        `league ${league}  ${known.league_name}`,
        ...(admins.length === 0
          ? ["No league admins."]
          : admins.map(
              (r) => `admin  ${r.id}  ${r.name}  since ${when(r.at)}  second step: ${cell(r.mfa)}`,
            )),
        ...(invites.length === 0
          ? ["No open invites."]
          : invites.map((r) => `invite  ${r.id}  ${r.name}  expires ${when(r.at)}`)),
        ...(members.length === 0
          ? ["No member organizations."]
          : members.map((r) => `member  ${r.id}  ${r.name}`)),
      ];
    },
  },
  "league:revoke-invite": {
    usage: "league:revoke-invite --invite <id>",
    options: { invite: "string" },
    async run(a, { sql }) {
      const invite = uuid(a, "invite");
      try {
        await sql`select ops.revoke_league_invite(${invite}::uuid)`;
      } catch (e) {
        // SM001 hides why an invite can't be found (unknown, or an org admin invite's id): plain "Not found."
        if ((e as { code?: unknown } | null)?.code === "SM001")
          throw new CommandError("Not found.");
        throw e;
      }
      return [`invite ${invite} revoked`];
    },
  },
  "adult:find": {
    usage: "adult:find --email <address>",
    options: { email: "string" },
    async run(a, { sql }) {
      const email = text(a, "email");
      const rows = await sql<{ adult_id: string; first_name: string; last_name: string }[]>`
        select * from ops.find_adult(${email}::text)`;
      if (rows.length === 0) throw new CommandError("No adult has that exact address.");
      return rows.map((r) => `adult ${r.adult_id}  ${r.first_name} ${r.last_name}`);
    },
  },
  "mfa:reset": {
    usage: "mfa:reset --adult <id> --identity-checked",
    options: { adult: "string", "identity-checked": "boolean" },
    async run(a, { sql, authAdmin }) {
      identityChecked(a);
      const adult = uuid(a, "adult");
      const rows = await sql<{ id: string }[]>`select ops.reset_mfa(${adult}::uuid) as id`;
      const factors = rows.map((r) => r.id);
      if (factors.length === 0) throw new CommandError("That adult has no second step to reset.");
      const lines = [`adult ${adult} second step removed`];
      let failed = 0;
      for (const f of factors) {
        try {
          await authAdmin().deleteFactor(adult, f);
          lines.push(`factor ${f} deleted`);
        } catch {
          failed++;
          lines.push(`factor ${f} could NOT be deleted from the sign-in service`);
        }
      }
      if (failed > 0)
        throw new CommandError(
          `${lines.join("\n")}\nThe reset is recorded; delete the remaining factor(s) in the Auth dashboard, then ask the person to sign in again.`,
        );
      return lines;
    },
  },
  "admin:remove": {
    usage: "admin:remove --membership <id> --identity-checked",
    options: { membership: "string", "identity-checked": "boolean" },
    async run(a, { sql }) {
      identityChecked(a);
      const m = uuid(a, "membership");
      await sql`select ops.remove_admin(${m}::uuid)`;
      return [`membership ${m} removed`];
    },
  },
  "admin:restore": {
    usage: "admin:restore --membership <id> --identity-checked",
    options: { membership: "string", "identity-checked": "boolean" },
    async run(a, { sql }) {
      identityChecked(a);
      const m = uuid(a, "membership");
      const [r] = await sql<{ id: string }[]>`select ops.restore_admin(${m}::uuid) as id`;
      return [`membership ${r?.id} restored`];
    },
  },
};
