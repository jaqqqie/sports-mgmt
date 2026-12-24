// areas: registration, fees, seasons
/**
 * The whole path from both sides with everything switched on at once: a club sets a season up (public page, divisions with
 * a limit, fee with cards, questions, waivers, waitlist), and families find it, sign up, pay and wait. The other files test
 * each part alone. Every step is the request the app sends, from a brand-new person starting a league (051 A11); only our
 * check of the league is the operator's.
 */
import { NeedsYouResponse } from "@sm/contracts";
import { afterAll, beforeAll, expect, it } from "vitest";
import { addClub, approve, giveClubAdmin, startLeague } from "./_approval-util.js";
import { ClubPage, clubUrl, found, orgListingUrl, save, word } from "./_clubs-util.js";
import { adminRegistration, openPrivate, setQuestions, VALUES } from "./_details-util.js";
import {
  connectViaFake,
  type FeesWorld,
  gw,
  markPaid,
  paymentsPage,
  setFee,
  startPayOk,
} from "./_fees-util.js";
import {
  childRegistrations,
  lookupPage,
  openRegistration,
  registrationUrl,
  regList,
  windowUrl,
} from "./_registration-util.js";
import { setTeamOk, versionOf } from "./_roster-util.js";
import {
  addDivision,
  addTeam,
  coachUser,
  createSeason,
  expectError,
  HCYFL_DIVISIONS,
  orgToday,
  parsed,
  shiftIso,
  teamIdOf,
} from "./_util.js";
import { joinOk, lineUrl, offerBody, setLimit, setWaitlist, signUp } from "./_waitlist-util.js";
import { openAll, readyFamily, setWaiver, signatures, signUpBody } from "./_waivers-util.js";
import { createWorld } from "./setup.js";

let w: FeesWorld;
beforeAll(async () => {
  let now = Date.now();
  w = (await createWorld({ limiterNow: () => (now += 7_000) })) as FeesWorld;
});
afterAll(() => w.close());

