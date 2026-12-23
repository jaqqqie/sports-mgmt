// areas: registration
/** [049 A5, A6, A7] Signed records and PDFs: who reads them, that they last, and that altered bytes are never shown. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor } from "./_harness.js";
import { setUpLeagueAdmin } from "./_league-util.js";
import { officeUser } from "./_office.js";
import { openWorld, registrationUrl } from "./_registration-util.js";
import { addTeam, coachUser, expectError, parsed, shiftIso } from "./_util.js";
import {
  expectPdf,
  openPaper,
  Record_,
  raw,
  readyFamily,
  SignUps,
  setWaiver,
  signUpSigned,
  waiverClock,
  waiversUrl,
} from "./_waivers-util.js";
import { createWorld, type PaymentsWorld } from "./setup.js";

let w: PaymentsWorld;
const clock = waiverClock();

let club: Awaited<ReturnType<typeof openWorld>>;
let other: Awaited<ReturnType<typeof openWorld>>;
let family: Awaited<ReturnType<typeof readyFamily>>;
let dad: Actor;
let conc: Awaited<ReturnType<typeof setWaiver>>;
let id: string;
let others: Awaited<ReturnType<typeof outsiders>>;

beforeAll(async () => {
  w = await createWorld({ limiterNow: clock.limiterNow });
  club = await openWorld(w, "waivers-records");
  other = await openWorld(w, "waivers-records-other");
});
afterAll(async () => {
  await w.close();
});

const mine = () => `/v1/children/${family.child.id}/registrations/${id}/waivers`;
const clubs = () => `${registrationUrl(club.org.orgId, club.seasonId, id)}/waivers`;
const list = () => `${waiversUrl(club.org.orgId, club.seasonId)}/signatures`;
const open = (who: Actor | null, base: string, kind = "concussion") =>
  raw(w, who, "POST", `${base}/${kind}/open`);

/** Everyone who must see nothing: each invited for real. */
async function outsiders() {
  const registrar = await officeUser(w, club, "registrar", "reg", {
    firstName: "Rita",
    lastName: "Reg",
  });
  const treasurer = await officeUser(w, club, "treasurer", "tre", {
    firstName: "Tom",
    lastName: "Till",
  });
  const page = await addTeam(
    club.admin,
    club.org.orgId,
    club.seasonId,
    club.division["K-2nd"] as string,
    { name: "Navy" },
  );
  const team = page.divisions.flatMap((d) => d.teams).find((t) => t.name === "Navy");
  const { coach } = await coachUser(w, club.admin, club, team?.id as string, "head", "coach");
  const leagueAdmin = await w.signIn("league");
  await setUpLeagueAdmin(w, leagueAdmin, club.org.leagueId);
  const stranger = await readyFamily(w, "unrelated");
  return {
    coach,
    registrar: registrar.actor,
    treasurer: treasurer.actor,
    leagueAdmin,
    otherAdmin: other.admin,
    unrelated: stranger.actor,
  };
}

