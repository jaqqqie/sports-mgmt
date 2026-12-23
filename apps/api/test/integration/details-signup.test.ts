// areas: registration
/** [047 A2, A3, A5, A6, A8] The version 3 sign-up, what the club reads and opens, the 30-day end, and who may not. */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  adminRegistration,
  detailsWorld,
  fieldKeys,
  getDetails,
  leakedRows,
  MARKERS,
  openPrivate,
  putDetails,
  saveDetails,
  setQuestions,
  signUp,
  signUpDetails,
  signUpOk,
  steppingClock,
  VALUES,
  WORDING_V3,
} from "./_details-util.js";
import type { Actor, World } from "./_harness.js";
import { officeUser } from "./_office.js";
import { guardianWith, registerBody, registerOk, registrationUrl } from "./_registration-util.js";
import { expectError, newAdminOrg, shiftIso } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
const clock = steppingClock();
let world: Awaited<ReturnType<typeof detailsWorld>>;
let id: string;
let url: string;
let otherAdmin: Actor;
let otherOrgId: string;
let registrar: Actor;

beforeAll(async () => {
  w = await createWorld({ limiterNow: clock.limiterNow });
  world = await detailsWorld(w, "details-signup");
  const other = await newAdminOrg(w, "details-signup-other");
  otherAdmin = other.admin;
  otherOrgId = other.org.orgId;
  registrar = (
    await officeUser(w, world.club, "registrar", "reg", { firstName: "Rita", lastName: "Reg" })
  ).actor;
});
afterAll(async () => {
  await w.close();
});

const openings = async (childId: string) =>
  (
    await w.sql<{ n: number }>(
      "select count(*)::int as n from audit.entry where child_id = $1::uuid and action = 'registration.private_opened'",
      [childId],
    )
  )[0]?.n;