it("a club sets up a season with everything on, and families find it, sign up, pay and get a place from the waitlist", async () => {
  // --- the club's side: all of it before any family arrives ---
  const name = `Journey ${word()}`;
  const admin = await w.signIn("journey-founder");
  const league = await startLeague(admin, `${name} League`);
  const { id: orgId } = await addClub(admin, league.id, true, `${name} Club`);
  const secondClub = await addClub(admin, league.id, false, `${name} Second`);
  await giveClubAdmin(admin, league.id, secondClub.id, await w.signIn("journey-second"));
  const today = await orgToday(admin, orgId);
  const season = await createSeason(admin, orgId, {
    name: "Fall journey",
    startDate: shiftIso(today, 60),
    endDate: shiftIso(today, 150),
    ageAsOf: shiftIso(today, 90),
  });
  const withDivision = await addDivision(admin, orgId, season.id, {
    ...HCYFL_DIVISIONS[1],
    basis: "grade",
  });
  const divisionId = withDivision.divisions[0]?.id as string;
  const withTeam = await addTeam(admin, orgId, season.id, divisionId, { name: "Navy" });
  const teamId = teamIdOf(withTeam, "Navy");
  const base = {
    org: { orgId, orgName: `${name} Club` },
    admin,
    seasonId: season.id,
    seasonName: season.name,
    today,
  };
  await setQuestions(base, ["school", "doctor"]);
  const waiver = await setWaiver(w, { ...base, code: "" } as never, "liability", false);
  // set up, but not open until our check
  expectError(
    await admin.post(`${windowUrl(orgId, season.id)}/open`, {
      expectedVersion: null,
      closeDate: null,
    }),
    409,
    "not_approved",
  );
  await approve(w, "league", league.id, league.name);
  await save(admin, orgListingUrl(orgId), true);
  const { code } = await openRegistration(base);
  const club = { ...base, code } as never as Parameters<typeof setLimit>[0] &
    Parameters<typeof setFee>[0];
  await setFee(club, 15_000);
  await connectViaFake(w, club);
  expect((await setLimit(club, divisionId, 1)).status).toBe(200);
  await setWaitlist(club, { offerDays: 7 });

  // --- family one finds the club by name, not by link ---
  const one = await readyFamily(w, "journey-one");
  const saved = await one.actor.get<{ items: Record<string, { version: number } | undefined> }>(
    `/v1/children/${one.child.id}/details`,
  );
  const more = await one.actor.put(`/v1/children/${one.child.id}/details`, {
    items: {
      school: { version: saved.body.items.school?.version ?? null, value: VALUES.school },
      doctor: { version: saved.body.items.doctor?.version ?? null, value: VALUES.doctor },
    },
  });
  expect(more.status, JSON.stringify(more.body)).toBe(200);
  expect((await found(one.actor, name)).items.map((i) => i.name)).toContain(`${name} Club`);
  const clubPage = parsed(await one.actor.get(clubUrl(orgId)), 200, ClubPage);
  const foundCode = clubPage.seasons[0]?.code as string;
  expect(foundCode).toBe(code);

  // the sign-up page shows what the admin set
  const page = await lookupPage(one.actor, foundCode);
  if (page.state !== "open") throw new Error(`the page is ${page.state}`);
  expect(page.fee?.amountCents).toBe(15_000);
  expect(page.questions?.items).toEqual(expect.arrayContaining(["school", "doctor"]));
  expect(page.waivers.map((x) => x.fileId)).toEqual([waiver.fileId]);
  expect(page.divisions[0]?.places).toEqual({ left: 1, full: false, waiting: null });

  // --- signs up and pays by card ---
  const register = async (f: typeof one) => {
    await openAll(w, f.actor, code);
    const body = await signUpBody(f.actor, code, f.child.id, await signatures(f.actor, code));
    return { id: body.id, res: await f.actor.post("/v1/registrations", { ...body, divisionId }) };
  };
  const first = await register(one);
  expect(first.res.status, JSON.stringify(first.res.body)).toBe(201);
  const pay = await startPayOk(one.actor, one.child.id, first.id);
  await gw(w).succeed(pay.piId);

  // --- the club sees the sign-up, the payment, the answers and the signed paper ---
  const at = registrationUrl(orgId, season.id, first.id);
  expect(JSON.stringify(await regList(admin, orgId, season.id))).toContain(first.id);
  expect((await paymentsPage(club)).rows.map((r) => r.status)).toEqual(["paid"]);
  expect((await adminRegistration(admin, at)).details?.school).toMatchObject(VALUES.school);
  expect((await openPrivate(admin, at)).health).toMatchObject(VALUES.health);
  const papers = await admin.get(`${at}/waivers`);
  expect(papers.status, JSON.stringify(papers.body)).toBe(200);
  expect(JSON.stringify(papers.body)).toContain("Qzsigner Person");

  // --- the club puts the child on a team; the parent and the coach see it ---
  await setTeamOk(
    admin,
    orgId,
    season.id,
    first.id,
    await versionOf(admin, orgId, season.id, first.id),
    teamId,
  );
  const coach = await coachUser(w, admin, club as never, teamId, "head", "journey-coach");
  expect((await childRegistrations(one.actor, one.child.id))[0]).toMatchObject({
    team: { name: "Navy" },
    fee: { status: "paid" },
  });
  const roster = await coach.coach.get(`/v1/teams/${teamId}`);
  expect(roster.status, JSON.stringify(roster.body)).toBe(200);
  expect(JSON.stringify(roster.body)).toContain(`"lastName":"${one.child.lastName}"`);

  // --- family two finds it full, waits, is offered a place and signs up with everything the season asks ---
  const two = await readyFamily(w, "journey-two");
  const full = await register(two);
  expect(full.res.status).toBe(409);
  const entry = await joinOk(two.actor, club, two.child.id, divisionId);
  expect((await setLimit(club, divisionId, 2)).status).toBe(200);
  const offered = await admin.post(`${lineUrl(club)}/offers`, await offerBody(club, [entry]));
  expect(offered.status, JSON.stringify(offered.body)).toBe(200);
  const mine = parsed(
    await two.actor.get("/v1/family/needs-you"),
    200,
    NeedsYouResponse,
  ).items.find((i) => i.kind === "place_offer");
  expect(mine).toMatchObject({ entryId: entry, code });
  // an offer doesn't skip the waiver
  expect((await signUp(two.actor, club, two.child.id, divisionId)).status).toBeGreaterThanOrEqual(
    400,
  );
  const second = await register(two);
  expect(second.res.status, JSON.stringify(second.res.body)).toBe(201);
  expect((await childRegistrations(two.actor, two.child.id))[0]?.fee).toMatchObject({
    status: "unpaid",
    payBy: shiftIso(today, 7),
  });
  await markPaid(club, second.id);
  expect((await paymentsPage(club)).rows.map((r) => r.status)).toEqual(["paid", "paid"]);

  // --- full again for a third family, and nobody signs up twice ---
  const three = await readyFamily(w, "journey-three");
  expect((await register(three)).res.status).toBe(409);
  expect((await register(one)).res.body).toMatchObject({ error: { code: "already_registered" } });
}, 60_000);
