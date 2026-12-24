// areas: admin, league, notices
/**
 * [051 A7, A8] Our side: the commands list what is waiting, approve the name we checked and decline with a reason; the
 * admins are told either way, and the three steps are in the audit trail.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addClub,
  approvalOf,
  codeOf,
  decline,
  giveClubAdmin,
  leagueUrl,
  limiterClock,
  orgUrl,
  postClub,
  startClub,
  startLeague,
  storedApproval,
} from "./_approval-util.js";
import { type OperatorCli, operatorCli } from "./_league-util.js";
import { expectError, noticeKinds, registerAdminPhone } from "./_util.js";
import { createWorld, type PaymentsWorld } from "./setup.js";

let w: PaymentsWorld;
let operator: OperatorCli;
beforeAll(async () => {
  w = await createWorld(limiterClock());
  operator = await operatorCli(w);
});
afterAll(async () => {
  await w.close();
});

const ok = async (args: string[]) => {
  const r = await operator(args);
  expect(r.code, r.err).toBe(0);
  return r.out;
};
const count = async (action: string, column: "league_id" | "org", id: string) => {
  const rows = await w.sql<{ n: number }>(
    `select count(*)::int as n from audit.entry where action = $1 and ${
      column === "org" ? "organization_ids @> array[$2::uuid]" : "league_id = $2::uuid"
    }`,
    [action, id],
  );
  return rows[0]?.n;
};
const heard = async (who: Parameters<typeof noticeKinds>[0], kind: string) =>
  (await noticeKinds(who)).filter((k) => k === `${kind}:admin`).length;

describe("check:list, check:approve", { timeout: 120_000 }, () => {
  it("lists a waiting league with its clubs and approves only the name we saw", async () => {
    const owner = await w.signIn("list-owner");
    const runner = await w.signIn("list-runner");
    const league = await startLeague(owner);
    const own = await addClub(owner, league.id, true);
    const theirs = await addClub(owner, league.id, false);
    await giveClubAdmin(owner, league.id, theirs.id, runner);
    await registerAdminPhone(owner);

    const listed = await ok(["check:list"]);
    for (const fact of [league.name, own.name, theirs.name, owner.email, owner.lastName])
      expect(listed).toContain(fact);

    const renamed = `${league.name} Renamed`;
    expect((await owner.patch(leagueUrl(league.id), { name: renamed })).status).toBeLessThan(300);
    const code = (await codeOf(w, league.id)) as string;
    expect(listed).toContain(code);
    const yes = (name: string, seen: string) =>
      operator(["check:approve", "--league", league.id, "--name", name, "--code", seen]);
    const stale = await yes(league.name, code);
    expect(stale.code).not.toBe(0);
    expect(await storedApproval(w, "league", league.id)).toBe("waiting");

    // a club renamed by its own admin after we read the list
    const slipped = await runner.patch(orgUrl(theirs.id), { name: "A Real Club" });
    expect(slipped.status).toBeLessThan(300);
    expect((await yes(renamed, code)).code).not.toBe(0);
    const noCode = await operator(["check:approve", "--league", league.id, "--name", renamed]);
    expect(noCode.code).not.toBe(0);
    expect(await storedApproval(w, "org", theirs.id)).toBe("waiting");
    const seen = (await codeOf(w, league.id)) as string;

    w.push.clear();
    expect((await yes(renamed, seen)).code).toBe(0);
    expect((await approvalOf(owner, "league", league.id))?.state).toBe("approved");
    expect((await approvalOf(owner, "org", own.id))?.state).toBe("approved");
    expect((await approvalOf(runner, "org", theirs.id))?.state).toBe("approved");
    expect(await heard(owner, "admin_approved")).toBe(1);
    expect(await heard(runner, "admin_approved")).toBe(1);
    await w.runDispatcher();
    expect(w.push.messages.map((m) => m.to)).toContain(owner.pushToken);
    expect(await count("league.created", "league_id", league.id)).toBe(1);
    expect(await count("league.approved", "league_id", league.id)).toBe(1);
    expect(await count("org.approved", "org", theirs.id)).toBe(1);
    expect(await ok(["check:list"])).not.toContain(league.id);

    const twice = await yes(renamed, seen);
    expect(twice.code).not.toBe(0);
  });
});

describe("a name made to fool us", { timeout: 120_000 }, () => {
  it("hidden characters are refused, and an old one is printed as text", async () => {
    const me = await w.signIn("trickster");
    for (const bad of ["Lee FC\nleague x", "Lee\u001b[2K", "Lee\u202eCF"])
      expectError(await postClub(me, bad), 422, "validation_failed");
    const club = await startClub(me);
    await w.sql(
      "with a as (select app.write_org_audit('org.renamed', 'system', null, array[$1::uuid])) update app.organization set name = $2 from a where id = $1::uuid",
      [club.id, "Lee\u001b[2K, by someone@example.com"],
    );
    const listed = await ok(["check:list"]);
    expect(listed).not.toContain("\u001b");
    expect(listed).toContain('"Lee');
    expect(listed).toContain(`sign-in email: ${me.email}`);
    await decline(w, "org", club.id, "Not a club");
  });
});

describe("check:decline", { timeout: 120_000 }, () => {
  it("needs a reason, tells the admin, and leaves the list", async () => {
    const admin = await w.signIn("declined-admin");
    const club = await startClub(admin);
    expect(await ok(["check:list"])).toContain(club.name);

    const bare = await operator(["check:decline", "--org", club.id]);
    expect(bare.code).not.toBe(0);
    expect(await storedApproval(w, "org", club.id)).toBe("waiting");

    await ok(["check:decline", "--org", club.id, "--reason", "Use the full name"]);
    expect(await approvalOf(admin, "org", club.id)).toEqual({
      state: "declined",
      reason: "Use the full name",
    });
    expect(await heard(admin, "admin_declined")).toBe(1);
    expect(JSON.stringify((await admin.get("/v1/notices")).body)).toContain("Use the full name");
    expect(await count("org.declined", "org", club.id)).toBe(1);
    expect(await ok(["check:list"])).not.toContain(club.id);
    expect((await admin.get(orgUrl(club.id))).status).toBe(200);
  });
});