describe("a signed record", () => {
  it("premise: every other role can be invited", async () => {
    others = await outsiders();
    expect(Object.keys(others)).toHaveLength(6);
  });

  it("is read by each guardian and the club's admin, with the email for the club only", async () => {
    conc = await setWaiver(w, club, "concussion", true);
    await setWaiver(w, club, "photo", false);
    family = await readyFamily(w, "signer");
    dad = await w.signIn("dad");
    await w.addGuardian(family.child.id, family.actor, dad);
    id = await signUpSigned(w, family.actor, club.code, family.child.id, {
      photo: { answer: "declined", typedName: null },
    });

    for (const who of [family.actor, dad]) {
      const res = await who.get(mine());
      const { papers } = parsed(res, 200, Record_);
      expect(papers.find((p) => p.kind === "concussion")).toMatchObject({
        typedName: "Qzsigner Person",
        signerName: expect.stringContaining(family.actor.firstName),
      });
      expect(JSON.stringify(res.body)).not.toContain(family.actor.email);
      expectPdf(await open(who, mine()), conc.bytes);
    }
    const theirs = parsed(await club.admin.get(clubs()), 200, Record_);
    expect(theirs.papers[0]?.signerEmail).toBe(family.actor.email);
    expectPdf(await open(club.admin, clubs()), conc.bytes);
    expect((await open(club.admin, clubs(), "photo")).status).toBe(404);
    const { signUps } = parsed(await club.admin.get(list()), 200, SignUps);
    expect(signUps.find((s) => s.registrationId === id)?.papers).toContainEqual(
      expect.objectContaining({ kind: "photo", answer: "declined" }),
    );
  });

  it("is audited without the typed name, email or photo answer", async () => {
    const rows = await w.sql<{ action: string; t: string }>(
      "select action, e::text as t from audit.entry e where child_id = $1::uuid and action like 'registration.waiver%'",
      [family.child.id],
    );
    expect(rows.map((r) => r.action)).toEqual(
      expect.arrayContaining(["registration.waivers_signed", "registration.waiver_opened"]),
    );
    const text = rows.map((r) => r.t).join("\n");
    expect(text).not.toMatch(/Qzsigner|Qzkid|declined/);
    expect(text).not.toContain(family.actor.email);
  });

  it("is closed to every other role, another club and anyone signed out", async () => {
    const theirUrl = `${registrationUrl(other.org.orgId, other.seasonId, id)}/waivers`;
    expect((await club.admin.get(clubs())).status).toBe(200);
    for (const [who, actor] of Object.entries(others)) {
      for (const url of [mine(), clubs(), list()]) {
        const res = await actor.get(url);
        expect(res.status, `${who} ${url}`).toBe(404);
        expect(JSON.stringify(res.body), who).not.toMatch(/Qzsigner|Qzkid/);
      }
      expect((await open(actor, mine())).status, who).toBe(404);
      expect((await open(actor, clubs())).status, who).toBe(404);
    }
    expect((await other.admin.get(theirUrl)).status).toBe(404);
    expect((await open(other.admin, theirUrl)).status).toBe(404);
    for (const url of [mine(), clubs(), list()])
      expect((await raw(w, null, "GET", url)).status).toBe(401);
    expect((await open(null, mine())).status).toBe(401);
  });

  it("is never shown once the stored bytes differ from what was signed", async () => {
    const alter = (bytes: Buffer) =>
      w.sql(
        `alter table app.waiver_file disable trigger user;
         update app.waiver_file set bytes = decode('${bytes.toString("hex")}', 'hex') where id = '${conc.fileId}';
         alter table app.waiver_file enable trigger user`,
      );
    const changed = Buffer.from(conc.bytes);
    changed[changed.length - 1] = (changed[changed.length - 1] as number) ^ 1;
    await alter(changed);
    try {
      for (const [who, base] of [
        [family.actor, mine()],
        [club.admin, clubs()],
      ] as const) {
        const res = await open(who, base);
        expect(res.status).toBe(409);
        expect((res.body as { error: { code: string } }).error.code).toBe("waiver_damaged");
      }
    } finally {
      await alter(conc.bytes);
    }
  });

  it("is still offered on the club's page once the details have closed, 30 days after the season", async () => {
    const [was] = await w.sql<{ s: string; e: string; a: string }>(
      "select start_date::text as s, end_date::text as e, age_as_of::text as a from app.season where id = $1::uuid",
      [club.seasonId],
    );
    const move = (s: string, e: string, a: string) =>
      w.sql(
        "update app.season set start_date = $2::date, end_date = $3::date, age_as_of = $4::date where id = $1::uuid",
        [club.seasonId, s, e, a],
      );
    await move(shiftIso(club.today, -131), shiftIso(club.today, -31), shiftIso(club.today, -80));
    const page = await club.admin.get(registrationUrl(club.org.orgId, club.seasonId, id));
    await move(was?.s ?? "", was?.e ?? "", was?.a ?? "");
    expect(page.status).toBe(200);
    expect((page.body as { can: unknown }).can).toMatchObject({
      openPrivate: false,
      seeWaivers: true,
    });
  });

  it("stays with the club and the family after withdrawal and long after the season", async () => {
    const res = await family.actor.post(
      `/v1/children/${family.child.id}/registrations/${id}/withdraw`,
    );
    expect(res.status).toBe(204);
    await w.sql(
      "update app.season set start_date = $2::date - 100, end_date = $2::date, age_as_of = $2::date - 50 where id = $1::uuid",
      [club.seasonId, shiftIso(club.today, -2000)],
    );
    expectPdf(await open(club.admin, clubs()), conc.bytes);
    expectPdf(await open(dad, mine()), conc.bytes);
    const kept = await dad.get(`/v1/children/${family.child.id}/registrations`);
    expect((kept.body as { endedSigned: unknown }).endedSigned).toEqual([
      expect.objectContaining({ registrationId: id }),
    ]);
    const { signUps } = parsed(await club.admin.get(list()), 200, SignUps);
    expect(signUps.find((s) => s.registrationId === id)?.status).toBe("withdrawn");
  });

  it("is closed to a removed guardian", async () => {
    const rows = await w.sql<{ id: string }>(
      "select id from app.guardianship where child_id = $1::uuid and adult_id = $2::uuid",
      [family.child.id, dad.userId],
    );
    expect((await dad.get(mine())).status).toBe(200);
    const res = await family.actor.post(
      `/v1/children/${family.child.id}/guardians/${rows[0]?.id}/remove`,
    );
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    expectError(await dad.get(mine()), 404, "not_found");
    expect((await open(dad, mine())).status).toBe(404);
  });

  it("limits how often a PDF is read", async () => {
    const { actor } = await readyFamily(w, "reader");
    const c = await openWorld(w, "waivers-limit-open");
    const paper = await setWaiver(w, c, "conduct", false);
    clock.stop();
    let status = 200;
    for (let i = 0; i < 31 && status !== 429; i++)
      status = (await openPaper(w, actor, c.code, paper.fileId)).status;
    expect(status).toBe(429);
  });
});