describe("version 3 sign-up", () => {
  it("needs the details, the required answers, and nothing changed meanwhile", async () => {
    const { club, mum, dad, child } = world;
    await setQuestions(club, ["jersey", "doctor"]);
    const none = await mum.post(
      "/v1/registrations",
      registerBody(club.code, child.id, { sharingWordingVersion: WORDING_V3 }),
    );
    expectError(none, 422, "validation_failed");

    const missing = await signUp(
      mum,
      club.code,
      child.id,
      await signUpDetails(mum, club.code, child.id),
    );
    expectError(missing, 422, "validation_failed");
    expect(fieldKeys(missing)).toContain("contact_1");

    await saveDetails(mum, child.id, ["contact_1", "health", "doctor", "school"]);
    const noAddress = await signUp(
      mum,
      club.code,
      child.id,
      await signUpDetails(mum, club.code, child.id),
    );
    expectError(noAddress, 422, "validation_failed");
    expect(fieldKeys(noAddress)).toContain("address");

    await saveDetails(mum, child.id, ["address"]);
    const form = await signUpDetails(mum, club.code, child.id);
    await putDetails(dad, child.id, { health: { nothing: true, note: null } });
    const changed = await signUp(mum, club.code, child.id, form);
    expectError(changed, 409, "edit_conflict");
    expect(fieldKeys(changed)).toContain("details");
    await putDetails(dad, child.id, { health: VALUES.health });

    const early = await signUpDetails(mum, club.code, child.id);
    await setQuestions(club, ["jersey", "doctor", "pants"]);
    const asked = await signUp(mum, club.code, child.id, early);
    expectError(asked, 409, "edit_conflict");
    expect(fieldKeys(asked)).toContain("questions");

    const bad = await signUp(mum, club.code, child.id, {
      ...(await signUpDetails(mum, club.code, child.id)),
      answers: { tshirt: "ym" },
    });
    expectError(bad, 422, "validation_failed");
    expect(fieldKeys(bad)).toContain("tshirt");

    id = await signUpOk(mum, club.code, child.id, { answers: { jersey: "ym" } });
    url = world.at(id);
    expect((await getDetails(dad, child.id)).last?.answers).toMatchObject({ jersey: "ym" });
  });

  it("shows the admin only what was shared, and private items only on opening", async () => {
    const { club, child } = world;
    const res = await club.admin.get(url);
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toMatch(/Qzaddr|Qznote|Qzdoctor|QZPOL|Qzschool/);
    const page = await adminRegistration(club.admin, url);
    expect(page.details?.given).toEqual(expect.arrayContaining(["address", "health", "doctor"]));
    expect(page.details?.shared).not.toContain("school");
    expect(page.can.openPrivate).toBe(true);
    expect(await openings(child.id)).toBe(0);
    const opened = await openPrivate(club.admin, url);
    expect(opened.address).toMatchObject({ line1: "4417 Qzaddr Lane" });
    expect(opened.insurance ?? null).toBeNull();
    await openPrivate(club.admin, url);
    expect(await openings(child.id)).toBe(2);
    expect(await leakedRows(w, child.id)).toEqual([]);
    const activity = await club.admin.get(`/v1/admin/orgs/${club.org.orgId}/activity`);
    expect(activity.status).toBe(200);
    expect(JSON.stringify(activity.body)).not.toMatch(MARKERS);
  });

  it("is closed to the registrar, another club, the parents and strangers", async () => {
    const { club, mum, dad, child } = world;
    const stranger = await w.signIn("stranger");
    const theirs = registrationUrl(otherOrgId, club.seasonId, id);
    for (const who of [registrar, otherAdmin, mum, dad, stranger]) {
      const read = await who.get(url);
      expect(JSON.stringify(read.body)).not.toMatch(MARKERS);
      expectError(await who.post(`${url}/private-details`), 404, "not_found");
    }
    const crossed = await otherAdmin.post(`${theirs}/private-details`);
    expect([404, 410], JSON.stringify(crossed.body)).toContain(crossed.status);
    expect(await openings(child.id)).toBe(2);
  });

  it("shares nothing under the older wording", async () => {
    const { club } = world;
    const { actor, child } = await guardianWith(w, "old-family");
    await saveDetails(actor, child.id, ["address", "health"]);
    const old = await registerOk(actor, club.code, child.id);
    const page = await adminRegistration(club.admin, world.at(old));
    expect(page.details).toBeNull();
    expectError(await club.admin.post(`${world.at(old)}/private-details`), 404, "not_found");
    const withDetails = await signUp(actor, club.code, child.id, {
      questionsVersion: 0,
      seen: {},
      addressWithheld: false,
      answers: {},
    });
    expect(withDetails.status).not.toBe(500);
  });

  it("tells the club, and no guardian, that the address was withheld", async () => {
    const { club } = world;
    const { actor: parent, child } = await guardianWith(w, "withholder");
    const second = await w.signIn("second");
    await w.addGuardian(child.id, parent, second);
    await saveDetails(parent, child.id, ["contact_1", "health"]);
    const reg = await signUpOk(parent, club.code, child.id, { addressWithheld: true });
    expect((await adminRegistration(club.admin, world.at(reg))).details?.addressWithheld).toBe(
      true,
    );
    for (const who of [parent, second])
      for (const path of [
        `/v1/children/${child.id}/details`,
        `/v1/children/${child.id}/registrations`,
        `/v1/children/${child.id}/activity`,
        "/v1/notices",
      ]) {
        const res = await who.get(path);
        expect(res.status, path).toBe(200);
        expect(JSON.stringify(res.body), path).not.toMatch(/withheld/i);
      }
    const rows = await w.sql(
      `select 1 from audit.entry e where e.child_id = $1::uuid and e::text ~* 'withheld'
       union all select 1 from app.notice n where n.child_id = $1::uuid and n::text ~* 'withheld'`,
      [child.id],
    );
    expect(rows).toEqual([]);
  });

  it("replays a repeated sign-up without a second row", async () => {
    const { club } = world;
    const { actor, child } = await guardianWith(w, "repeat");
    await saveDetails(actor, child.id, ["address", "contact_1", "health"]);
    const regId = randomUUID();
    const details = await signUpDetails(actor, club.code, child.id);
    const body = {
      ...registerBody(club.code, child.id, { id: regId, sharingWordingVersion: WORDING_V3 }),
      details,
    };
    expect((await actor.post("/v1/registrations", body)).status).toBe(201);
    expect((await actor.post("/v1/registrations", body)).status).toBe(200);
  });

  it("ends the club's sight 30 days after the season", async () => {
    const { club, mum, child } = world;
    const end = (days: number) =>
      w.sql(
        "update app.season set start_date = $2::date - 100, end_date = $2::date, age_as_of = $2::date - 50 where id = $1::uuid",
        [club.seasonId, shiftIso(club.today, -days)],
      );
    await end(30);
    expect((await adminRegistration(club.admin, url)).details).not.toBeNull();
    expect((await openPrivate(club.admin, url)).address).not.toBeNull();
    await end(31);
    expect((await adminRegistration(club.admin, url)).details).toBeNull();
    expectError(await club.admin.post(`${url}/private-details`), 410, "gone");
    expect((await getDetails(mum, child.id)).items.address?.value).toBeDefined();
  });
});
