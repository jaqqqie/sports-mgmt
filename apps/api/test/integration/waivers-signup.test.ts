// areas: registration
/** [049 A2, A3, A4] Opening and signing during sign-up: missing, unopened, changed meanwhile, repeats, and the race. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openWorld } from "./_registration-util.js";
import { expectError } from "./_util.js";
import {
  codeOfError,
  expectPdf,
  fieldsOf,
  type Over,
  openAll,
  openPaper,
  pageWaivers,
  pdf,
  putWaiver,
  raw,
  readyFamily,
  seasonWaivers,
  setWaiver,
  sha,
  signatureRows,
  signatures,
  signUpBody,
  signUpSigned,
  uploadOk,
  waiverClock,
  waiversUrl,
} from "./_waivers-util.js";
import { createWorld, type PaymentsWorld } from "./setup.js";

let w: PaymentsWorld;
const clock = waiverClock();
type ClubWorld = Awaited<ReturnType<typeof openWorld>>;

beforeAll(async () => {
  w = await createWorld({ limiterNow: clock.limiterNow });
});
afterAll(async () => {
  await w.close();
});

async function clubWith(tag: string, childSigns = true) {
  const club = await openWorld(w, tag);
  const conc = await setWaiver(w, club, "concussion", childSigns);
  const liab = await setWaiver(w, club, "liability", childSigns);
  return { club, conc, liab };
}

async function trySignUp(
  family: Awaited<ReturnType<typeof readyFamily>>,
  club: ClubWorld,
  over: Over = {},
) {
  const { actor, child } = family;
  const body = await signUpBody(
    actor,
    club.code,
    child.id,
    await signatures(actor, club.code, over),
  );
  return { res: await actor.post("/v1/registrations", body), id: body.id, body };
}

const rowsOf = async (childId: string) =>
  (
    await w.sql<{ n: number }>(
      "select count(*)::int as n from app.season_registration where child_id = $1::uuid",
      [childId],
    )
  )[0]?.n;

describe("premise", () => {
  it("a season without waivers takes a sign-up with none", async () => {
    const club = await openWorld(w, "waivers-none");
    const { actor, child } = await readyFamily(w, "plain");
    const body = await signUpBody(actor, club.code, child.id, undefined);
    expect((await actor.post("/v1/registrations", body)).status).toBe(201);
  });
});

describe("opening a paper", () => {
  it("sends the exact PDF to a signed-in person with the link, and only papers in use", async () => {
    const { club, conc } = await clubWith("waivers-open");
    const { actor } = await readyFamily(w, "opener");
    expectPdf(await openPaper(w, actor, club.code, conc.fileId), conc.bytes);
    const unused = await uploadOk(w, club, pdf("unused"));
    const res = await openPaper(w, actor, club.code, unused);
    expect(res.status).toBe(409);
    expect(fieldsOf(res)).toHaveProperty("waivers");
    expect((await openPaper(w, null, club.code, conc.fileId)).status).toBe(401);
  });
});

describe("signing up", () => {
  it("refuses a missing or unopened paper and stores nothing", async () => {
    const { club } = await clubWith("waivers-refuse");
    const family = await readyFamily(w, "refused");
    const { actor, child } = family;

    const none = await actor.post(
      "/v1/registrations",
      await signUpBody(actor, club.code, child.id, undefined),
    );
    expectError(none, 409, "edit_conflict");
    expect(fieldsOf(none)).toHaveProperty("waivers");

    const unopened = await trySignUp(family, club);
    expectError(unopened.res, 409, "waiver_not_opened");
    expect(fieldsOf(unopened.res).concussion).toBe("not_opened");

    await openAll(w, actor, club.code);
    const missing = await trySignUp(family, club, { liability: null });
    expectError(missing.res, 409, "edit_conflict");
    const lastBad = await trySignUp(family, club, { liability: { typedName: "Solo" } });
    expectError(lastBad.res, 422, "validation_failed");
    expect(fieldsOf(lastBad.res)).toHaveProperty("typedName");
    const declined = await trySignUp(family, club, {
      liability: { answer: "declined", typedName: null, childTypedName: null },
    });
    expectError(declined.res, 422, "validation_failed");
    expect(await rowsOf(child.id)).toBe(0);
    expect(await signatureRows(w, lastBad.id)).toEqual([]);
    const answers = await w.sql(
      "select 1 from app.registration_answers where registration_id = $1::uuid",
      [lastBad.id],
    );
    expect(answers).toEqual([]);
  });

  it("does not take another guardian's opening", async () => {
    const { club } = await clubWith("waivers-other-guardian");
    const family = await readyFamily(w, "mum");
    const dad = await w.signIn("dad");
    await w.addGuardian(family.child.id, family.actor, dad);
    await openAll(w, dad, club.code);
    expectError((await trySignUp(family, club)).res, 409, "waiver_not_opened");
  });

  it("stores one set of signatures for a repeated send, even after the club changed a paper", async () => {
    const { club, conc } = await clubWith("waivers-repeat");
    const family = await readyFamily(w, "repeat");
    await openAll(w, family.actor, club.code);
    const first = await trySignUp(family, club);
    expect(first.res.status, JSON.stringify(first.res.body)).toBe(201);
    expect((await family.actor.post("/v1/registrations", first.body)).status).toBe(200);
    await setWaiver(w, club, "concussion", true);
    expect((await family.actor.post("/v1/registrations", first.body)).status).toBe(200);
    const rows = await signatureRows(w, first.id);
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.kind === "concussion")?.file_id).toBe(conc.fileId);
  });

  it("sends the parent back to what changed, and takes it once opened", async () => {
    const { club } = await clubWith("waivers-changed");
    const family = await readyFamily(w, "changed");
    const { actor, child } = family;
    const changes: [string, () => Promise<unknown>][] = [
      ["a PDF", () => setWaiver(w, club, "concussion", true)],
      [
        "the child switch",
        async () => {
          const now = (await seasonWaivers(club)).find((x) => x.kind === "liability");
          expect((await putWaiver(club, "liability", now?.fileId as string, false)).status).toBe(
            200,
          );
        },
      ],
      ["an added waiver", () => setWaiver(w, club, "conduct", false)],
      [
        "a removed waiver",
        async () => {
          const now = (await seasonWaivers(club)).find((x) => x.kind === "conduct");
          const url = `${waiversUrl(club.org.orgId, club.seasonId)}/conduct`;
          await club.admin.delete(url, { query: { expectedVersion: now?.version } });
        },
      ],
    ];
    for (const [why, change] of changes) {
      await openAll(w, actor, club.code);
      const body = await signUpBody(actor, club.code, child.id, await signatures(actor, club.code));
      await change();
      const res = await actor.post("/v1/registrations", body);
      expect(res.status, why).toBe(409);
      expect(fieldsOf(res), why).toHaveProperty("waivers");
    }
    expect(await rowsOf(child.id)).toBe(0);
    await signUpSigned(w, actor, club.code, child.id);
  });

  it("asks for the child's signature only where this club switched it on", async () => {
    const on = await clubWith("waivers-child-on", true);
    const off = await clubWith("waivers-child-off", false);
    const family = await readyFamily(w, "switch");
    const { actor } = family;
    await openAll(w, actor, on.club.code);
    await openAll(w, actor, off.club.code);
    expect((await pageWaivers(actor, on.club.code)).map((p) => p.childSigns)).toEqual([true, true]);
    for (const kind of ["concussion", "liability"]) {
      for (const extra of [{ childTypedName: "Qzkid Name" }, { childTooYoung: true }]) {
        const res = (await trySignUp(family, off.club, { [kind]: extra })).res;
        expectError(res, 422, "validation_failed");
        expect(fieldsOf(res)).toHaveProperty("childTypedName");
      }
      const unsigned = (await trySignUp(family, on.club, { [kind]: { childTypedName: null } })).res;
      expectError(unsigned, 422, "validation_failed");
      expect(fieldsOf(unsigned)).toHaveProperty("childTypedName");
    }
    const young = { childTypedName: null, childTooYoung: true };
    expect((await trySignUp(family, on.club, { concussion: young })).res.status).toBe(201);
    expect((await trySignUp(family, off.club)).res.status).toBe(201);
  });
});

describe("a PDF replaced while a parent signs", () => {
  it("stores only the file that was opened, or nothing", { timeout: 120_000 }, async () => {
    const club = await openWorld(w, "waivers-race");
    let current = await setWaiver(w, club, "concussion", false);
    const { actor, child } = await readyFamily(w, "racer");
    for (let i = 0; i < 12; i++) {
      const opened = current;
      expectPdf(await openPaper(w, actor, club.code, opened.fileId), opened.bytes);
      const body = await signUpBody(actor, club.code, child.id, await signatures(actor, club.code));
      const bytes = pdf(`race ${i}`);
      const next = { fileId: await uploadOk(w, club, bytes), bytes };
      const now = (await seasonWaivers(club))[0];
      const [res, put] = await Promise.all([
        actor.post("/v1/registrations", body),
        club.admin.put(`${waiversUrl(club.org.orgId, club.seasonId)}/concussion`, {
          expectedVersion: now?.version,
          fileId: next.fileId,
          childSigns: false,
          amountCents: null,
        }),
      ]);
      expect(put.status, JSON.stringify(put.body)).toBe(200);
      current = next;
      expect([201, 409], JSON.stringify(res.body)).toContain(res.status);
      const rows = await signatureRows(w, body.id);
      if (res.status === 409) {
        expect(codeOfError(res)).toBe("edit_conflict");
        expect(rows).toEqual([]);
        continue;
      }
      expect(rows.map((r) => r.file_id)).toEqual([opened.fileId]);
      const signed = await raw(
        w,
        actor,
        "POST",
        `/v1/children/${child.id}/registrations/${body.id}/waivers/concussion/open`,
      );
      expectPdf(signed, opened.bytes);
      expect(sha(signed.bytes)).not.toBe(sha(next.bytes));
      const withdrawn = await actor.post(
        `/v1/children/${child.id}/registrations/${body.id}/withdraw`,
      );
      expect(withdrawn.status).toBe(204);
    }
  });
});
