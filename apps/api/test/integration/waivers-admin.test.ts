// areas: registration, seasons
/** [049 A1, A3, A7] Uploading a club's PDFs, a season's waivers, copying a season, and who may not. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor } from "./_harness.js";
import { officeUser } from "./_office.js";
import { openWorld } from "./_registration-util.js";
import { createSeason, expectError, newAdminOrg, shiftIso } from "./_util.js";
import {
  type Club,
  expectPdf,
  fieldsOf,
  pageWaivers,
  pdf,
  pdfOfSize,
  putWaiver,
  raw,
  seasonWaivers,
  setWaiver,
  upload,
  uploadOk,
  uploadUrl,
  waiverClock,
  waiversUrl,
} from "./_waivers-util.js";
import { createWorld, type PaymentsWorld } from "./setup.js";

const MAX = 5 * 1024 * 1024;

let w: PaymentsWorld;
const clock = waiverClock();
let club: Awaited<ReturnType<typeof openWorld>>;
let other: Club;

beforeAll(async () => {
  w = await createWorld({ limiterNow: clock.limiterNow });
  club = await openWorld(w, "waivers-admin");
  other = await openWorld(w, "waivers-admin-other");
});
afterAll(async () => {
  await w.close();
});

const fileUrl = (c: Pick<Club, "org">, fileId: string) => `${uploadUrl(c.org.orgId)}/${fileId}`;

describe("upload", () => {
  it("takes a PDF of up to 5 MB and gives back the same bytes", async () => {
    const bytes = pdfOfSize(MAX);
    const id = await uploadOk(w, club, bytes, "Head knocks é.pdf");
    expectPdf(await raw(w, club.admin, "GET", fileUrl(club, id)), bytes);
  });

  it("refuses one byte more, a file that is no PDF, and an empty one", async () => {
    for (const [body, why] of [
      [pdfOfSize(MAX + 1), "too_big"],
      [Buffer.from("hello, not a pdf"), "not_pdf"],
      [Buffer.alloc(0), "not_pdf"],
    ] as const) {
      const res = await upload(w, club.admin, club.org.orgId, body);
      expect(res.status, why).toBe(422);
      expect(fieldsOf(res).file).toBe(why);
    }
  });

  it("stops reading a body that is too big", async () => {
    const chunk = new Uint8Array(256 * 1024).fill(0x20);
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(c) {
        if (sent === 0) c.enqueue(new TextEncoder().encode("%PDF-1.7\n"));
        sent += chunk.length;
        if (sent > 64 * 1024 * 1024) c.close();
        else c.enqueue(chunk);
      },
    });
    const res = await upload(w, club.admin, club.org.orgId, endless);
    expect(res.status).toBe(422);
    expect(fieldsOf(res).file).toBe("too_big");
    expect(sent).toBeLessThan(3 * MAX);
  });

  it("is only for the club's admins, and only they fetch its files", async () => {
    const id = await uploadOk(w, club, pdf("mine"));
    const registrar = await officeUser(w, club, "registrar", "reg", {
      firstName: "Rita",
      lastName: "Reg",
    });
    const treasurer = await officeUser(w, club, "treasurer", "tre", {
      firstName: "Tom",
      lastName: "Till",
    });
    const parent = await w.signIn("parent");
    const outsiders: Actor[] = [registrar.actor, treasurer.actor, other.admin, parent];
    for (const who of outsiders) {
      expect((await upload(w, who, club.org.orgId, pdf("no"))).status).toBe(404);
      expect((await raw(w, who, "GET", fileUrl(club, id))).status).toBe(404);
      expectError(await who.get(waiversUrl(club.org.orgId, club.seasonId)), 404, "not_found");
      expectError(
        await who.put(`${waiversUrl(club.org.orgId, club.seasonId)}/conduct`, {
          expectedVersion: 0,
          fileId: id,
          childSigns: false,
          amountCents: null,
        }),
        404,
        "not_found",
      );
    }
    expect((await raw(w, other.admin, "GET", fileUrl(other, id))).status).toBe(404);
    expect((await raw(w, null, "GET", fileUrl(club, id))).status).toBe(401);
    expect((await upload(w, null, club.org.orgId, pdf("no"))).status).toBe(401);
  });
});

describe("a season's waivers", () => {
  it("adds, refuses a stale or foreign change, removes, and lists them on the sign-up page", async () => {
    const parent = await w.signIn("looker");
    const { fileId } = await setWaiver(w, club, "concussion", true);
    expect(await pageWaivers(parent, club.code)).toContainEqual(
      expect.objectContaining({ kind: "concussion", fileId, childSigns: true }),
    );
    const url = `${waiversUrl(club.org.orgId, club.seasonId)}/concussion`;
    const stale = await club.admin.put(url, {
      expectedVersion: 0,
      fileId,
      childSigns: false,
      amountCents: null,
    });
    expectError(stale, 409, "edit_conflict");
    expect(fieldsOf(stale)).toHaveProperty("waivers");
    const foreign = await uploadOk(w, other, pdf("theirs"));
    const res = await putWaiver(club, "liability", foreign, true);
    expectError(res, 422, "validation_failed");
    expect(fieldsOf(res)).toHaveProperty("fileId");
    const noAmount = await putWaiver(club, "equipment", fileId, false, null);
    expect(fieldsOf(noAmount)).toHaveProperty("amountCents");

    const version = (await seasonWaivers(club)).find((x) => x.kind === "concussion")?.version;
    const removed = await club.admin.delete(url, { query: { expectedVersion: version } });
    expect(removed.status, JSON.stringify(removed.body)).toBe(200);
    expect((await seasonWaivers(club)).map((x) => x.kind)).not.toContain("concussion");
    expect((await pageWaivers(parent, club.code)).map((x) => x.kind)).not.toContain("concussion");
  });

  it("copies them into a new season, where a replacement leaves the source alone", async () => {
    const { fileId } = await setWaiver(w, club, "liability", false);
    const copy = await createSeason(club.admin, club.org.orgId, {
      name: "Next",
      startDate: shiftIso(club.today, 400),
      endDate: shiftIso(club.today, 500),
      ageAsOf: shiftIso(club.today, 420),
      copyFromSeasonId: club.seasonId,
    });
    const liability = async (seasonId: string) =>
      (await seasonWaivers(club, seasonId)).find((x) => x.kind === "liability");
    expect(await liability(copy.id)).toMatchObject({ fileId, childSigns: false });
    const next = await uploadOk(w, club, pdf("next year"));
    expect((await putWaiver(club, "liability", next, true, null, copy.id)).status).toBe(200);
    expect(await liability(club.seasonId)).toMatchObject({ fileId, childSigns: false });
  });
});

describe("limits", () => {
  it("limits how often a club uploads", async () => {
    const { org, admin } = await newAdminOrg(w, "waivers-limit");
    clock.stop();
    let status = 201;
    for (let i = 0; i < 11 && status !== 429; i++)
      status = (await upload(w, admin, org.orgId, pdf("again"))).status;
    expect(status).toBe(429);
  });
});
