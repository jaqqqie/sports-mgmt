// areas: auth
/**
 * Abandoned sign-up sweep (data-model §7.3, Principle II, FR-029): one real pass against the local stack.
 * Personas are real sessions (see _harness.d.ts). The sweep runs with its own `api_service` pool and the real Auth
 * Admin client, because the world does not hand out either; so the pass records its deletions in a local list.
 */
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthAdmin } from "../../src/admin/auth-admin.js";
import { createSweep } from "../../src/admin/sweep.js";
import { createPool } from "../../src/db/pool.js";
import { createLogger } from "../../src/middleware/logging.js";
import type { Actor, World } from "./_harness.js";
import { createWorld } from "./setup.js";

const REPO_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));

function stackEnv(): { apiUrl: string; dbUrl: string; secretKey: string } {
  const out: Record<string, string> = {};
  const text = execFileSync("pnpm", ["exec", "supabase", "status", "-o", "env"], {
    cwd: REPO_ROOT,
    stdio: ["ignore", "pipe", "ignore"],
    encoding: "utf8",
  });
  for (const line of text.split("\n")) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m) out[m[1] as string] = (m[2] as string).replace(/^"|"$/g, "");
  }
  const { API_URL, DB_URL, SECRET_KEY } = out;
  if (!API_URL || !DB_URL || !SECRET_KEY) throw new Error("local Supabase stack status incomplete");
  return { apiUrl: API_URL, dbUrl: DB_URL, secretKey: SECRET_KEY };
}

let w: World;
let sweepSql: ReturnType<typeof createPool>;
const deleted: string[] = [];
const sweepLogs: Record<string, unknown>[] = [];
let sweepRaw = "";

let abandoned: Actor;
let fresh: Actor;
let profiledOld: Actor;
let before: number;

const userExists = async (id: string) =>
  (await w.sql("select 1 from auth.users where id = $1", [id])).length === 1;

beforeAll(async () => {
  w = await createWorld();
  abandoned = await w.signIn("sweep-abandoned", { profile: false });
  fresh = await w.signIn("sweep-fresh", { profile: false });
  profiledOld = await w.signIn("sweep-profiled");
  await w.sql("update auth.users set created_at = now() - interval '8 days' where id = any($1)", [
    [abandoned.userId, profiledOld.userId],
  ]);
  before = Number(
    (
      await w.sql<{ n: number }>(
        "select count(*)::int as n from audit.entry where action = 'account.abandoned_signups_deleted'",
      )
    )[0]?.n,
  );

  // All requests through the world are done; give the sweep its own api_service login (as in production,
  // a connection that may only execute app.users_without_profile and record_system_event).
  const stack = stackEnv();
  const password = randomBytes(24).toString("hex");
  const owner = postgres(stack.dbUrl, { max: 1, prepare: false, onnotice: () => {} });
  await owner.unsafe(`alter role api_service with login password '${password}'`);
  await owner.end({ timeout: 5 });
  const url = new URL(stack.dbUrl);
  url.username = "api_service";
  url.password = password;
  sweepSql = createPool(url.toString(), { max: 2 });
  const real = createAuthAdmin({ supabaseUrl: stack.apiUrl, secretKey: stack.secretKey });
  const sweep = createSweep({
    sql: sweepSql,
    authAdmin: {
      listUsers: real.listUsers,
      async deleteUser(id) {
        await real.deleteUser(id);
        deleted.push(id);
      },
    },
    log: createLogger(
      {
        write: (line: string) => {
          sweepRaw += line;
          for (const l of line.split("\n")) if (l.trim() !== "") sweepLogs.push(JSON.parse(l));
        },
      },
      "info",
    ),
  });
  sweep.start();
  for (let i = 0; i < 100 && sweepLogs.length === 0; i++)
    await new Promise((r) => setTimeout(r, 100));
  sweep.stop();
});
afterAll(async () => {
  await sweepSql.end({ timeout: 5 });
  await w.close();
});

describe("abandoned sign-up sweep [data-model §7.3]", () => {
  it("deletes a sign-in with no profile older than 7 days, and only that", async () => {
    expect(deleted).toEqual([abandoned.userId]);
    expect(await userExists(abandoned.userId)).toBe(false);
  });

  it("leaves a young sign-in without a profile and an old adult with a profile", async () => {
    expect(await userExists(fresh.userId)).toBe(true);
    expect(await userExists(profiledOld.userId)).toBe(true);
    const me = await profiledOld.get<{ profile: unknown }>("/v1/me");
    expect(me.status).toBe(200);
    expect(me.body.profile).not.toBeNull();
  });

  it("[Principle IV] writes exactly one system audit entry with a count and nothing identifying", async () => {
    const rows = await w.sql<{ actor_kind: string; after: unknown; entry_text: string }>(
      "select actor_kind, after, row_to_json(e)::text as entry_text from audit.entry e where action = 'account.abandoned_signups_deleted'",
    );
    expect(rows.length - before).toBe(1);
    const entry = rows[rows.length - 1];
    expect(entry?.actor_kind).toBe("system");
    expect(entry?.after).toEqual({ count: 1 });
    for (const a of [abandoned, fresh, profiledOld]) {
      expect(entry?.entry_text).not.toContain(a.userId);
      expect(entry?.entry_text).not.toContain(a.email);
    }
  });

  it("[FR-029] logs the count only: no id and no address", () => {
    expect(sweepLogs).toHaveLength(1);
    expect(sweepLogs[0]).toMatchObject({ count: 1, msg: "abandoned sign-ups deleted" });
    for (const a of [abandoned, fresh, profiledOld]) {
      expect(sweepRaw).not.toContain(a.userId);
      expect(sweepRaw).not.toContain(a.email);
      expect(JSON.stringify(w.logs)).not.toContain(a.email);
    }
  });
});
